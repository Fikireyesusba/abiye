import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { departmentLook } from "@/lib/catalog/department-look";
import { cn } from "@/lib/utils";

export type BrowseDepartment = { key: string; name: string; text: string };

/**
 * Home page: "Shop by category". Tapping a department opens its page straight away (all its products, with its
 * sub-categories as chips at the top to narrow down).
 */
export function HomeBrowse({ departments, title }: { departments: BrowseDepartment[]; title: string }) {
  return (
    <section aria-labelledby="home-categories" className="relative -mt-4 overflow-hidden rounded-3xl border bg-card p-4 shadow-sm bg-mesh sm:mt-0 sm:p-6" data-testid="home-browse">
      <div className="pointer-events-none absolute inset-0 bg-dots opacity-60 [mask-image:linear-gradient(to_bottom,black,transparent_75%)]" aria-hidden />
      <div className="relative">
        <h2 id="home-categories" className="mb-4 text-xl font-semibold tracking-tight sm:text-2xl">{title}</h2>
        <div className={cn("grid gap-3", departments.length === 1 ? "grid-cols-1" : departments.length === 2 || departments.length === 4 ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-3")}>
          {departments.map((d) => {
            const look = departmentLook(d.key);
            return (
              <Link key={d.key} href={`/${d.key}`}
                className={cn("group relative flex flex-col items-start gap-2 overflow-hidden rounded-2xl border bg-card bg-gradient-to-br p-3 text-left transition-all hover:-translate-y-0.5 hover:shadow-md sm:flex-row sm:items-center sm:gap-4 sm:p-5", look.gradient)}
                data-testid="home-category">
                <span className={cn("inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-card shadow-xs sm:size-14", look.tone)}>
                  <look.icon className="size-5 sm:size-7" aria-hidden />
                </span>
                <span className="w-full min-w-0 flex-1 text-foreground">
                  <span className="block text-sm font-semibold leading-tight [overflow-wrap:anywhere] sm:text-base" data-testid="home-category-name">{d.name}</span>
                  <span className="mt-1 hidden text-sm text-muted-foreground sm:line-clamp-1">{d.text}</span>
                </span>
                {/* Phones: in the top corner, so the name has the whole width; computers: at the end of the row. */}
                <ChevronRight className="absolute top-3 right-3 size-5 shrink-0 text-foreground/60 transition-transform group-hover:translate-x-0.5 sm:static" aria-hidden />
              </Link>
            );
          })}
        </div>
      </div>
    </section>
  );
}
