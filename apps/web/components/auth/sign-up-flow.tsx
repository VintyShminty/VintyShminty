"use client";

import {
  type AuthProviders,
  describeAuthError,
  OTP_LENGTH,
  type SignInInput,
  signUpInputSchema,
  verifyCodeInputSchema,
} from "@vinty/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { ResendCode } from "@/components/auth/code-resend";
import { AuthShell, Field, Notice, SubmitButton, TextButton, useCountdown } from "@/components/auth/fields";
import { SocialSlot } from "@/components/auth/social-slot";
import { getAuthClient } from "@/lib/auth-client";
import { fieldErrors } from "@/lib/form";
import { loginHref, safeNext } from "@/lib/login-links";
import { markOnboardingPending } from "@/lib/onboarding";

const RESEND_SECONDS = 30;
type SignupAccount = SignInInput & { signedIn: boolean; userId: string };

/** Sign up with email and password only (D-020), then the 6 digit code from the email, then the two welcome questions. */
export function SignUpFlow({
  lang,
  next,
  providers,
}: {
  lang: string;
  next?: string;
  providers: AuthProviders | null;
}) {
  const { t } = useTranslation();
  const [account, setAccount] = useState<SignupAccount | null>(null);
  return (
    <AuthShell
      title={account ? t("account.verifyEmail") : t("signUp.title")}
      subtitle={account ? t("web.auth.confirmSubtitle") : t("signUp.subtitle")}
    >
      {account ? (
        <EmailCodeStep
          lang={lang}
          next={next}
          credentials={account}
          alreadySignedIn={account.signedIn}
          signupUserId={account.userId}
          onBack={() => setAccount(null)}
        />
      ) : (
        <AccountStep lang={lang} next={next} providers={providers} onCreated={setAccount} />
      )}
    </AuthShell>
  );
}

function AccountStep({
  lang,
  next,
  providers,
  onCreated,
}: {
  lang: string;
  next?: string;
  providers: AuthProviders | null;
  onCreated: (account: SignupAccount) => void;
}) {
  const { t } = useTranslation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [banner, setBanner] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const check = () => {
    const found = fieldErrors(signUpInputSchema, { email, password });
    setErrors(found);
    return Object.keys(found).length === 0;
  };

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBanner(null);
    if (!check()) return;
    setBusy(true);
    // No name or username here (D-020). The server makes the username from the email.
    const { data, error } = await getAuthClient().signUp.email({ email: email.trim(), password, name: "" });
    if (error) {
      const problem = describeAuthError(error);
      if (problem.field === "email" || problem.field === "password") {
        setErrors({ [problem.field]: problem.key });
      } else {
        setBanner(t(problem.key));
      }
      setBusy(false);
      return;
    }
    // Remember the new account even if confirmation is interrupted and completed later from login.
    markOnboardingPending(data.user.id);
    onCreated({ email: email.trim(), password, signedIn: Boolean(data.token), userId: data.user.id });
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-lg">
      {banner ? <Notice kind="error">{banner}</Notice> : null}
      <Field
        label={t("fields.email")}
        type="email"
        name="email"
        inputMode="email"
        autoComplete="email"
        autoCapitalize="none"
        spellCheck={false}
        value={email}
        onChange={setEmail}
        onBlur={() => email && check()}
        error={errors.email ? t(errors.email) : undefined}
      />
      <Field
        label={t("fields.password")}
        type="password"
        name="password"
        autoComplete="new-password"
        reveal
        hint={t("fields.passwordHint")}
        value={password}
        onChange={setPassword}
        error={errors.password ? t(errors.password) : undefined}
      />
      <SubmitButton busy={busy}>{t("signUp.submit")}</SubmitButton>
      <SocialSlot lang={lang} next={next} providers={providers} />
      <p className="text-center text-body-sm text-text-3">
        {t("signUp.haveAccount")}{" "}
        <Link href={loginHref(lang, next)} className="font-bold text-primary hover:underline">
          {t("signUp.logIn")}
        </Link>
      </p>
    </form>
  );
}

/** Confirm the emailed code and finish password login. The old server already issued a session at signup. */
export function EmailCodeStep({
  lang,
  next,
  credentials,
  alreadySignedIn = false,
  signupUserId,
  onBack,
}: {
  lang: string;
  next?: string;
  credentials: SignInInput;
  alreadySignedIn?: boolean;
  signupUserId?: string;
  onBack: () => void;
}) {
  const { t } = useTranslation();
  const { email, password } = credentials;
  const router = useRouter();
  const [otp, setOtp] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [resent, setResent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [verified, setVerified] = useState(false);
  const [resending, setResending] = useState(false);
  const { left, restart } = useCountdown(RESEND_SECONDS);

  const finish = (onboarding: boolean) => {
    const safe = safeNext(next);
    router.replace(
      onboarding
        ? `/${lang}/welcome-questions${safe ? `?next=${encodeURIComponent(safe)}` : ""}`
        : (safe ?? `/${lang}`),
    );
    router.refresh();
  };

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBanner(null);
    setBusy(true);
    if (!verified) {
      const found = fieldErrors(verifyCodeInputSchema, { otp });
      setError(found.otp ?? null);
      if (found.otp) {
        setBusy(false);
        return;
      }
      const { error: failure } = await getAuthClient().emailOtp.verifyEmail({
        email,
        otp,
        ...(alreadySignedIn ? {} : { password }),
      });
      if (failure) {
        const problem = describeAuthError(failure);
        if (problem.field === "otp") setError(problem.key);
        else setBanner(t(problem.key));
        setBusy(false);
        return;
      }
      setVerified(true);
    }
    if (!alreadySignedIn) {
      const { data, error: failure } = await getAuthClient().signIn.email({ email, password });
      if (failure || !data?.user) {
        setBanner(t(describeAuthError(failure).key));
        setBusy(false);
        return;
      }
      // Better Auth returns a synthetic user ID when signup matches an existing address.
      finish(data.user.id === signupUserId);
      return;
    }
    finish(Boolean(signupUserId));
  }

  async function resend() {
    if (resending) return;
    setResending(true);
    setBanner(null);
    const { error: failure } = await getAuthClient().emailOtp.sendVerificationOtp({
      email,
      type: "email-verification",
    });
    setResending(false);
    if (failure) {
      setBanner(t(describeAuthError(failure).key));
      return;
    }
    setResent(true);
    restart();
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-lg">
      <Notice kind={verified ? "success" : "info"}>
        {verified
          ? t("account.emailVerifiedDone")
          : t(resent ? "forgot.codeResent" : "forgot.codeSent", { email })}
      </Notice>
      {banner ? <Notice kind="error">{banner}</Notice> : null}
      {!verified ? (
        <Field
          label={t("fields.code")}
          name="otp"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={OTP_LENGTH}
          autoFocus
          value={otp}
          onChange={(value) => setOtp(value.replace(/\D/g, ""))}
          error={error ? t(error) : undefined}
        />
      ) : null}
      <SubmitButton busy={busy}>{t(verified ? "logIn.submit" : "web.auth.confirmButton")}</SubmitButton>
      <div className="flex flex-col items-center gap-md">
        {!verified ? <ResendCode left={left} onResend={resend} /> : null}
        {alreadySignedIn ? (
          <TextButton onClick={() => finish(Boolean(signupUserId))}>{t("web.auth.confirmLater")}</TextButton>
        ) : (
          <TextButton onClick={onBack}>{t("common.back")}</TextButton>
        )}
      </div>
    </form>
  );
}
