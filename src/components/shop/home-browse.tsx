"use client";
import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, ChevronDown } from "lucide-react";
import { departmentLook } from "@/lib/catalog/department-look";
import { cn } from "@/lib/utils";

export type BrowseDepartment = { key: string; name: string; text: string; categories: { slug: string; name: string }[] };
type Labels = { title: string; all: string; back: string };

/**
 * Home page: "Shop by category" — tap a department to open its categories; every row is a link to the filtered catalog.
 * ("Shop for: Women / Men / Kids" was removed from the home page: the Women / Men / Kids chips are on the department pages.)
 */
export function HomeBrowse({ departments, labels }: { departments: BrowseDepartment[]; labels: Labels }) {
  const [open, setOpen] = useState<string | null>(null);
  const toggle = (k: string) => setOpen((o) => (o === k ? null : k));
  const dept = departments.find((d) => `d:${d.key}` === open);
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

        {dept && (
          <div id="home-browse-panel" className="animate-in fade-in slide-in-from-top-2 rounded-2xl border bg-background/90 p-4 shadow-sm backdrop-blur" data-testid="home-browse-panel">
            <div className="mb-3 flex items-center gap-3">
              <button type="button" onClick={() => setOpen(null)} data-testid="home-browse-back"
                className="inline-flex h-9 items-center gap-1.5 rounded-full border bg-card px-3 text-sm font-medium shadow-xs transition-colors hover:border-primary hover:text-primary">
                <ArrowLeft className="size-4" aria-hidden /> {labels.back}
              </button>
              <span className="truncate font-semibold">{dept.name}</span>
            </div>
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
          </div>
        )}
      </div>
    </section>
  );
}
