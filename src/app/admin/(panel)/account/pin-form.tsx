"use client";
import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { saveLockPin } from "@/lib/admin/screen-lock-actions";
import type { ActionResult } from "@/lib/admin/result";

const pinProps = { type: "password", inputMode: "numeric", pattern: "[0-9]{4,6}", minLength: 4, maxLength: 6, required: true, autoComplete: "off", className: "font-mono tracking-[0.3em]" } as const;

/** Locked until "Change PIN" / "Set PIN": current PIN (when one is set), new PIN twice, then "Save PIN" locks it again. */
export function PinForm({ hasPin, startOpen = false }: { hasPin: boolean; startOpen?: boolean }) {
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(saveLockPin, null);
  const [open, setOpen] = useState(startOpen);
  const [saved, setSaved] = useState<string | null>(null);
  const router = useRouter();
  useEffect(() => {
    if (state?.ok) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- close the form once the server confirms the change
      setOpen(false);
      setSaved(state.message ?? "PIN saved.");
      router.refresh();
    }
  }, [state, router]);
  if (!open) {
    return (
      <div className="space-y-3" data-testid="pin-closed">
        <p>{hasPin ? "✓ A PIN is set." : "No PIN set yet."}</p>
        {saved && <p role="status" className="rounded-md bg-success/10 p-3 text-success">✓ {saved}</p>}
        <Button type="button" variant="outline" onClick={() => { setOpen(true); setSaved(null); }}><Lock /> {hasPin ? "Change PIN" : "Set PIN"}</Button>
      </div>
    );
  }
  return (
    <form action={action} className="space-y-3" data-testid="pin-open">
      {hasPin && (
        <div className="space-y-1"><Label htmlFor="pin-current">Current PIN</Label><Input id="pin-current" name="current" {...pinProps} autoFocus /></div>
      )}
      <div className="space-y-1"><Label htmlFor="pin-new">New PIN (4–6 digits)</Label><Input id="pin-new" name="pin" {...pinProps} autoFocus={!hasPin} /></div>
      <div className="space-y-1"><Label htmlFor="pin-confirm">Repeat the new PIN</Label><Input id="pin-confirm" name="confirm" {...pinProps} /></div>
      {state && !state.ok && <p role="alert" className="text-destructive">{state.error}</p>}
      <div className="flex gap-2">
        <Button type="submit" disabled={pending}>{pending && <Loader2 className="animate-spin" />} Save PIN</Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)} disabled={pending}>Cancel</Button>
      </div>
    </form>
  );
}
