"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

/** Seconds left on a delivery ring (mm:ss); refreshes the page when the ring ends so the next offer shows. */
export function OfferCountdown({ seconds }: { seconds: number }) {
  const router = useRouter();
  const [end] = useState(() => Date.now() + Math.max(0, seconds) * 1000);
  const [left, setLeft] = useState(Math.max(0, Math.round(seconds)));
  useEffect(() => {
    const t = window.setInterval(() => {
      const s = Math.max(0, Math.round((end - Date.now()) / 1000));
      setLeft(s);
      if (s === 0) { window.clearInterval(t); window.setTimeout(() => router.refresh(), 1500); }
    }, 1000);
    return () => window.clearInterval(t);
  }, [end, router]);
  return <span className="font-mono tabular-nums" data-testid="offer-countdown">{Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</span>;
}
