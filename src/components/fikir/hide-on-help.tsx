"use client";
import { usePathname } from "next/navigation";

/** The website's visitor Fiki answers from customer articles only: not shown on the courier / Business help centers. */
export function HideOnHelp({ children }: { children: React.ReactNode }) {
  return usePathname().startsWith("/help/") ? null : <>{children}</>;
}
