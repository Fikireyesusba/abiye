import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { AuthCard } from "@/components/account/auth-card";
import { SmsCodeForm } from "@/components/account/sms-code-form";
import { clientIpKey, rateLimit } from "@/lib/security/rate-limit";
import { maskPhone, readChallenge, resendWaitSeconds, smsGate } from "@/lib/sms/service";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("account");
  return { title: t("smsTitle"), robots: { index: false } };
}

/** Enter the 6-digit code sent by SMS (sign-in, new phone account, forgot password). */
export default async function VerifyCodePage() {
  if (!(await rateLimit(`sms-page:${await clientIpKey()}`, 60, 600))) redirect("/account/login");
  const ch = await readChallenge();
  if (!ch) redirect("/account/login");
  const t = await getTranslations("account");
  const gate = await smsGate(ch.phone);
  const resendIn = resendWaitSeconds(ch.createdAt);
  return (
    <AuthCard title={t("smsTitle")} intro={t("smsIntro", { phone: maskPhone(ch.phone) })}>
      <SmsCodeForm
        purpose={ch.purpose}
        remember={ch.purpose !== "reset" && gate?.signinMode === "new_device"}
        resendIn={resendIn}
      />
    </AuthCard>
  );
}
