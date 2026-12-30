"use client";
import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { LogOut, MailCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { confirmEmailCheckCode, sendEmailCheckCode, type EmailCheckState } from "@/lib/account/email-check-actions";

const TEXT = {
  en: {
    title: "Verify your email", intro: "Every account needs a verified email. We send you a 6-digit code.",
    addIntro: "Add your email to keep using your account. We send you a 6-digit code to check it.",
    email: "Email address", send: "Send code", resend: "Send a new code", code: "6-digit code", confirm: "Verify",
    sentTo: "Code sent to", change: "Use another email", signOut: "Sign out",
    errors: {
      email: "Enter a valid email address.", gmailOnly: "Only Gmail addresses (@gmail.com) can be used.",
      taken: "Another account already uses this email.", rateLimited: "Too many tries. Please wait a while.",
      wait: "A code is already on its way. Wait a minute before asking for another.", send: "The code could not be sent. Try again.",
      codeFormat: "Enter the 6 digits from the email.", wrong: "Wrong code.", expired: "The code expired. Send a new one.",
      locked: "Too many wrong codes. Send a new one.", signedOut: "Please sign in again.",
    } as Record<string, string>,
    triesLeft: (n: number) => `${n} ${n === 1 ? "try" : "tries"} left.`,
  },
  am: {
    title: "ኢሜይልዎን ያረጋግጡ", intro: "እያንዳንዱ መለያ የተረጋገጠ ኢሜይል ያስፈልገዋል። ባለ 6 አሃዝ ኮድ እንልክልዎታለን።",
    addIntro: "መለያዎን መጠቀም ለመቀጠል ኢሜይልዎን ያክሉ። ለማረጋገጥ ባለ 6 አሃዝ ኮድ እንልክልዎታለን።",
    email: "የኢሜይል አድራሻ", send: "ኮድ ላክ", resend: "አዲስ ኮድ ላክ", code: "ባለ 6 አሃዝ ኮድ", confirm: "አረጋግጥ",
    sentTo: "ኮዱ የተላከው ወደ", change: "ሌላ ኢሜይል ተጠቀም", signOut: "ውጣ",
    errors: {
      email: "ትክክለኛ የኢሜይል አድራሻ ያስገቡ።", gmailOnly: "የGmail አድራሻዎች (@gmail.com) ብቻ ይፈቀዳሉ።",
      taken: "ይህን ኢሜይል ሌላ መለያ እየተጠቀመበት ነው።", rateLimited: "በጣም ብዙ ሙከራዎች። እባክዎ ትንሽ ይጠብቁ።",
      wait: "ኮድ ተልኳል። ሌላ ከመጠየቅዎ በፊት አንድ ደቂቃ ይጠብቁ።", send: "ኮዱ ሊላክ አልቻለም። እንደገና ይሞክሩ።",
      codeFormat: "ከኢሜይሉ 6ቱን አሃዞች ያስገቡ።", wrong: "የተሳሳተ ኮድ።", expired: "ኮዱ ጊዜው አልፏል። አዲስ ይላኩ።",
      locked: "በጣም ብዙ የተሳሳቱ ኮዶች። አዲስ ይላኩ።", signedOut: "እባክዎ እንደገና ይግቡ።",
    } as Record<string, string>,
    triesLeft: (n: number) => `${n} ሙከራ ቀርቷል።`,
  },
};

/**
 * 0192: shown INSTEAD of the app until the account has a verified email (like the terms screen). Email accounts get a
 * code to their sign-in email; phone accounts type an email first.
 */
export function EmailCheckGate({ email, phoneAccount, locale, signOut }: {
  email: string | null; phoneAccount: boolean; locale: "en" | "am"; signOut: () => Promise<void>;
}) {
  const L = TEXT[locale];
  const router = useRouter();
  const [sendState, send, sending] = useActionState<EmailCheckState, FormData>(sendEmailCheckCode, {});
  const [codeState, confirm, confirming] = useActionState<EmailCheckState, FormData>(confirmEmailCheckCode, {});
  const done = sendState.done || codeState.done;
  useEffect(() => { if (done) router.refresh(); }, [done, router]);
  const sentTo = codeState.sent ?? sendState.sent ?? null;
  // Once a code went out (or the person typed a wrong one), show the code field; "Use another email" goes back.
  const showCode = !!sentTo && !(codeState.error === "expired" || codeState.error === "locked" || codeState.error === "taken");
  const error = (codeState.error && codeState.error !== "expired" && codeState.error !== "locked" ? codeState.error : null) ?? sendState.error ?? codeState.error;
  const message = error ? `${L.errors[error] ?? L.errors.send}${codeState.error === "wrong" && codeState.tries != null ? ` ${L.triesLeft(codeState.tries)}` : ""}` : null;

  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-muted/40 p-4" role="dialog" aria-modal="true" aria-labelledby="email-check-title" data-testid="email-check-gate" lang={locale}>
      <div className="w-full max-w-md space-y-4 rounded-2xl border bg-background p-6 shadow-xl">
        <div className="flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-full bg-primary/10 text-primary"><MailCheck className="size-5" aria-hidden /></span>
          <h1 id="email-check-title" className="text-lg font-semibold">{L.title}</h1>
        </div>
        <p className="text-sm text-muted-foreground">{phoneAccount && !email ? L.addIntro : L.intro}</p>

        <form action={send} className="space-y-2">
          {phoneAccount ? (
            <label className="block space-y-1 text-sm">
              <span className="font-medium">{L.email}</span>
              <Input name="email" type="email" required autoComplete="email" defaultValue={sentTo ?? email ?? ""} data-testid="email-check-email" />
            </label>
          ) : (
            <p className="rounded-lg bg-muted px-3 py-2 text-sm font-medium" data-testid="email-check-address">{email}</p>
          )}
          <Button type="submit" variant={showCode ? "outline" : "default"} className="w-full" disabled={sending} data-testid="email-check-send">
            {showCode ? L.resend : L.send}
          </Button>
        </form>

        {showCode && (
          <form action={confirm} className="space-y-2">
            <p className="text-sm">{L.sentTo} <strong>{sentTo}</strong></p>
            <input type="hidden" name="sent" value={sentTo ?? ""} />
            <label className="block space-y-1 text-sm">
              <span className="font-medium">{L.code}</span>
              <Input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} required className="text-center text-lg tracking-[0.4em]" data-testid="email-check-code" />
            </label>
            <Button type="submit" className="w-full" disabled={confirming} data-testid="email-check-confirm">{L.confirm}</Button>
          </form>
        )}

        {message && <p role="alert" className="text-sm text-destructive" data-testid="email-check-error">{message}</p>}

        <form action={signOut}>
          <Button type="submit" variant="ghost" className="w-full text-muted-foreground"><LogOut className="size-4" aria-hidden /> {L.signOut}</Button>
        </form>
      </div>
    </div>
  );
}
