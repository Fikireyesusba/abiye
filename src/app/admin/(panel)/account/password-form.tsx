"use client";
import { useActionState, useEffect, useState } from "react";
import { KeyRound, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { changePassword, type PasswordState } from "@/lib/auth/actions";

/** Locked until "Change password": current password, new password twice (+ authenticator code for the Super Admin), then "Save password" locks it again. */
export function PasswordForm({ needsCode = false }: { needsCode?: boolean }) {
  const [state, action, pending] = useActionState<PasswordState, FormData>(changePassword, {});
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- close the form once the server confirms the change
  useEffect(() => { if (state.ok && state.at) { setOpen(false); setSaved(true); } }, [state.ok, state.at]);
  if (!open) {
    return (
      <div className="space-y-3" data-testid="password-closed">
        <p className="text-sm text-muted-foreground">Your password is hidden. To change it you need your current password.</p>
        {saved && <p role="status" className="rounded-md bg-success/10 p-3 text-sm text-success">✓ Password changed.</p>}
        <Button type="button" variant="outline" onClick={() => { setOpen(true); setSaved(false); }}><KeyRound /> Change password</Button>
      </div>
    );
  }
  return (
    <form action={action} className="space-y-4" data-testid="password-open">
      <div className="space-y-2">
        <Label htmlFor="current">Current password</Label>
        <Input id="current" name="current" type="password" autoComplete="current-password" required autoFocus />
      </div>
      <div className="space-y-2">
        <Label htmlFor="password">New password</Label>
        <Input id="password" name="password" type="password" autoComplete="new-password" minLength={12} required />
        <p className="text-xs text-muted-foreground">At least 12 characters, with upper-case, lower-case letters and a number.</p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="confirm">Confirm new password</Label>
        <Input id="confirm" name="confirm" type="password" autoComplete="new-password" required />
      </div>
      {needsCode && (
        <div className="space-y-2">
          <Label htmlFor="pw-code">6-digit code from your authenticator app</Label>
          <Input id="pw-code" name="code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code" required className="max-w-40 font-mono tracking-widest" />
        </div>
      )}
      {state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
      <div className="flex gap-2">
        <Button type="submit" disabled={pending}>{pending && <Loader2 className="animate-spin" />} Save password</Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)} disabled={pending}>Cancel</Button>
      </div>
    </form>
  );
}
