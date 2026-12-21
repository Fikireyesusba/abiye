"use client";
import { useEffect } from "react";

/**
 * Just accepted a delivery (Home opened with ?go=1): open Google Maps directions to the shop once. The flag is
 * removed from the address first, so coming back to the app (or reloading) does not open Maps again.
 * On phones the Google Maps link opens the Google Maps app when it is installed.
 */
export function AutoNavigate({ href }: { href: string }) {
  useEffect(() => {
    window.history.replaceState(null, "", "/courier");
    window.location.assign(href);
  }, [href]);
  return null;
}
