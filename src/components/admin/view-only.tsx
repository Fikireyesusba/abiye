"use client";
import { createContext, useContext } from "react";
import { usePathname } from "next/navigation";
import { Eye } from "lucide-react";
import { sectionOf } from "@/lib/auth/permissions";

/** Admin sections the person can open with View only (0142). Outside the admin (courier / Business apps): none. */
const ViewOnlyContext = createContext<readonly string[]>([]);

export function ViewOnlyProvider({ routes, children }: { routes: readonly string[]; children: React.ReactNode }) {
  return <ViewOnlyContext.Provider value={routes}>{children}</ViewOnlyContext.Provider>;
}

/** True on a page of a section the person can only view: forms are switched off (the server refuses changes too). */
export function useViewOnly(): boolean {
  const routes = useContext(ViewOnlyContext);
  const pathname = usePathname();
  if (!routes.length || !pathname) return false;
  const section = sectionOf(pathname);
  return !!section && routes.includes(section);
}

export function ViewOnlyBanner() {
  if (!useViewOnly()) return null;
  return (
    <p className="mb-4 flex items-center gap-2 rounded-lg border border-info/40 bg-info/10 px-3 py-2 text-sm" role="status" data-testid="view-only-banner">
      <Eye className="size-4 shrink-0" aria-hidden /> View only — you can look at everything here but not change it. Ask a Super Admin for Edit if you need it.
    </p>
  );
}
