"use client";
import { useEffect, useRef, useState } from "react";
import { MapPin } from "lucide-react";
import { reportCourierLocation } from "@/lib/geo/location-actions";

export type TrackerText = { on: string; denied: string; off: string; allow: string };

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
 * Works while the courier app is open; phones stop it when the app is closed.
 */
export function LocationTracker({ text }: { text: TrackerText }) {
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
      void reportCourierLocation({ lat, lng, accuracy }).catch(() => { last.current = prev; });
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
    <div className="flex items-center gap-2 border-b bg-warning/15 px-4 py-2 text-sm" role="alert" data-testid="courier-location-off">
      <MapPin className="size-4 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">{state === "denied" ? text.denied : text.off}</span>
      <button type="button" onClick={() => setRetry((n) => n + 1)} className="shrink-0 font-medium text-primary underline">{text.allow}</button>
    </div>
  );
}
