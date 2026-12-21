import type { ComponentType, ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Courier / Business apps: the page title row (title, optional count and one action on the right). */
export function AppPageTitle({ title, count, action }: { title: string; count?: number; action?: ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <h1 className="min-w-0 flex-1 truncate text-xl font-semibold">{title}{count !== undefined && <span className="ml-1.5 text-base font-normal text-muted-foreground">({count})</span>}</h1>
      {action}
    </div>
  );
}

/** Profile header card: big photo / initials, name, User ID chip and a short line under it. */
export function ProfileCard({ name, memberId, photoUrl, line, badge, testId }: {
  name: string; memberId: string | null; photoUrl: string | null; line?: ReactNode; badge?: ReactNode; testId?: string;
}) {
  const initials = name.split(/\s+/).map((w) => w[0]).filter(Boolean).slice(0, 2).join("").toUpperCase() || "?";
  return (
    <section className="relative isolate flex items-center gap-4 overflow-hidden rounded-2xl border border-white/10 bg-sidebar p-5 text-sidebar-foreground" data-testid={testId}>
      <span className="absolute inset-0 -z-10 bg-lines" aria-hidden />
      <span className="absolute -top-16 -right-10 -z-10 size-44 rounded-full bg-accent/30 blur-3xl" aria-hidden />
      <span className="absolute -bottom-20 -left-10 -z-10 size-40 rounded-full bg-primary/50 blur-3xl" aria-hidden />
      <span className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-white/70 bg-white/90 text-xl font-semibold text-primary shadow-lg">
        {/* eslint-disable-next-line @next/next/no-img-element -- the approved selfie (signed URL) */}
        {photoUrl ? <img src={photoUrl} alt="" className="size-full object-cover" /> : initials}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-lg font-semibold">{name}</p>
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          {memberId && <span className="rounded-md bg-white/15 px-2 py-0.5 font-mono text-xs ring-1 ring-white/20" data-testid="profile-user-id">ID {memberId}</span>}
          {badge}
        </div>
        {line && <p className="mt-1 truncate text-sm opacity-80">{line}</p>}
      </div>
    </section>
  );
}

/** A titled group of label → value rows (phone settings style). */
export function DetailGroup({ title, children, testId }: { title?: string; children: ReactNode; testId?: string }) {
  return (
    <section className="space-y-1.5" data-testid={testId}>
      {title && <h2 className="px-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">{title}</h2>}
      <dl className="app-list divide-y overflow-hidden rounded-2xl border bg-card/95 text-sm backdrop-blur-sm">{children}</dl>
    </section>
  );
}

/** One row: icon, label, value; `action` (a link or a small form) sits on the right. Empty values show “—”. */
export function DetailRow({ icon: Icon, label, value, action, mono }: {
  icon?: ComponentType<{ className?: string }>; label: string; value: ReactNode; action?: ReactNode; mono?: boolean;
}) {
  return (
    <div className="flex min-h-14 items-center gap-3 px-4 py-2.5">
      {Icon && <span className="app-icon flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><Icon className="size-[18px]" /></span>}
      <div className="min-w-0 flex-1">
        <dt className="text-xs text-muted-foreground">{label}</dt>
        <dd className={cn("truncate font-medium", mono && "font-mono")}>{value === null || value === undefined || value === "" ? "—" : value}</dd>
      </div>
      {action}
    </div>
  );
}

/** Small summary tiles (money, counts). */
export function StatGrid({ items, testId }: { items: { label: string; value: string; hint?: string; strong?: boolean }[]; testId?: string }) {
  return (
    <div className="app-stats grid grid-cols-2 gap-3" data-testid={testId}>
      {items.map((c) => (
        <div key={c.label} className={cn("relative isolate overflow-hidden rounded-2xl border bg-card p-4",
          c.strong && "app-stat-strong border-white/10 bg-sidebar text-sidebar-foreground")}>
          {c.strong && <span className="absolute -top-10 -right-8 -z-10 size-28 rounded-full bg-accent/30 blur-2xl" aria-hidden />}
          <p className={cn("text-xs", c.strong ? "opacity-80" : "text-muted-foreground")}>{c.label}</p>
          <p className={cn("mt-1 text-xl font-semibold tabular-nums", c.strong && "text-accent")}>{c.value}</p>
          {c.hint && <p className={cn("text-xs", c.strong ? "opacity-75" : "text-muted-foreground")}>{c.hint}</p>}
        </div>
      ))}
    </div>
  );
}
