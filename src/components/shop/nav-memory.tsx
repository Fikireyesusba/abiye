"use client";
import { useEffect, useRef } from "react";
import { usePathname, useSearchParams } from "next/navigation";

/** Remembers (for this tab) that the visitor moved between pages of the site, so "Back" can safely go one step back. */
export function NavMemory() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    try { sessionStorage.setItem("abiye:in-site", "1"); } catch { /* private mode */ }
  }, [pathname, search]);
  return null;
}

export function cameFromSite(): boolean {
  try { if (sessionStorage.getItem("abiye:in-site") === "1") return true; } catch { /* ignore */ }
  return document.referrer.startsWith(window.location.origin);
}
