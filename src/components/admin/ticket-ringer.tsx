"use client";
import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { BellRing, X } from "lucide-react";
import { myLatestAssignedTicket, type AssignedTicket } from "@/lib/admin/queue-actions";

const POLL_MS = 15_000;
const RING_MS = 4_000;      // ring every 4 s …
const RING_FOR_MS = 120_000; // … for up to 2 minutes; the banner stays until it is opened or closed
const key = (user: string) => `admin:ticket-ack:${user}`;
const readAck = (user: string) => { try { const v = localStorage.getItem(key(user)); return v === null ? null : Number(v) || 0; } catch { return null; } };
const writeAck = (user: string, ms: number) => { try { localStorage.setItem(key(user), String(ms)); } catch {} };
const ms = (at: string) => Date.parse(at) || 0;

/** Two short tones (built-in, no file to load). */
function chime(ctx: AudioContext) {
  [0, 0.22].forEach((at, i) => {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = "sine";
    o.frequency.value = i === 0 ? 880 : 1175;
    g.gain.setValueAtTime(0.0001, ctx.currentTime + at);
    g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + at + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + 0.2);
    o.connect(g).connect(ctx.destination);
    o.start(ctx.currentTime + at);
    o.stop(ctx.currentTime + at + 0.22);
  });
}

/**
 * Rings and shows a banner when a ticket is assigned to me (automatically or by a colleague), or when the person
 * who opened a ticket I hold writes in its chat. Checks every 15 s,
 * also while the tab is in the background (the tab title blinks). Stops when the ticket is opened or the banner closed.
 */
export function TicketRinger({ userId, initial, serverNow }: { userId: string; initial: AssignedTicket; /** Server clock when the page was made. */ serverNow: number }) {
  const router = useRouter();
  const pathname = usePathname();
  const [ticket, setTicket] = useState<AssignedTicket>(null);
  const ctx = useRef<AudioContext | null>(null);

  // Browsers only allow sound after the page was clicked once: prepare the audio on the first click / key.
  useEffect(() => {
    const unlock = () => {
      if (!ctx.current) {
        const C = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (C) ctx.current = new C();
      }
      void ctx.current?.resume().catch(() => {});
    };
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    return () => { window.removeEventListener("pointerdown", unlock); window.removeEventListener("keydown", unlock); };
  }, []);

  // New assignment = newer than the last one this person has seen (first visit: nothing old rings).
  useEffect(() => {
    // First visit on this browser: everything assigned before now counts as seen.
    if (readAck(userId) === null) writeAck(userId, Math.max(serverNow, initial ? ms(initial.at) : 0));
    const check = (t: AssignedTicket) => {
      if (t && ms(t.at) > (readAck(userId) ?? 0)) setTicket(t);
    };
    check(initial);
    const timer = window.setInterval(() => { myLatestAssignedTicket().then(check).catch(() => {}); }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [userId, initial, serverNow]);

  // Opening the ticket counts as seen.
  useEffect(() => {
    if (ticket && pathname === `/service/customer/${ticket.id}`) { writeAck(userId, ms(ticket.at)); queueMicrotask(() => setTicket(null)); }
  }, [pathname, ticket, userId]);

  // Ring (and blink the tab title) while the banner is up.
  useEffect(() => {
    if (!ticket) return;
    const title = document.title;
    let on = false;
    const ring = () => {
      if (ctx.current && ctx.current.state === "running") chime(ctx.current);
      document.documentElement.dataset.ticketRing = String(Number(document.documentElement.dataset.ticketRing ?? 0) + 1);
    };
    ring();
    const started = Date.now();
    const bell = window.setInterval(() => { if (Date.now() - started < RING_FOR_MS) ring(); }, RING_MS);
    const blink = window.setInterval(() => { on = !on; document.title = on ? `🔔 ${ticket.kind === "message" ? "New message" : "New ticket"} ${ticket.number}` : title; }, 1000);
    return () => { window.clearInterval(bell); window.clearInterval(blink); document.title = title; };
  }, [ticket]);

  if (!ticket) return null;
  const seen = () => { writeAck(userId, ms(ticket.at)); setTicket(null); };
  return (
    <div role="alert" data-testid="ticket-ringing"
      className="fixed top-20 right-4 z-50 flex w-[min(24rem,calc(100vw-2rem))] items-start gap-3 rounded-xl border border-info/40 bg-card p-4 shadow-xl">
      <BellRing className="mt-0.5 size-6 shrink-0 animate-pulse text-info" aria-hidden />
      <button type="button" className="min-w-0 flex-1 text-left" onClick={() => { seen(); router.push(`/service/customer/${ticket.id}`); }}>
        <span className="block font-semibold">{ticket.kind === "message" ? "New message on your ticket" : "New ticket assigned to you"}</span>
        <span className="block truncate text-sm">{ticket.number} · L{ticket.level} · {ticket.subject}</span>
        <span className="block text-xs text-muted-foreground">Click to open it.</span>
      </button>
      <button type="button" onClick={seen} aria-label="Close" className="rounded p-1 text-muted-foreground hover:bg-secondary"><X className="size-4" /></button>
    </div>
  );
}
