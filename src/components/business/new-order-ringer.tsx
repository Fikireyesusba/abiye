"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { BellRing } from "lucide-react";
import { useT } from "@/components/app-lang/app-lang";
import { audioContext, playBuiltIn } from "@/lib/app-sound/play";

const ACK = "business:ack-new-order";
const readAck = () => { try { return Number(localStorage.getItem(ACK) ?? 0); } catch { return 0; } };
const writeAck = (n: number) => { try { localStorage.setItem(ACK, String(n)); } catch {} };

/**
 * Business app: rings when a new order arrives for the shop (checks every 20 s while the app is open) — the sound from
 * Admin → App sounds or a built-in chime, with vibration — until someone taps the banner or the order is accepted.
 */
export function NewOrderRinger({ latest, count, soundUrl }: { latest: number | null; count: number; soundUrl: string | null }) {
  const router = useRouter();
  const t = useT();
  const [acked, setAcked] = useState<number | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const tick = window.setInterval(() => router.refresh(), 20_000);
    // Phones allow sound only after the screen was touched once: unlock it on the first touch.
    const unlock = () => audioContext();
    window.addEventListener("pointerdown", unlock, { once: true });
    queueMicrotask(() => setAcked(readAck()));
    return () => { window.clearInterval(tick); window.removeEventListener("pointerdown", unlock); };
  }, [router]);

  const ringing = acked !== null && count > 0 && !!latest && latest > acked;

  useEffect(() => {
    if (!ringing) return;
    document.documentElement.dataset.lastSound = `chime${soundUrl ? ":file" : ""}`;
    navigator.vibrate?.([500, 250, 500, 250, 500]);
    let timer: number | null = null;
    if (soundUrl) {
      const a = new Audio(soundUrl);
      a.loop = true;
      audio.current = a;
      void a.play().catch(() => { timer = window.setInterval(() => playBuiltIn("chime"), 3000); playBuiltIn("chime"); });
    } else {
      playBuiltIn("chime");
      timer = window.setInterval(() => playBuiltIn("chime"), 3000);
    }
    return () => {
      audio.current?.pause();
      audio.current = null;
      if (timer) window.clearInterval(timer);
      navigator.vibrate?.(0);
    };
  }, [ringing, soundUrl]);

  if (!ringing) return null;
  return (
    <button type="button" data-testid="new-order-ringing"
      onClick={() => { if (latest) { writeAck(latest); setAcked(latest); } router.push("/business#to-prepare"); }}
      className="fixed inset-x-4 top-16 z-50 flex animate-pulse items-center gap-3 rounded-2xl bg-primary p-4 text-left text-primary-foreground shadow-xl">
      <BellRing className="size-8 shrink-0" aria-hidden />
      <span><span className="block text-lg font-semibold">{t("New order!")}</span><span className="block text-sm opacity-90">{t("Tap to open it.")}</span></span>
    </button>
  );
}
