"use client";
import Link from "next/link";
import { AlertTriangle, ChevronRight } from "lucide-react";
import { BADGE_LABEL } from "./admin-nav";
import { useAdminBadges } from "./admin-badges";

/** Dashboard: one card listing every section that needs an action now (same counts as the menu), beside Recent orders. */
export function NeedsAction() {
  const badges = useAdminBadges();
  const items = Object.entries(badges).filter(([, n]) => (n ?? 0) > 0);
  if (items.length === 0) return null;
  return (
    <section className="overflow-hidden rounded-2xl border border-amber-300 bg-card shadow-xs dark:border-amber-400/40" data-testid="needs-action">
      <h2 className="flex items-center gap-2 border-b border-amber-200 bg-gradient-to-r from-amber-100 to-amber-50/40 px-4 py-3 font-semibold text-black dark:border-amber-400/30 dark:from-amber-400/20 dark:to-transparent dark:text-foreground">
        <span className="flex size-7 items-center justify-center rounded-lg bg-amber-400 text-black shadow-sm"><AlertTriangle className="size-4" aria-hidden /></span>
        Needs your action
        <span className="ml-auto rounded-full bg-amber-400 px-2 text-xs font-semibold leading-5 text-black tabular-nums">{items.length}</span>
      </h2>
      <ul className="max-h-[22rem] divide-y overflow-y-auto">
        {items.map(([href, n]) => (
          <li key={href}>
            <Link href={href} className="flex items-center gap-3 px-4 py-2.5 text-sm hover:bg-amber-50 dark:hover:bg-amber-400/10">
              <span className="inline-flex min-w-7 justify-center rounded-full bg-amber-400 px-1.5 text-xs font-semibold leading-5 text-black tabular-nums">{n}</span>
              <span className="flex-1">{BADGE_LABEL[href] ?? href}</span>
              <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
