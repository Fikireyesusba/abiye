"use client";
import { useEffect, useRef, useState } from "react";
import { MapPin } from "lucide-react";
import { reportCourierLocation } from "@/lib/geo/location-actions";
import { courierDeviceId } from "@/lib/courier/device";

export type TrackerText = { on: string; denied: string; off: string; allow: string; title: string };

const EVERY_MS = 60_000; // at most once a minute…
const MIN_MS = 20_000; // …or sooner after moving this far, but never more often than every 20 s
const MOVED_M = 150;

function metres(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const r = Math.PI / 180;
  const x = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(x));
}

/**
 * While the courier is on duty the app sends the phone's position so the nearest courier is rung first.
 * Nothing is sent off duty (the database also removes the last position when they go off duty).
 * Works while the courier app is open; phones stop it when the app is closed. Location is required while on duty:
 * when it is blocked or off, the app is covered until it is back on (or the courier goes off duty). Each phone sends
 * its own id, so after changing phones the new phone is the tracked one.
 */
export function LocationTracker({ text, offDuty }: { text: TrackerText; offDuty?: React.ReactNode }) {
  const [state, setState] = useState<"waiting" | "on" | "denied" | "off">("waiting");
  const [retry, setRetry] = useState(0);
  const last = useRef<{ lat: number; lng: number; at: number } | null>(null);

  useEffect(() => {
    if (!("geolocation" in navigator)) return; // very old browsers: nothing to show or send
    const send = (lat: number, lng: number, accuracy: number) => {
      const now = Date.now();
      const prev = last.current;
      if (prev && (now - prev.at < MIN_MS || (now - prev.at < EVERY_MS && metres(prev, { lat, lng }) < MOVED_M))) return;
      last.current = { lat, lng, at: now };
      void reportCourierLocation({ lat, lng, accuracy, device: courierDeviceId() }).catch(() => { last.current = prev; });
    };
    const id = navigator.geolocation.watchPosition(
      (pos) => { setState("on"); send(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy); },
      (e) => setState(e.code === e.PERMISSION_DENIED ? "denied" : "off"),
      { enableHighAccuracy: true, maximumAge: 30_000, timeout: 60_000 },
    );
    // watchPosition only fires on movement: refresh a standing courier's position once a minute.
    const tick = setInterval(() => {
      navigator.geolocation.getCurrentPosition((pos) => send(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy), () => {}, { maximumAge: 30_000, timeout: 30_000 });
    }, EVERY_MS);
    return () => { navigator.geolocation.clearWatch(id); clearInterval(tick); };
  }, [retry]);

  if (state === "waiting") return null;
  if (state === "on") {
    return (
      <p className="flex items-center gap-1.5 border-b bg-success/10 px-4 py-1.5 text-xs" data-testid="courier-location-on">
        <MapPin className="size-3.5 text-success" aria-hidden /> {text.on}
      </p>
    );
  }
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/95 p-6" role="alertdialog" aria-modal="true"
      aria-labelledby="loc-title" data-testid="courier-location-off">
      <div className="w-full max-w-sm space-y-4 rounded-2xl border bg-card p-5 text-center shadow-lg">
        <MapPin className="mx-auto size-10 text-warning" aria-hidden />
        <h2 id="loc-title" className="text-lg font-semibold">{text.title}</h2>
        <p className="text-sm">{state === "denied" ? text.denied : text.off}</p>
        <button type="button" onClick={() => setRetry((n) => n + 1)}
          className="w-full rounded-md bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground" data-testid="courier-location-retry">{text.allow}</button>
        {offDuty}
      </div>
    </div>
  );
}
