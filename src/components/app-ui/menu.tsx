import type { ComponentType, ReactNode } from "react";
import Link from "next/link";
import { ChevronRight, ExternalLink } from "lucide-react";

/** Phone-style settings list of the courier and Business apps: rounded group, one tappable row per entry. */
export function MenuGroup({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="space-y-1.5">
      {title && <h2 className="px-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">{title}</h2>}
      <ul className="app-list divide-y overflow-hidden rounded-2xl border bg-card/95 backdrop-blur-sm">{children}</ul>
    </section>
  );
}

/** One row: icon, label, optional value / badge, chevron. `external` opens in the phone's browser (outside the app). */
export function MenuRow({ href, icon: Icon, label, value, badge, external, testId }: {
  href: string; icon: ComponentType<{ className?: string }>; label: string; value?: ReactNode; badge?: number; external?: boolean; testId?: string;
}) {
  const inner = (
    <>
      <span className="app-icon flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><Icon className="size-[18px]" /></span>
      <span className="min-w-0 flex-1 truncate font-medium">{label}</span>
      {value != null && <span className="truncate text-muted-foreground">{value}</span>}
      {!!badge && <span className="rounded-full bg-destructive px-2 py-0.5 text-xs font-semibold text-white" data-testid="tickets-unread">{badge}</span>}
      {external ? <ExternalLink className="size-4 text-muted-foreground" aria-hidden /> : <ChevronRight className="size-4 text-muted-foreground" aria-hidden />}
    </>
  );
  const cls = "flex min-h-14 items-center gap-3 px-4 py-2 text-sm active:bg-muted/60 hover:bg-muted/40";
  return (
    <li>
      {external
        ? <a href={href} target="_blank" rel="noopener" className={cls} data-testid={testId}>{inner}</a>
        : <Link href={href} className={cls} data-testid={testId}>{inner}</Link>}
    </li>
  );
}
