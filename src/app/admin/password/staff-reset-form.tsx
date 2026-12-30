"use client";
import Link from "next/link";
import { useActionState } from "react";
import { CheckCircle2, Loader2, Save, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { finishStaffReset, requestStaffReset, type StaffResetState } from "@/lib/auth/staff-reset-actions";

/** 0196: office staff forgot their password — work email → code by email → code + authenticator code + new password. */
export function StaffResetForm() {
  const [asked, ask, asking] = useActionState<StaffResetState, FormData>(requestStaffReset, {});
  const [state, finish, finishing] = useActionState<StaffResetState, FormData>(finishStaffReset, {});
  if (state.step === "done") {
    return (
      <div className="space-y-4 text-center" role="status" data-testid="staff-reset-done">
        <CheckCircle2 className="mx-auto size-10 text-success" aria-hidden />
        <p className="font-medium">Done — your password has been changed.</p>
        <p className="text-sm text-muted-foreground">You have been signed out on every device.</p>
        <Button asChild className="w-full"><Link href="/admin/login">Sign in</Link></Button>
      </div>
    );
  }
  if (asked.step !== "code") {
    return (
      <form action={ask} className="space-y-4" data-testid="staff-reset-ask">
        <div className="space-y-2">
          <Label htmlFor="sr-email">Work email</Label>
          <Input id="sr-email" name="email" type="email" autoComplete="username" required defaultValue={asked.email} data-testid="staff-reset-email" />
        </div>
        {asked.error && <p role="alert" className="rounded-md bg-destructive/5 p-3 text-sm text-destructive">{asked.error}</p>}
        <Button type="submit" size="lg" className="w-full" disabled={asking} data-testid="staff-reset-send">
          {asking ? <Loader2 className="animate-spin" /> : <Send />} Email me a code
        </Button>
      </form>
    );
  }
  return (
    <form action={finish} className="space-y-4" data-testid="staff-reset-code">
      <input type="hidden" name="email" value={asked.email ?? ""} />
      <p className="rounded-md bg-muted p-3 text-sm" role="status">If {asked.email} is a team account, we emailed it a 6-digit code.</p>
      <div className="space-y-2">
        <Label htmlFor="sr-code">Code from the email</Label>
        <Input key={state.error ?? "code"} id="sr-code" name="code" defaultValue={state.code} inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code" required autoFocus
          className="text-center font-mono text-2xl tracking-[0.4em]" data-testid="staff-reset-code-input" />
      </div>
      <div className="space-y-2">
        <Label htmlFor="sr-totp">Authenticator app code</Label>
        <Input id="sr-totp" name="totp" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="off" className="text-center font-mono tracking-[0.3em]" aria-describedby="sr-totp-hint" data-testid="staff-reset-totp" />
        <p id="sr-totp-hint" className="text-xs text-muted-foreground">Leave empty only if you have never set up two-step login.</p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="sr-new">New password</Label>
        <Input id="sr-new" name="password" type="password" autoComplete="new-password" minLength={12} required aria-describedby="sr-hint" data-testid="staff-reset-password" />
        <p id="sr-hint" className="text-xs text-muted-foreground">At least 12 characters, with upper-case, lower-case letters and a number.</p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="sr-confirm">New password again</Label>
        <Input id="sr-confirm" name="confirm" type="password" autoComplete="new-password" minLength={12} required data-testid="staff-reset-confirm" />
      </div>
      {state.error && <p role="alert" className="rounded-md bg-destructive/5 p-3 text-sm text-destructive" data-testid="staff-reset-error">{state.error}</p>}
      <Button type="submit" size="lg" className="w-full" disabled={finishing} data-testid="staff-reset-save">
        {finishing ? <Loader2 className="animate-spin" /> : <Save />} Save new password
      </Button>
    </form>
  );
}
