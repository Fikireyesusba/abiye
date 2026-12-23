"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

import type { HrNavItem } from "@/lib/hr/nav";

/** HR portal menu (top bar on laptops, row of pills on phones): the employee's own pages, then HR's. */
export function HrNav({ groups }: { groups: HrNavItem[][] }) {
  const path = usePathname();
  const active = (href: string) =>
    href === "/hr" ? path === "/hr" || (path.startsWith("/hr/employees/") && path !== "/hr/employees/new")
      : href === "/hr/me" ? path === "/hr/me" : path.startsWith(href);
  return (
    <nav aria-label="HR" className="flex items-center gap-1 overflow-x-auto" data-testid="hr-nav">
      {groups.filter((g) => g.length).map((g, gi) => (
        <div key={gi} className={cn("flex gap-1", gi > 0 && "ml-2 border-l pl-3")}>
          {g.map((i) => (
            <Link key={i.href} href={i.href} aria-current={active(i.href) ? "page" : undefined}
              className={cn("relative rounded-full px-3 py-1.5 text-sm font-medium whitespace-nowrap transition-colors",
                active(i.href) ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:bg-secondary hover:text-foreground")}>
              {i.label}
              {!!i.count && <span className="ml-1.5 rounded-full bg-amber-400 px-1.5 text-xs text-black" data-testid={`hr-nav-count-${i.href.replaceAll("/", "-")}`}>{i.count}</span>}
            </Link>
          ))}
        </div>
      ))}
    </nav>
  );
}
