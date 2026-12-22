"use client";
import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Baby, ChevronDown, Mars, Venus, type LucideIcon } from "lucide-react";
import { departmentLook } from "@/lib/catalog/department-look";
import { cn } from "@/lib/utils";

export type BrowseDepartment = { key: string; name: string; text: string; categories: { slug: string; name: string }[] };
export type BrowseAudience = { key: "women" | "men" | "kids"; label: string };
type Labels = { title: string; shopFor: string; all: string; back: string };

const AUDIENCE_LOOK: Record<BrowseAudience["key"], { icon: LucideIcon; tone: string }> = {
  women: { icon: Venus, tone: "from-cosmetics/25 via-cosmetics/10 to-transparent text-cosmetics" },
  men: { icon: Mars, tone: "from-electronics/25 via-electronics/10 to-transparent text-electronics" },
  kids: { icon: Baby, tone: "from-accent/40 via-accent/15 to-transparent text-accent-foreground" },
};

/**
 * Home page: "Shop by category" (tap a department to open its categories) and "Shop for" (tap Women / Men / Kids to
 * open the departments for them). One panel open at a time; every row is a link to the filtered catalog.
 */
export function HomeBrowse({ departments, audiences, labels }: { departments: BrowseDepartment[]; audiences: BrowseAudience[]; labels: Labels }) {
  const [open, setOpen] = useState<string | null>(null);
  const toggle = (k: string) => setOpen((o) => (o === k ? null : k));
  const dept = departments.find((d) => `d:${d.key}` === open);
  const aud = audiences.find((a) => `a:${a.key}` === open);
  return (
    <section aria-labelledby="home-categories" className="relative -mt-4 overflow-hidden rounded-3xl border bg-card p-4 shadow-sm bg-mesh sm:mt-0 sm:p-6" data-testid="home-browse">
      <div className="pointer-events-none absolute inset-0 bg-dots opacity-60 [mask-image:linear-gradient(to_bottom,black,transparent_75%)]" aria-hidden />
      <div className="relative space-y-6">
        {departments.length > 0 && (
          <div>
            <h2 id="home-categories" className="mb-4 text-xl font-semibold tracking-tight sm:text-2xl">{labels.title}</h2>
            <div className={cn("grid gap-3", departments.length === 1 ? "grid-cols-1" : departments.length === 2 || departments.length === 4 ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-3")}>
              {departments.map((d) => {
                const look = departmentLook(d.key);
                const isOpen = open === `d:${d.key}`;
                return (
                  <button key={d.key} type="button" onClick={() => toggle(`d:${d.key}`)} aria-expanded={isOpen} aria-controls="home-browse-panel"
                    className={cn("group relative flex flex-col items-start gap-2 overflow-hidden rounded-2xl border bg-card bg-gradient-to-br p-3 text-left transition-all hover:-translate-y-0.5 hover:shadow-md sm:flex-row sm:items-center sm:gap-4 sm:p-5",
                      look.gradient, isOpen && "border-current ring-2 ring-current/20")}
                    data-testid="home-category">
                    <span className={cn("inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-card shadow-xs sm:size-14", look.tone)}>
                      <look.icon className="size-5 sm:size-7" aria-hidden />
                    </span>
                    <span className="w-full min-w-0 flex-1 text-foreground">
                      <span className="block text-sm font-semibold leading-tight [overflow-wrap:anywhere] sm:text-base" data-testid="home-category-name">{d.name}</span>
                      <span className="mt-1 hidden text-sm text-muted-foreground sm:line-clamp-1">{d.text}</span>
                    </span>
                    {/* Phones: in the top corner, so the name has the whole width; computers: at the end of the row. */}
                    <ChevronDown className={cn("absolute top-3 right-3 size-5 shrink-0 text-foreground/60 transition-transform sm:static", isOpen && "rotate-180")} aria-hidden />
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {audiences.length > 0 && (
          <div data-testid="home-shop-for">
            <h2 className="mb-3 text-lg font-semibold tracking-tight">{labels.shopFor}</h2>
            <div className="grid grid-cols-3 gap-3">
              {audiences.map((a) => {
                const look = AUDIENCE_LOOK[a.key];
                const isOpen = open === `a:${a.key}`;
                return (
                  <button key={a.key} type="button" onClick={() => toggle(`a:${a.key}`)} aria-expanded={isOpen} aria-controls="home-browse-panel" data-testid={`home-for-${a.key}`}
                    className={cn("relative flex flex-col items-center gap-2 overflow-hidden rounded-2xl border bg-card bg-gradient-to-b px-2 py-4 transition-all hover:-translate-y-0.5 hover:shadow-md",
                      look.tone, isOpen && "border-current ring-2 ring-current/20")}>
                    <span className="inline-flex size-11 items-center justify-center rounded-full bg-card shadow-xs"><look.icon className="size-5" aria-hidden /></span>
                    <span className="flex items-center gap-1 text-sm font-semibold text-foreground">{a.label}
                      <ChevronDown className={cn("size-4 text-foreground/60 transition-transform", isOpen && "rotate-180")} aria-hidden /></span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {(dept || aud) && (
          <div id="home-browse-panel" className="animate-in fade-in slide-in-from-top-2 rounded-2xl border bg-background/90 p-4 shadow-sm backdrop-blur" data-testid="home-browse-panel">
            <div className="mb-3 flex items-center gap-3">
              <button type="button" onClick={() => setOpen(null)} data-testid="home-browse-back"
                className="inline-flex h-9 items-center gap-1.5 rounded-full border bg-card px-3 text-sm font-medium shadow-xs transition-colors hover:border-primary hover:text-primary">
                <ArrowLeft className="size-4" aria-hidden /> {labels.back}
              </button>
              <span className="truncate font-semibold">{dept?.name ?? aud?.label}</span>
            </div>
            {dept && (
              <>
                <p className="mb-3 text-sm text-muted-foreground sm:hidden">{dept.text}</p>
                <ul className="flex flex-wrap gap-2">
                  <li><Link href={`/${dept.key}`} className="inline-flex items-center gap-1 rounded-full bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90" data-testid="home-browse-all">
                    {labels.all.replace("{name}", dept.name)} <ArrowRight className="size-4" aria-hidden /></Link></li>
                  {dept.categories.map((c) => (
                    <li key={c.slug}><Link href={`/${dept.key}?category=${c.slug}`} data-testid="home-subcategory"
                      className="inline-flex rounded-full border bg-card px-4 py-2 text-sm font-medium transition-colors hover:border-primary hover:text-primary">{c.name}</Link></li>
                  ))}
                </ul>
              </>
            )}
            {aud && (
              <ul className="grid gap-2 sm:grid-cols-3">
                <li><Link href={`/shop?for=${aud.key}`} className="flex items-center justify-between rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground hover:opacity-90" data-testid="home-for-all">
                  {labels.all.replace("{name}", aud.label)} <ArrowRight className="size-4" aria-hidden /></Link></li>
                {departments.map((d) => {
                  const look = departmentLook(d.key);
                  return (
                    <li key={d.key}><Link href={`/${d.key}?for=${aud.key}`} data-testid="home-for-department"
                      className="flex items-center gap-3 rounded-xl border bg-card px-4 py-3 text-sm font-medium transition-colors hover:border-primary hover:text-primary">
                      <span className={cn("inline-flex size-8 items-center justify-center rounded-lg", look.tone)}><look.icon className="size-4" aria-hidden /></span>
                      {d.name}</Link></li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
