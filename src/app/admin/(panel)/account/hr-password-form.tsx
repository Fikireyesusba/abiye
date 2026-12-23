"use client";
import { useActionState, useEffect, useState } from "react";
import { KeyRound, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { setHrPassword, type HrPasswordState } from "@/lib/hr/password-actions";

/** HR portal password (0176): its own password for hr.abiye.site, same email. Confirmed with the admin password. */
export function HrPasswordForm({ setAt }: { setAt: string | null }) {
  const [state, action, pending] = useActionState<HrPasswordState, FormData>(setHrPassword, {});
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- close the form once the server confirms the change
  useEffect(() => { if (state.ok && state.at) { setOpen(false); setSaved(true); } }, [state.ok, state.at]);
  if (!open) {
    return (
      <div className="space-y-3" data-testid="hr-password-closed">
        {saved && <p role="status" className="rounded-md bg-success/10 p-3 text-sm text-success">✓ HR password saved.</p>}
        <p className="text-sm text-muted-foreground" data-testid="hr-password-state">{setAt ? `Set on ${setAt}.` : "Not set yet: you cannot sign in to the HR portal."}</p>
        <Button type="button" variant="outline" onClick={() => { setOpen(true); setSaved(false); }} data-testid="hr-password-open"><KeyRound /> {setAt ? "Change HR password" : "Set HR password"}</Button>
      </div>
    );
  }
  return (
    <form action={action} className="space-y-4" data-testid="hr-password-form">
      <div className="space-y-2">
        <Label htmlFor="hr-current">Your admin password</Label>
        <Input id="hr-current" name="current" type="password" autoComplete="current-password" required autoFocus />
      </div>
      <div className="space-y-2">
        <Label htmlFor="hr-new">New HR password</Label>
        <Input id="hr-new" name="password" type="password" autoComplete="new-password" minLength={12} required />
      </div>
      <div className="space-y-2">
        <Label htmlFor="hr-confirm">Confirm HR password</Label>
        <Input id="hr-confirm" name="confirm" type="password" autoComplete="new-password" required />
      </div>
      {state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
      <div className="flex gap-2">
        <Button type="submit" disabled={pending}>{pending && <Loader2 className="animate-spin" />} Save HR password</Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)} disabled={pending}>Cancel</Button>
      </div>
    </form>
  );
}
