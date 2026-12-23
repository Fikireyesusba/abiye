"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Timer } from "lucide-react";

/**
 * Top bar: how long the current shift has run (since going on duty), plus the open-tickets badge for queue members.
 * There is no "Available for tickets" switch any more (0166): a queue member who is on duty with status Available is
 * given tickets automatically; Break / Meeting / Lunch / Off duty stop new ones.
 */
export function ShiftTimer({ since, myOpen }: { since: string | null; myOpen: number }) {
  const start = since ? Date.parse(since) : NaN;
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    if (Number.isNaN(start)) return;
    const tick = () => setNow(Date.now());
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [start]);
  let label = "";
  if (!Number.isNaN(start) && now !== null) {
    const s = Math.max(0, Math.floor((now - start) / 1000));
    const pad = (n: number) => String(n).padStart(2, "0");
    label = `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
  }
  return (
    <span className="flex items-center gap-1">
      {!Number.isNaN(start) && (
        <span className="hidden h-9 items-center gap-1.5 rounded-full sm:flex border border-input bg-card px-2 text-xs font-medium sm:gap-2 sm:px-3" title="Time on duty in this shift" data-testid="shift-timer">
          <Timer className="hidden size-3.5 text-primary sm:block" aria-hidden />
          <span className="hidden text-muted-foreground sm:inline">Shift</span>
          <span className="min-w-[4.5ch] tabular-nums" data-testid="shift-time">{label || "0:00:00"}</span>
        </span>
      )}
      {myOpen > 0 && (
        <Link href="/service/queues?state=mine" className="rounded-full bg-destructive px-2 py-0.5 text-xs font-semibold text-white" title="Your open tickets" data-testid="my-open-tickets">{myOpen}</Link>
      )}
    </span>
  );
}
