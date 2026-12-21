"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CircleHelp } from "lucide-react";

/** Top-right "Help": opens the help article of the page you are on (or the help center). */
export function HelpButton({ routes }: { routes: [string, string][] }) {
  const path = usePathname();
  const hit = path.startsWith("/admin/help") ? null
    : routes.find(([r]) => (r === "/admin" ? path === "/admin" : path === r || path.startsWith(`${r}/`)));
  return (
    <Link href={hit ? `/admin/help/${hit[1]}` : "/admin/help"} data-testid="help-button" title="Help for this page"
      className="inline-flex h-9 items-center gap-1.5 rounded-md border bg-card px-3 text-sm font-medium hover:bg-secondary">
      <CircleHelp className="size-4 text-primary" aria-hidden /><span className="hidden sm:inline">Help</span>
    </Link>
  );
}
