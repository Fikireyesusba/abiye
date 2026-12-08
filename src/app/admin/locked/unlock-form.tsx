"use client";
import { useActionState } from "react";
import { Loader2, Unlock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { unlockScreen, type UnlockState } from "@/lib/admin/screen-lock-actions";

export function UnlockForm() {
  const [state, action, pending] = useActionState<UnlockState, FormData>(unlockScreen, {});
  return (
    <form action={action} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="pin">Your PIN</Label>
        <Input id="pin" name="pin" type="password" inputMode="numeric" autoComplete="off" pattern="[0-9]{4,6}" minLength={4} maxLength={6} required autoFocus
          className="text-center font-mono text-2xl tracking-[0.4em]" data-testid="unlock-pin" />
      </div>
      {state.error && <p role="alert" className="rounded-md bg-destructive/5 p-3 text-sm text-destructive">{state.error}</p>}
      <Button type="submit" className="w-full" size="lg" disabled={pending}>
        {pending ? <Loader2 className="animate-spin" /> : <Unlock />} Unlock
      </Button>
    </form>
  );
}
