"use client";
import { useActionState } from "react";
import { Loader2, Send, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { resendStaffCode, verifyStaffCode, type StaffCodeState } from "@/lib/auth/staff-code-actions";

/** Office staff sign-in (0186): the 6-digit code sent to the work email, before the authenticator code. */
export function StaffCodeForm({ next, waiting, resendIn }: { next: string; waiting: boolean; resendIn: number }) {
  const [state, action, pending] = useActionState<StaffCodeState, FormData>(verifyStaffCode, {});
  const [sendState, send, sending] = useActionState<StaffCodeState, FormData>(resendStaffCode, {});
  return (
    <div className="space-y-4" data-testid="staff-code">
      {waiting && (
        <form action={action} className="space-y-4">
          <input type="hidden" name="next" value={next} />
          <div className="space-y-2">
            <Label htmlFor="code">6-digit code from the email</Label>
            <Input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required autoFocus
              className="text-center font-mono text-2xl tracking-[0.4em]" data-testid="staff-code-input" />
          </div>
          {state.error && <p role="alert" className="rounded-md bg-destructive/5 p-3 text-sm text-destructive" data-testid="staff-code-error">{state.error}</p>}
          <Button type="submit" className="w-full" size="lg" disabled={pending} data-testid="staff-code-submit">
            {pending ? <Loader2 className="animate-spin" /> : <ShieldCheck />} Continue
          </Button>
        </form>
      )}
      <form action={send} className="text-center">
        <input type="hidden" name="next" value={next} />
        <Button type="submit" variant={waiting ? "link" : "default"} size={waiting ? "default" : "lg"} className={waiting ? "" : "w-full"}
          disabled={sending || (waiting && resendIn > 0)} data-testid="staff-code-send">
          {sending ? <Loader2 className="animate-spin" /> : !waiting && <Send />}
          {waiting ? (resendIn > 0 ? `Send a new code in ${resendIn} s` : "Send a new code") : "Send me a code"}
        </Button>
        {sendState.error && <p role="alert" className="mt-2 text-sm text-destructive">{sendState.error}</p>}
      </form>
    </div>
  );
}
