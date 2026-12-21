"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/components/app-lang/app-lang";
import { startWork } from "@/lib/courier/actions";
import { courierDeviceId, currentPosition } from "@/lib/courier/device";

/**
 * "Start work": asks for this phone's location (required), then goes on duty. On Home it is the big round button in
 * the middle (like ride apps); `again` re-sends this phone's location while on duty.
 */
export function StartWork({ again = false }: { again?: boolean }) {
  const t = useT();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [, startTransition] = useTransition();

  async function go() {
    setError(null);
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
    startTransition(() => router.replace("/courier?duty=on"));
  }

  return (
    <div className="flex flex-col items-center gap-3">
      {again ? (
        <Button type="button" variant="outline" size="sm" onClick={go} disabled={busy} data-testid="start-work">
          {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <MapPin className="size-4" aria-hidden />}
          {t("Use this phone's location")}
        </Button>
      ) : (
        <button type="button" onClick={go} disabled={busy} data-testid="start-work"
          className="flex size-28 flex-col items-center justify-center rounded-full bg-primary text-primary-foreground shadow-xl ring-8 ring-primary/15 transition active:scale-95 disabled:opacity-70">
          {busy ? <Loader2 className="size-7 animate-spin" aria-hidden /> : <span className="text-2xl font-bold tracking-wide">GO</span>}
          <span className="text-xs font-medium">{t("Start work")}</span>
        </button>
      )}
      {error && <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive" data-testid="start-work-error">{error}</p>}
    </div>
  );
}
