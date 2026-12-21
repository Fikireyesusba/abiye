"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { useT } from "@/components/app-lang/app-lang";
import { startWork } from "@/lib/courier/actions";
import { courierDeviceId, currentPosition } from "@/lib/courier/device";
import { useAppSounds } from "@/components/app-sound/sounds";
import { prepareSound } from "@/lib/app-sound/play";

/**
 * "Start work": asks for this phone's location (required), then goes on duty (going-online sound). On Home it is the big round button in
 * the middle (like ride apps). A new phone takes over by itself once it sends its location (no "changed phone" step).
 */
export function StartWork() {
  const t = useT();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [, startTransition] = useTransition();
  const { online } = useAppSounds();

  async function go() {
    setError(null);
    const sound = prepareSound(online, "online"); // unlocked by this tap, played once online
    setBusy(true);
    const pos = await currentPosition();
    if (!pos.ok) {
      setBusy(false);
      setError(pos.denied
        ? t("Location is blocked. Allow it in your phone's settings.")
        : t("Turn on location (GPS)."));
      return;
    }
    const res = await startWork({ lat: pos.lat, lng: pos.lng, accuracy: pos.accuracy, device: courierDeviceId() });
    setBusy(false);
    if (!res.ok) { setError(t(res.error)); return; }
    sound.play();
    // Show where the courier is on the Home map straight away.
    window.dispatchEvent(new CustomEvent("courier:position", { detail: { lat: pos.lat, lng: pos.lng, accuracy: pos.accuracy } }));
    startTransition(() => router.refresh());
  }

  return (
    <div className="flex flex-col items-center gap-3">
      <button type="button" onClick={go} disabled={busy} data-testid="start-work"
          className="flex size-28 flex-col items-center justify-center rounded-full bg-gradient-to-br from-primary to-sidebar text-primary-foreground shadow-[0_12px_30px_-8px_var(--primary)] ring-8 ring-primary/20 transition active:scale-95 disabled:opacity-70 motion-safe:animate-[pulse-ring_2.4s_ease-out_infinite]">
          {busy ? <Loader2 className="size-7 animate-spin" aria-hidden /> : <span className="text-2xl font-bold tracking-wide">GO</span>}
          <span className="text-xs font-medium">{t("Start work")}</span>
      </button>
      {error && <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive" data-testid="start-work-error">{error}</p>}
    </div>
  );
}
