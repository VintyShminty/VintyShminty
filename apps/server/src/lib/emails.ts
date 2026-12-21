import type { Locale } from "@vinty/shared";
import type { MailMessage } from "./mail.js";

export type CodeEmailKind = "forget-password" | "email-verification" | "change-email" | "sign-in";

const COPY: Record<
  Locale,
  Record<CodeEmailKind, { subject: string; intro: string }> & {
    expires: string;
    ignore: string;
    signOff: string;
    verificationFallback: string;
    verificationLink: string;
  }
> = {
  en: {
    "forget-password": {
      subject: "Your Basta password reset code",
      intro: "Use this code to choose a new password.",
    },
    "email-verification": {
      subject: "Confirm your email for Basta",
      intro: "Use this code to confirm your email address.",
    },
    "change-email": {
      subject: "Confirm your new email for Basta",
      intro: "Use this code to confirm your new email address.",
    },
    "sign-in": { subject: "Your Basta log in code", intro: "Use this code to log in." },
    expires: "The code works for 10 minutes.",
    ignore: "If you did not ask for this, you can ignore this email.",
    signOff: "The Basta team",
    verificationFallback:
      "If your app does not show a code field, log in on the Basta website using the same email and password. Enter the newest code there, then return to the app.",
    verificationLink: "Log in on the website",
  },
  he: {
    "forget-password": {
      subject: "קוד לאיפוס הסיסמה שלך ב-Basta",
      intro: "השתמשו בקוד הזה כדי לבחור סיסמה חדשה.",
    },
    "email-verification": {
      subject: "אישור האימייל שלך ב-Basta",
      intro: "השתמשו בקוד הזה כדי לאשר את כתובת האימייל.",
    },
    "change-email": {
      subject: "אישור האימייל החדש שלך ב-Basta",
      intro: "השתמשו בקוד הזה כדי לאשר את כתובת האימייל החדשה.",
    },
    "sign-in": { subject: "קוד הכניסה שלך ל-Basta", intro: "השתמשו בקוד הזה כדי להיכנס." },
    expires: "הקוד תקף ל-10 דקות.",
    ignore: "אם לא ביקשתם את זה, אפשר להתעלם מהאימייל.",
    signOff: "צוות Basta",
    verificationFallback:
      "אם האפליקציה אינה מציגה שדה להזנת הקוד, התחברו לאתר של Basta עם אותם אימייל וסיסמה. הזינו שם את הקוד החדש ביותר וחזרו לאפליקציה.",
    verificationLink: "כניסה לאתר",
  },
};

/** Email with a 6 digit code. The colours are the Cobalt palette (docs/design.md). */
export function codeEmail(
  to: string,
  kind: CodeEmailKind,
  code: string,
  locale: Locale,
  verificationLoginUrl?: string,
): MailMessage {
  const c = COPY[locale];
  const dir = locale === "he" ? "rtl" : "ltr";
  const fallback = kind === "email-verification" ? verificationLoginUrl : undefined;
  const fallbackText = fallback ? `\n\n${c.verificationFallback}\n${fallback}` : "";
  const text = `${c[kind].intro}\n\n${code}\n\n${c.expires}${fallbackText}\n${c.ignore}\n\n${c.signOff}`;
  const html = `<!doctype html>
<html dir="${dir}" lang="${locale}">
<body style="margin:0;padding:24px;background:#F6F8FD;font-family:-apple-system,Helvetica,Arial,sans-serif;color:#1F1D1C;">
  <div style="max-width:420px;margin:0 auto;background:#FFFFFF;border:1px solid #DADFEC;border-radius:20px;padding:32px;">
    <div style="font-size:22px;font-weight:800;letter-spacing:-0.5px;color:#1E3B8F;">Basta</div>
    <p style="font-size:16px;line-height:24px;margin:24px 0 16px;">${c[kind].intro}</p>
    <div style="font-size:36px;font-weight:700;letter-spacing:8px;text-align:center;background:#E9EEFA;color:#1E3B8F;border-radius:12px;padding:16px 0;direction:ltr;">${code}</div>
    <p style="font-size:14px;line-height:20px;color:#4A4644;margin:16px 0 0;">${c.expires}<br>${c.ignore}</p>
    ${fallback ? `<p style="font-size:14px;line-height:20px;color:#4A4644;margin:16px 0 0;">${c.verificationFallback}<br><a href="${fallback}" style="color:#1E3B8F;">${c.verificationLink}</a></p>` : ""}
    <p style="font-size:14px;line-height:20px;color:#4A4644;margin:24px 0 0;">${c.signOff}</p>
  </div>
</body>
</html>`;
  return { to, subject: c[kind].subject, text, html };
}
