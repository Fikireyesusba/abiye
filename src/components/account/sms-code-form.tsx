"use client";
import { useActionState, useEffect, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { resendSmsCode, verifySmsCode, type SmsState } from "@/lib/account/sms-actions";

/** The 6-digit SMS code: phones offer to fill it in from the message (one-time-code). */
export function SmsCodeForm({ purpose, channel = "sms", remember, resendIn }: {
  purpose: "signin" | "signup" | "reset"; channel?: "sms" | "email"; remember: boolean; resendIn: number;
}) {
  const t = useTranslations("account");
  const te = useTranslations("account.errors");
  const [state, action, pending] = useActionState<SmsState, FormData>(verifySmsCode, {});
  const [resendState, resend, resending] = useActionState<SmsState, FormData>(resendSmsCode, {});
  const [wait, setWait] = useState(resendIn);
  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);
  const sentAgain = resendState.ok === "smsResent";
  return (
    <div className="space-y-4" data-testid="sms-verify" data-purpose={purpose} data-channel={channel}>
      <form action={action} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="code">{t("smsCode")}</Label>
          <Input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required autoFocus
            className="text-center font-mono text-2xl tracking-[0.5em]" data-testid="sms-code" />
          <p className="text-xs text-muted-foreground">{channel === "email" ? t("emailHint") : t("smsHint")}</p>
        </div>
        {remember && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="remember" defaultChecked className="accent-[var(--primary)]" data-testid="sms-remember" />
            {t("smsRemember")}
          </label>
        )}
        {state.error && (
          <p role="alert" className="rounded-md bg-destructive/5 p-3 text-sm text-destructive" data-testid="sms-error">
            {state.error === "smsWrong" ? te("smsWrong", { tries: state.tries ?? 0 }) : te(state.error)}
          </p>
        )}
        <Button type="submit" size="lg" className="w-full" disabled={pending} data-testid="sms-submit">
          {pending && <Loader2 className="animate-spin" />} {purpose === "reset" ? t("smsContinue") : t("smsVerify")}
        </Button>
      </form>
      <form action={async (fd) => { await resend(fd); setWait(60); }} className="text-center">
        <Button type="submit" variant="link" disabled={resending || wait > 0} data-testid="sms-resend">
          {wait > 0 ? t("smsResendIn", { seconds: wait }) : t("smsResend")}
        </Button>
        {sentAgain && <p className="text-xs text-success" role="status">{t("smsResent")}</p>}
        {resendState.error && <p className="text-xs text-destructive" role="alert">{te(resendState.error)}</p>}
      </form>
      <p className="text-center text-sm"><Link href="/account/login" className="text-muted-foreground hover:underline">{t("smsBack")}</Link></p>
    </div>
  );
}
