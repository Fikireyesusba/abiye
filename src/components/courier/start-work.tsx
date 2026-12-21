"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/components/app-lang/app-lang";
import { startWork } from "@/lib/courier/actions";
import { courierDeviceId, currentPosition } from "@/lib/courier/device";

/** "Start work": asks for this phone's location (required), then goes on duty. No cities to tick. */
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
        ? t("Location is blocked for this app. Open your phone's settings, allow location for this site (or browser), then press the button again.")
        : t("Your phone's location is not available. Turn on location (GPS) and press the button again."));
      return;
    }
    const res = await startWork({ lat: pos.lat, lng: pos.lng, accuracy: pos.accuracy, device: courierDeviceId() });
    setBusy(false);
    if (!res.ok) { setError(t(res.error)); return; }
    startTransition(() => router.push("/courier?duty=on"));
  }

  return (
    <div className="space-y-3">
      <Button type="button" size="lg" className="w-full" onClick={go} disabled={busy} data-testid="start-work">
        {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <MapPin className="size-4" aria-hidden />}
        {t(again ? "Use this phone's location" : "Allow location and start work")}
      </Button>
      {error && <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive" data-testid="start-work-error">{error}</p>}
    </div>
  );
}
