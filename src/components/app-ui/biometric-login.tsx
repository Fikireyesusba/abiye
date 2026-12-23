"use client";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Fingerprint, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useT } from "@/components/app-lang/app-lang";
import { Button } from "@/components/ui/button";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";
import { biometricAdded, clearUnfinishedBiometric, removeBiometric } from "@/lib/auth/biometric-actions";
import { BIOMETRIC_CREATE, bioCancelled, bioKey, biometricSupported, readBioId, writeBioId } from "@/lib/auth/biometric-device";

type State = "loading" | "unsupported" | "off" | "on";

/**
 * Settings → Biometric login (Courier and Business apps). On: this phone's fingerprint / face (or phone PIN) is saved
 * as a second sign-in step, so after the password the phone asks for the fingerprint instead of the 6-digit code.
 * The phone remembers which saved key is its own (localStorage); `ids` are all the person's saved keys.
 */
export function BiometricLogin({ userId, ids }: { userId: string; ids: string[] }) {
  const t = useT();
  const router = useRouter();
  const [state, setState] = useState<State>("loading");
  const [mine, setMine] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    let live = true;
    (async () => {
      const ok = await biometricSupported();
      const id = readBioId(userId);
      const valid = id && ids.includes(id) ? id : null;
      if (id && !valid) writeBioId(userId, null); // removed elsewhere (or by staff)
      if (!live) return;
      setMine(valid);
      setState(valid ? "on" : ok ? "off" : "unsupported");
    })();
    return () => { live = false; };
  }, [userId, ids]);

  const others = ids.filter((id) => id !== mine).length;

  const turnOn = () => start(async () => {
    try {
      const { moved } = await clearUnfinishedBiometric(); // signed in with a code: the fingerprint moves to this phone
      const supabase = createSupabaseBrowserClient();
      const name = `${/android/i.test(navigator.userAgent) ? "Android" : /iphone|ipad/i.test(navigator.userAgent) ? "iPhone" : "Phone"} ${new Date().toISOString().slice(0, 19).replace("T", " ")}`;
      const { data, error } = await supabase.auth.mfa.webauthn.register({ friendlyName: name }, BIOMETRIC_CREATE as unknown as Parameters<typeof supabase.auth.mfa.webauthn.register>[1]);
      const id = data?.user?.factors?.find((f) => f.factor_type === "webauthn" && f.friendly_name === name && f.status === "verified")?.id
        ?? (await supabase.auth.mfa.listFactors()).data?.all.find((f) => f.factor_type === "webauthn" && f.friendly_name === name && f.status === "verified")?.id
        ?? null;
      if (error || !id) {
        const cancelled = bioCancelled(error);
        if (!cancelled) console.warn("[biometric] register failed:", (error as { code?: string } | null)?.code ?? error?.message);
        // The reason code (e.g. not switched on in Supabase) helps the office; it is not personal data.
        const reason = (error as { code?: string } | null)?.code ?? (error as { status?: number } | null)?.status;
        toast.error(cancelled ? t("Biometric login was not turned on.") : `${t("Could not turn on biometric login. Try again.")}${reason ? ` (${reason})` : ""}`);
        return;
      }
      writeBioId(userId, id);
      setMine(id);
      setState("on");
      await biometricAdded();
      toast.success(moved > 0 ? `${t("Biometric login on for this phone.")} ${t("It is off on your other phone.")}` : t("Biometric login on for this phone."));
      router.refresh();
    } catch (e) {
      console.warn("[biometric] register failed:", (e as Error).message);
      toast.error(t("Could not turn on biometric login. Try again."));
    }
  });

  const turnOff = () => start(async () => {
    const r = await removeBiometric("this", mine);
    if (!r.ok) { toast.error(t("Could not turn off biometric login. Try again.")); return; }
    writeBioId(userId, null);
    setMine(null);
    setState("off");
    toast.success(t("Biometric login off for this phone."));
    router.refresh();
  });

  const removeOthers = () => start(async () => {
    const r = await removeBiometric("others", mine);
    if (!r.ok) { toast.error(t("Could not remove. Try again.")); return; }
    toast.success(t("Removed from other phones."));
    router.refresh();
  });

  if (state === "loading") return null;
  return (
    <section className="space-y-1.5" data-testid="biometric-login" data-state={state} data-key={bioKey(userId)}>
      <div className="app-list overflow-hidden rounded-2xl border bg-card/95 backdrop-blur-sm">
        <div className="flex min-h-14 items-center gap-3 px-4 py-2 text-sm">
          <span className="app-icon flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><Fingerprint className="size-[18px]" /></span>
          <span className="min-w-0 flex-1">
            <span className="block font-medium">{t("Biometric login")}</span>
            <span className="block text-xs text-muted-foreground">
              {state === "on" ? t("On for this phone") : state === "unsupported" ? t("Not available on this phone.") : t("Off")}
            </span>
          </span>
          {state !== "unsupported" && (
            <button type="button" role="switch" aria-checked={state === "on"} aria-label={t("Biometric login")} disabled={pending}
              onClick={state === "on" ? turnOff : turnOn} data-testid="biometric-switch"
              className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors disabled:opacity-60 ${state === "on" ? "bg-primary" : "bg-muted-foreground/30"}`}>
              <span className={`inline-flex size-6 items-center justify-center rounded-full bg-white shadow transition-transform ${state === "on" ? "translate-x-[22px]" : "translate-x-0.5"}`}>
                {pending && <Loader2 className="size-3.5 animate-spin text-muted-foreground" aria-hidden />}
              </span>
            </button>
          )}
        </div>
        {others > 0 && (
          <div className="flex items-center gap-3 border-t px-4 py-2.5 text-xs text-muted-foreground">
            <span className="flex-1">{t("Also on {n} other phone(s)", { n: others })}</span>
            <Button type="button" variant="ghost" size="sm" onClick={removeOthers} disabled={pending} data-testid="biometric-remove-others">{t("Remove")}</Button>
          </div>
        )}
      </div>
    </section>
  );
}
