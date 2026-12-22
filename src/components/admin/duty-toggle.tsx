"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { ChevronDown, CalendarCheck, Clock, Coffee, LogOut, Power, UtensilsCrossed, Users, CheckCircle2, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { setMyDuty, setMyWorkStatus } from "@/lib/admin/duty-actions";
import { hm, STATUS_LABEL, type LogStatus, type WorkStatus } from "@/lib/admin/work-hours";
import { cn } from "@/lib/utils";

type State = WorkStatus | "off";
const LOOK: Record<State, { icon: LucideIcon; tone: string; dot: string }> = {
  available: { icon: CheckCircle2, tone: "border-success/40 bg-success/10 text-success", dot: "bg-success" },
  break: { icon: Coffee, tone: "border-warning/50 bg-warning/15 text-warning-foreground", dot: "bg-warning" },
  meeting: { icon: Users, tone: "border-electronics/40 bg-electronics/10 text-electronics", dot: "bg-electronics" },
  lunch: { icon: UtensilsCrossed, tone: "border-cosmetics/40 bg-cosmetics/10 text-cosmetics", dot: "bg-cosmetics" },
  off: { icon: Power, tone: "border-input bg-card text-muted-foreground hover:bg-secondary", dot: "bg-muted-foreground/50" },
};

function useNow(ms = 30000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(id); }, [ms]);
  return now;
}

/**
 * Header: duty status for every employee — On duty (Available), Break, Meeting, Lunch, Off duty, Log out — with how
 * long the current status has lasted and today's totals. Only Available staff are given new orders / tickets.
 */
export function DutyToggle({ status, since, today, openFrom, autoAssigned, signOut, hoursHref }: {
  status: State; since: string | null; today: Record<LogStatus, number>; openFrom: string | null;
  autoAssigned: boolean; signOut: () => Promise<void>; hoursHref: string;
}) {
  const [open, setOpen] = useState(false);
  const [optimistic, setOptimistic] = useState<State | null>(null);
  const [pending, start] = useTransition();
  const box = useRef<HTMLDivElement>(null);
  const now = useNow();
  const [seen, setSeen] = useState(status);
  if (seen !== status) { setSeen(status); setOptimistic(null); } // the server confirmed a change
  const state = optimistic ?? status;
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);
  const choose = (next: State) => start(async () => {
    setOpen(false);
    if (next === state) return;
    setOptimistic(next);
    const r = next === "off" ? await setMyDuty(false) : await setMyWorkStatus(next);
    if (r.ok) toast.success(r.message ?? "Saved"); else { setOptimistic(null); toast.error(r.error); }
  });
  // Today's minutes in the current (open) status, counted live.
  const extra = state !== "off" && openFrom && !optimistic ? Math.max(0, (now - Date.parse(openFrom)) / 60000) : 0;
  const elapsed = since && state !== "off" && !optimistic ? (now - Date.parse(since)) / 60000 : 0;
  const key: LogStatus | null = state === "off" ? null : state === "available" ? "on_duty" : state;
  const totals = { ...today, ...(key ? { [key]: today[key] + extra } : {}) } as Record<LogStatus, number>;
  const worked = totals.on_duty;
  const look = LOOK[state];
  const options: State[] = ["available", "break", "meeting", "lunch"];
  return (
    <div ref={box} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} disabled={pending} aria-haspopup="menu" aria-expanded={open} data-testid="duty-toggle" data-status={state}
        title={state === "available" ? (autoAssigned ? "On duty: new orders can be given to you" : "On duty") : state === "off" ? "Off duty: nothing new is given to you" : "Paused: nothing new is given to you"}
        className={cn("flex h-9 items-center gap-2 rounded-full border px-3 text-xs font-medium whitespace-nowrap transition-colors", look.tone)}>
        <span className={cn("size-2 rounded-full", look.dot, state === "available" && "animate-pulse")} aria-hidden />
        <span>{STATUS_LABEL[state]}</span>
        {elapsed >= 1 && <span className="hidden tabular-nums opacity-75 sm:inline" data-testid="duty-elapsed" suppressHydrationWarning>· {hm(elapsed)}</span>}
        <ChevronDown className={cn("size-3.5 opacity-70 transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 z-50 mt-2 w-72 overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-xl animate-in fade-in slide-in-from-top-1" data-testid="duty-menu">
          <div className="border-b bg-muted/40 px-4 py-3">
            <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground"><Clock className="size-3.5" aria-hidden /> Today</p>
            <p className="mt-0.5 text-lg font-semibold tabular-nums" data-testid="duty-today-worked">{hm(worked)} <span className="text-xs font-normal text-muted-foreground">working</span></p>
            <p className="text-xs text-muted-foreground tabular-nums">Break {hm(totals.break)} · Meeting {hm(totals.meeting)} · Lunch {hm(totals.lunch)}</p>
          </div>
          <div className="p-1.5">
            {options.map((s) => {
              const L = LOOK[s];
              return (
                <button key={s} type="button" role="menuitemradio" aria-checked={state === s} onClick={() => choose(s)} data-testid={`work-status-${s}`}
                  className={cn("flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm hover:bg-muted", state === s && "bg-muted font-semibold")}>
                  <span className={cn("flex size-7 items-center justify-center rounded-md border", L.tone)}><L.icon className="size-4" aria-hidden /></span>
                  <span className="flex-1">{s === "available" ? "Available (on duty)" : STATUS_LABEL[s]}</span>
                  {state === s && <span className={cn("size-2 rounded-full", L.dot)} aria-hidden />}
                </button>
              );
            })}
            <button type="button" role="menuitemradio" aria-checked={state === "off"} onClick={() => choose("off")} data-testid="work-status-off"
              className={cn("flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm hover:bg-muted", state === "off" && "bg-muted font-semibold")}>
              <span className={cn("flex size-7 items-center justify-center rounded-md border", LOOK.off.tone)}><Power className="size-4" aria-hidden /></span>
              <span className="flex-1">Off duty</span>
            </button>
          </div>
          <div className="border-t p-1.5">
            <Link href={hoursHref} onClick={() => setOpen(false)} className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm hover:bg-muted" data-testid="duty-my-hours">
              <Clock className="size-4 text-muted-foreground" aria-hidden /> My working hours
            </Link>
            <Link href="/admin/account/timesheet" onClick={() => setOpen(false)} className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm hover:bg-muted" data-testid="duty-my-timesheet">
              <CalendarCheck className="size-4 text-muted-foreground" aria-hidden /> My timesheet
            </Link>
            <form action={signOut}>
              <button type="submit" className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm text-destructive hover:bg-destructive/10" data-testid="work-status-logout">
                <LogOut className="size-4" aria-hidden /> Log out
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
