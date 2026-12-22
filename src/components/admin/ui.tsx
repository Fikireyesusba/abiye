import Link from "next/link";
import { cn } from "@/lib/utils";
import { Searchable } from "./searchable";

/** Small presentational building blocks shared by admin pages. */
/** Page title: a dark banner with soft light, like the website's home banner. Actions sit on the right. */
export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: React.ReactNode }) {
  return (
    <div className="admin-hero mb-6 flex flex-wrap items-center justify-between gap-4 overflow-hidden rounded-2xl bg-sidebar px-5 py-5 text-sidebar-foreground shadow-lg sm:px-7 sm:py-6" data-testid="page-header">
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 bg-lines opacity-60" />
      <div className="min-w-0 space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-white">{title}</h1>
        {description && <p className="max-w-4xl text-sm text-sidebar-foreground/75">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** `scroll`: long content scrolls inside the panel (fixed height) instead of stretching the page. */
export function Panel({ title, children, className, actions, scroll, row }: { title?: string; children: React.ReactNode; className?: string; actions?: React.ReactNode; scroll?: boolean; /** One item of a searchable list (Searchable). */ row?: boolean }) {
  return (
    <section className={cn("rounded-2xl border bg-card shadow-xs", className)} data-row={row ? "" : undefined}>
      {(title || actions) && (
        <div className="flex items-center justify-between gap-3 rounded-t-2xl border-b bg-gradient-to-r from-primary/[0.06] via-transparent to-accent/[0.08] px-4 py-3">
          {title && <h2 className="flex items-center gap-2 font-semibold"><span aria-hidden className="h-4 w-1 shrink-0 rounded-full bg-gradient-to-b from-primary to-accent" />{title}</h2>}
          {actions}
        </div>
      )}
      <div className={cn("p-4", scroll && "max-h-[60vh] overflow-y-auto overscroll-contain")}>{children}</div>
    </section>
  );
}

export interface SubTab { key: string; label: string; count?: number; alert?: boolean }

/** The tab picked in the URL (?tab=), or the first one. */
export function pickTab<T extends SubTab>(tabs: readonly T[], value: string | string[] | undefined): T["key"] {
  const v = Array.isArray(value) ? value[0] : value;
  return (tabs.find((t) => t.key === v) ?? tabs[0]).key;
}

/**
 * Sub-sections of a page, side by side (left to right). Stays visible under the
 * top bar while the page scrolls; scrolls sideways on phones. Each tab is a link
 * (?tab=…), so the browser's back button and shared links work.
 */
export function SubTabs({ base, tabs, active, param = "tab", keep, level = 1 }: { base: string; tabs: readonly SubTab[]; active: string; param?: string; keep?: Record<string, string | undefined>; level?: 1 | 2 }) {
  const href = (key: string) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(keep ?? {})) if (v) q.set(k, v);
    q.set(param, key);
    return `${base}?${q}`;
  };
  return (
    <nav aria-label={level === 1 ? "Sections" : "Sub-sections"}
      className={cn("print:hidden", level === 1
        ? "sticky top-16 z-20 lg:top-0 -mx-4 mb-5 px-4 py-2 backdrop-blur sm:-mx-6 sm:px-6"
        : "mb-4")}>
      <ul className={cn("flex max-w-full gap-1 overflow-x-auto rounded-xl border p-1", level === 1 ? "w-fit bg-card/95 shadow-sm" : "w-fit bg-muted/60")}>
        {tabs.map((t) => (
          <li key={t.key} className="shrink-0">
            <Link href={href(t.key)} aria-current={t.key === active ? "page" : undefined}
              className={cn("flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-sm whitespace-nowrap transition-colors",
                t.key === active
                  ? (level === 1 ? "bg-sidebar font-medium text-sidebar-foreground shadow-sm" : "bg-card font-medium text-foreground shadow-xs")
                  : "text-muted-foreground hover:bg-muted hover:text-foreground")}>
              {t.label}
              {t.count !== undefined && t.count > 0 && (
                <span className={cn("rounded-full px-1.5 text-xs tabular-nums", t.alert ? "bg-destructive font-semibold text-white" : t.key === active && level === 1 ? "bg-white/20 text-white" : "bg-muted text-muted-foreground")}
                  aria-label={t.alert ? `${t.count} active alert${t.count === 1 ? "" : "s"}` : undefined}>{t.count}</span>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** A fixed-height box whose content scrolls inside it; with `search`, a filter box above (rows: <tr> or [data-row]). */
export function Frame({ children, className, search }: { children: React.ReactNode; className?: string; search?: string }) {
  const box = <div className={cn("max-h-[60vh] overflow-y-auto overscroll-contain rounded-2xl border bg-card p-4", className)} tabIndex={0}>{children}</div>;
  return search ? <Searchable placeholder={search}>{box}</Searchable> : box;
}

/** `scroll`: long lists stay in a box of fixed height that scrolls on its own, with the column titles kept visible. */
export function Table({ head, children, empty, scroll, search = true, height, dates = true, filters = true, searchBox = true }: { head: React.ReactNode[]; children: React.ReactNode; empty?: string; scroll?: boolean; search?: boolean; /** Scroll box height (default 65vh). */ height?: string; /** From / To filter on the dates shown in the rows (off where the page already filters by date). */ dates?: boolean; /** Dropdowns for columns such as Status, Type, City. */ filters?: boolean; /** Text search box (off where the page searches on the server). */ searchBox?: boolean }) {
  const rows = Array.isArray(children) ? children.filter(Boolean) : children ? [children] : [];
  const table = (
    // Focusable so keyboard users can scroll wide tables on small screens.
    <div className={cn("overflow-x-auto rounded-2xl border bg-card focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none", scroll && "overflow-y-auto overscroll-contain", scroll && (height ?? "max-h-[65vh]"), scroll && !height && "admin-fill", scroll && "print:h-auto print:max-h-none print:overflow-visible")} tabIndex={0}>
      <table className="w-full min-w-[640px] text-sm">
        <thead className={cn("text-left text-xs tracking-wide text-muted-foreground uppercase", scroll ? "sticky top-0 z-10 bg-muted shadow-[0_1px_0_var(--border)]" : "bg-muted/60")}>
          <tr>{head.map((h, i) => <th key={i} scope="col" className="px-4 py-2.5 font-medium">{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y">
          {rows.length ? children : (
            <tr><td colSpan={head.length} className="px-4 py-10 text-center text-muted-foreground">{empty ?? "Nothing here yet."}</td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
  // Lists: search box (+ date and column filters) above the scrolling box — also while the list is empty, so it is always in the same place.
  return scroll && search ? <Searchable dates={dates} filters={filters} box={searchBox} className={height ? undefined : "admin-fill-wrap"}>{table}</Searchable> : table;
}

export function Td({ children, className }: { children?: React.ReactNode; className?: string }) {
  return <td className={cn("px-4 py-3 align-top", className)}>{children}</td>;
}

/** Number tile. Tiles in a grid with `admin-stats`/`app-stats` take turns through soft colours; `strong` = dark tile. */
export function StatCard({ label, value, hint, href, tone, strong }: { label: string; value: React.ReactNode; hint?: string; href?: string; tone?: "warning" | "danger"; strong?: boolean }) {
  // The link is the tile itself, so the grid's colour wash follows its rounded corners.
  const cls = cn("block h-full rounded-2xl border bg-card p-4 shadow-xs transition-all", href && "hover:-translate-y-0.5 hover:shadow-md",
    strong && "admin-stat-strong app-stat-strong", tone === "warning" && "border-warning/60", tone === "danger" && "border-destructive/50");
  const inner = (
    <>
      <p className="flex items-center gap-1.5 text-xs font-medium tracking-wide text-muted-foreground uppercase">
        {tone && <span aria-hidden className={cn("size-2 shrink-0 rounded-full", tone === "danger" ? "bg-destructive" : "bg-warning")} />}{label}</p>
      <p className={cn("mt-1 truncate text-xl font-semibold tabular-nums sm:text-2xl", strong && "text-white")}>{value}</p>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </>
  );
  return href ? <Link href={href} className={cls}>{inner}</Link> : <div className={cls}>{inner}</div>;
}

export const fieldClass =
  "admin-field h-10 rounded-md border border-input bg-card px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50";

/**
 * Labelled form control. With `htmlFor` the label points at that id; without
 * it, the label wraps the control, so every input still has an accessible name.
 */
export function Field({ label, htmlFor, hint, children, className }: { label: string; htmlFor?: string; hint?: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("space-y-1.5", className)}>
      {htmlFor ? (
        <>
          <label htmlFor={htmlFor} className="block text-sm font-medium">{label}</label>
          {children}
        </>
      ) : (
        <label className="block space-y-1.5">
          <span className="block text-sm font-medium">{label}</span>
          {children}
        </label>
      )}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** PostgREST "function not found": the page's database migration has not been applied yet. */
export const isMissingDbFunction = (error: { code?: string } | null) => error?.code === "PGRST202" || error?.code === "42883";

export function DatabaseUpdateNeeded({ title, migration }: { title: string; migration: string }) {
  return (
    <>
      <PageHeader title={title} />
      <div role="alert" className="max-w-2xl space-y-2 rounded-lg border border-warning/50 bg-warning/10 p-4 text-sm">
        <p className="font-semibold">Database update needed</p>
        <p>
          This page needs a database update that has not been applied yet. In Supabase → SQL Editor, run the file{" "}
          <code className="rounded bg-muted px-1 py-0.5 break-all">supabase/migrations/{migration}</code> (copy it from GitHub → Raw), then reload this page.
        </p>
      </div>
    </>
  );
}
