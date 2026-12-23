"use client";
import Link from "next/link";
import { useActionState } from "react";
import { CheckCircle2, Loader2, Save, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { finishAppReset, requestAppReset, type AppResetState } from "@/lib/auth/app-reset-actions";

/** Courier / Business apps (0181): email or phone → 6-digit code (SMS or email) → new password. */
export function AppResetForm() {
  const [asked, ask, asking] = useActionState<AppResetState, FormData>(requestAppReset, {});
  const [state, finish, finishing] = useActionState<AppResetState, FormData>(finishAppReset, {});
  if (state.step === "done") {
    return (
      <div className="space-y-4 text-center" role="status" data-testid="app-reset-done">
        <CheckCircle2 className="mx-auto size-10 text-success" aria-hidden />
        <p className="font-medium">Done — your password has been changed.</p>
        <p className="text-sm text-muted-foreground">You have been signed out on every device.</p>
        <Button asChild className="w-full"><Link href="/admin/login">Sign in</Link></Button>
      </div>
    );
  }
  if (asked.step !== "code") {
    return (
      <form action={ask} className="space-y-4" data-testid="app-reset-ask">
        <div className="space-y-2">
          <Label htmlFor="ar-who">Email or phone number</Label>
          <Input id="ar-who" name="who" type="text" inputMode="email" autoComplete="username" required defaultValue={asked.who} data-testid="app-reset-who" />
        </div>
        {asked.error && <p role="alert" className="rounded-md bg-destructive/5 p-3 text-sm text-destructive">{asked.error}</p>}
        <Button type="submit" size="lg" className="w-full" disabled={asking} data-testid="app-reset-send">
          {asking ? <Loader2 className="animate-spin" /> : <Send />} Send me a code
        </Button>
      </form>
    );
  }
  return (
    <form action={finish} className="space-y-4" data-testid="app-reset-code">
      <p className="rounded-md bg-muted p-3 text-sm" role="status">
        {asked.to ? `We sent a 6-digit code to ${asked.to}.` : "If this account exists, we sent it a 6-digit code."}
      </p>
      <div className="space-y-2">
        <Label htmlFor="ar-code">6-digit code</Label>
        <Input key={state.error ?? "code"} id="ar-code" name="code" defaultValue={state.code} inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code" required autoFocus
          className="text-center font-mono text-2xl tracking-[0.4em]" data-testid="app-reset-code-input" />
      </div>
      <div className="space-y-2">
        <Label htmlFor="ar-new">New password</Label>
        <Input id="ar-new" name="password" type="password" autoComplete="new-password" minLength={12} required aria-describedby="ar-hint" />
        <p id="ar-hint" className="text-xs text-muted-foreground">At least 12 characters, with upper-case, lower-case letters and a number.</p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="ar-confirm">New password again</Label>
        <Input id="ar-confirm" name="confirm" type="password" autoComplete="new-password" minLength={12} required />
      </div>
      {state.error && <p role="alert" className="rounded-md bg-destructive/5 p-3 text-sm text-destructive" data-testid="app-reset-error">{state.error}</p>}
      <Button type="submit" size="lg" className="w-full" disabled={finishing} data-testid="app-reset-save">
        {finishing ? <Loader2 className="animate-spin" /> : <Save />} Save new password
      </Button>
    </form>
  );
}
