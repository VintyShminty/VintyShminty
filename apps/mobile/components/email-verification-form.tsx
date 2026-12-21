import { zodResolver } from "@hookform/resolvers/zod";
import { OTP_LENGTH, type SignInInput, verifyCodeInputSchema } from "@vinty/shared";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { FormInput } from "@/components/form-input";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { authClient } from "@/lib/auth-client";
import { describeAuthError } from "@/lib/auth-errors";

const RESEND_SECONDS = 30;

/** Confirmation for a logged-out person. The password stays in memory until verification and login finish. */
export function EmailVerificationForm({
  credentials,
  onSignedIn,
  onBack,
}: {
  credentials: SignInInput;
  onSignedIn?: (userId: string) => void;
  onBack: () => void;
}) {
  const { t } = useTranslation();
  const { email, password } = credentials;
  const [banner, setBanner] = useState<string | null>(null);
  const [verified, setVerified] = useState(false);
  const [resent, setResent] = useState(false);
  const [resending, setResending] = useState(false);
  const [wait, setWait] = useState(RESEND_SECONDS);
  const { control, handleSubmit, setError, formState } = useForm({
    resolver: zodResolver(verifyCodeInputSchema),
    defaultValues: { otp: "" },
  });

  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait((seconds) => seconds - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  const resend = async () => {
    if (resending) return;
    setResending(true);
    setBanner(null);
    const { error } = await authClient.emailOtp.sendVerificationOtp({ email, type: "email-verification" });
    setResending(false);
    if (error) {
      setBanner(t(describeAuthError(error).key));
      return;
    }
    setWait(RESEND_SECONDS);
    setResent(true);
  };

  const onSubmit = handleSubmit(async ({ otp }) => {
    setBanner(null);
    if (!verified) {
      const { error } = await authClient.emailOtp.verifyEmail({ email, otp, ...{ password } });
      if (error) {
        const problem = describeAuthError(error);
        if (problem.field === "otp") setError("otp", { message: problem.key });
        else setBanner(t(problem.key));
        return;
      }
      setVerified(true);
    }
    const { data, error } = await authClient.signIn.email({ email, password });
    if (error || !data?.user) {
      setBanner(t(describeAuthError(error).key));
      return;
    }
    onSignedIn?.(data.user.id);
  });

  return (
    <View className="gap-lg">
      <Banner variant={verified ? "success" : "info"}>
        {verified
          ? t("account.emailVerifiedDone")
          : t(resent ? "forgot.codeResent" : "forgot.codeSent", { email })}
      </Banner>
      {banner ? <Banner variant="error">{banner}</Banner> : null}
      {!verified ? (
        <FormInput
          control={control}
          name="otp"
          label={t("fields.code")}
          keyboardType="number-pad"
          maxLength={OTP_LENGTH}
          autoComplete="one-time-code"
          textContentType="oneTimeCode"
          returnKeyType="go"
          onSubmitEditing={onSubmit}
        />
      ) : null}
      <Button size="lg" loading={formState.isSubmitting} onPress={onSubmit}>
        <Text>{t(verified ? "logIn.submit" : "web.auth.confirmButton")}</Text>
      </Button>
      {!verified ? (
        <Text
          variant="bodySmall"
          weight={700}
          className={wait > 0 || resending ? "self-center text-text-4" : "self-center text-primary"}
          role="link"
          onPress={wait > 0 || resending ? undefined : resend}
        >
          {wait > 0 ? t("forgot.resendIn", { seconds: wait }) : t("forgot.resend")}
        </Text>
      ) : null}
      <Text
        variant="bodySmall"
        weight={700}
        className="self-center text-primary"
        role="link"
        onPress={onBack}
      >
        {t("common.back")}
      </Text>
    </View>
  );
}
