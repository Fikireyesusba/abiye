"use client";
import { useCallback, useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { Fingerprint, KeyRound, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";
import { biometricFailed, finishBiometricSignIn } from "@/lib/auth/biometric-actions";
import { BIOMETRIC_REQUEST, bioCancelled, readBioId, writeBioId } from "@/lib/auth/biometric-device";

/**
 * Second sign-in step with the phone's fingerprint / face (Courier and Business apps, after Settings → Biometric login).
 * Shown only on the phone that saved the key; `children` (the 6-digit code form) stays one tap away.
 */
export function BiometricVerify({ userId, ids, next, children }: { userId: string; ids: string[]; next: string; children: ReactNode }) {
  const [factorId, setFactorId] = useState<string | null>(null);
  const [useCode, setUseCode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const auto = useRef(false);

  const verify = useCallback((id: string) => start(async () => {
    setError(null);
    const supabase = createSupabaseBrowserClient();
    const { error: e } = await supabase.auth.mfa.webauthn.authenticate({ factorId: id }, BIOMETRIC_REQUEST as unknown as Parameters<typeof supabase.auth.mfa.webauthn.authenticate>[1]);
    if (e) {
      if (bioCancelled(e)) { setError("Fingerprint cancelled. Try again or use the 6-digit code."); return; }
      console.warn("[biometric] sign-in failed:", (e as { code?: string }).code ?? e.message);
      await biometricFailed();
      setError("Fingerprint not accepted. Try again or use the 6-digit code.");
      return;
    }
    const r = await finishBiometricSignIn(next); // redirects on success
    if (r?.error) setError(r.error);
  }), [next]);

  useEffect(() => {
    const id = readBioId(userId);
    if (!id) return;
    if (!ids.includes(id)) { writeBioId(userId, null); return; } // removed in Settings or by staff
    let live = true;
    void Promise.resolve().then(() => {
      if (!live) return;
      setFactorId(id);
      // Ask straight away where the browser allows it without a tap (not iPhone).
      if (!auto.current && !/iphone|ipad|ipod/i.test(navigator.userAgent)) { auto.current = true; verify(id); }
    });
    return () => { live = false; };
  }, [userId, ids, verify]);

  if (!factorId || useCode) {
    return (
      <div className="space-y-4">
        {children}
        {factorId && (
          <Button type="button" variant="ghost" className="w-full" onClick={() => { setUseCode(false); verify(factorId); }} data-testid="mfa-use-biometric">
            <Fingerprint /> Use fingerprint instead
          </Button>
        )}
      </div>
    );
  }
  return (
    <div className="space-y-4" data-testid="mfa-biometric">
      <Button type="button" size="lg" className="h-14 w-full text-base" onClick={() => verify(factorId)} disabled={pending} data-testid="mfa-biometric-button">
        {pending ? <Loader2 className="animate-spin" /> : <Fingerprint className="size-5" />} Sign in with fingerprint
      </Button>
      {error && <p role="alert" className="rounded-md bg-destructive/5 p-3 text-sm text-destructive">{error}</p>}
      <Button type="button" variant="ghost" className="w-full" onClick={() => setUseCode(true)} data-testid="mfa-use-code">
        <KeyRound /> Use the 6-digit code instead
      </Button>
    </div>
  );
}
