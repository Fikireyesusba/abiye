"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const ITEMS = [
  { href: "/hr", label: "People" },
  { href: "/hr/org", label: "Org chart" },
  { href: "/hr/timesheets", label: "Timesheets" },
  { href: "/hr/employees/new", label: "Onboard" },
];

/** HR portal menu (top bar on laptops, row of pills on phones). */
export function HrNav() {
  const path = usePathname();
  const active = (href: string) => (href === "/hr" ? path === "/hr" || (path.startsWith("/hr/employees/") && path !== "/hr/employees/new") : path.startsWith(href));
  return (
    <nav aria-label="HR" className="flex gap-1 overflow-x-auto" data-testid="hr-nav">
      {ITEMS.map((i) => (
        <Link key={i.href} href={i.href} aria-current={active(i.href) ? "page" : undefined}
          className={cn("rounded-full px-3 py-1.5 text-sm font-medium whitespace-nowrap transition-colors",
            active(i.href) ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:bg-secondary hover:text-foreground")}>
          {i.label}
        </Link>
      ))}
    </nav>
  );
}
