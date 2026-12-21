"use client";
import { useEffect } from "react";

/** Publishes the sticky header's height as --site-top so the home banner can stay put right below it while scrolling. */
export function SiteTopHeight() {
  useEffect(() => {
    const el = document.querySelector<HTMLElement>("[data-testid=site-top]");
    if (!el) return;
    const set = () => document.documentElement.style.setProperty("--site-top", `${el.offsetHeight}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return null;
}
