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
    <section className="flex items-center gap-4 rounded-2xl border bg-card p-4" data-testid={testId}>
      <span className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary/10 text-xl font-semibold text-primary">
        {/* eslint-disable-next-line @next/next/no-img-element -- the approved selfie (signed URL) */}
        {photoUrl ? <img src={photoUrl} alt="" className="size-full object-cover" /> : initials}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-lg font-semibold">{name}</p>
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          {memberId && <span className="rounded-md bg-muted px-2 py-0.5 font-mono text-xs" data-testid="profile-user-id">ID {memberId}</span>}
          {badge}
        </div>
        {line && <p className="mt-1 truncate text-sm text-muted-foreground">{line}</p>}
      </div>
    </section>
  );
}

/** A titled group of label → value rows (phone settings style). */
export function DetailGroup({ title, children, testId }: { title?: string; children: ReactNode; testId?: string }) {
  return (
    <section className="space-y-1.5" data-testid={testId}>
      {title && <h2 className="px-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">{title}</h2>}
      <dl className="divide-y overflow-hidden rounded-2xl border bg-card text-sm">{children}</dl>
    </section>
  );
}

/** One row: icon, label, value; `action` (a link or a small form) sits on the right. Empty values show “—”. */
export function DetailRow({ icon: Icon, label, value, action, mono }: {
  icon?: ComponentType<{ className?: string }>; label: string; value: ReactNode; action?: ReactNode; mono?: boolean;
}) {
  return (
    <div className="flex min-h-14 items-center gap-3 px-4 py-2.5">
      {Icon && <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><Icon className="size-4" /></span>}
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
    <div className="grid grid-cols-2 gap-3" data-testid={testId}>
      {items.map((c) => (
        <div key={c.label} className={cn("rounded-2xl border bg-card p-4", c.strong && "border-primary/40 bg-primary/5")}>
          <p className="text-xs text-muted-foreground">{c.label}</p>
          <p className={cn("mt-1 text-xl font-semibold tabular-nums", c.strong && "text-primary")}>{c.value}</p>
          {c.hint && <p className="text-xs text-muted-foreground">{c.hint}</p>}
        </div>
      ))}
    </div>
  );
}
