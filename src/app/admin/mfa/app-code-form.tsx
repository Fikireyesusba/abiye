"use client";
import { useActionState } from "react";
import { Loader2, Send, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { sendAppCode, verifyAppCode, type AppCodeState } from "@/lib/auth/app-code-actions";

/** Courier / Business apps (0181): the 6-digit code sent by SMS or email when signing in on a new phone. */
export function AppCodeForm({ next, waiting, resendIn }: { next: string; waiting: boolean; resendIn: number }) {
  const [state, action, pending] = useActionState<AppCodeState, FormData>(verifyAppCode, {});
  const [sendState, send, sending] = useActionState<AppCodeState, FormData>(sendAppCode, {});
  return (
    <div className="space-y-4" data-testid="app-code">
      {waiting && (
        <form action={action} className="space-y-4">
          <input type="hidden" name="next" value={next} />
          <div className="space-y-2">
            <Label htmlFor="code">6-digit code</Label>
            <Input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required autoFocus
              className="text-center font-mono text-2xl tracking-[0.4em]" data-testid="app-code-input" />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="remember" defaultChecked className="accent-[var(--primary)]" data-testid="app-code-remember" />
            Remember this phone for 30 days
          </label>
          {state.error && <p role="alert" className="rounded-md bg-destructive/5 p-3 text-sm text-destructive" data-testid="app-code-error">{state.error}</p>}
          <Button type="submit" className="w-full" size="lg" disabled={pending} data-testid="app-code-submit">
            {pending ? <Loader2 className="animate-spin" /> : <ShieldCheck />} Verify
          </Button>
        </form>
      )}
      <form action={send} className="text-center">
        <input type="hidden" name="next" value={next} />
        <Button type="submit" variant={waiting ? "link" : "default"} size={waiting ? "default" : "lg"} className={waiting ? "" : "w-full"}
          disabled={sending || (waiting && resendIn > 0)} data-testid="app-code-send">
          {sending ? <Loader2 className="animate-spin" /> : !waiting && <Send />}
          {waiting ? (resendIn > 0 ? `Send a new code in ${resendIn} s` : "Send a new code") : "Send me a code"}
        </Button>
        {sendState.error && <p role="alert" className="mt-2 text-sm text-destructive">{sendState.error}</p>}
      </form>
    </div>
  );
}
