import type { FikirApp } from "@/lib/fikir/engine";

/** /help/courier and /help/business: the help centers of the courier and Abiye Business apps. */
export function helpApp(slug: string): { key: Exclude<FikirApp, "customer">; title: string } | null {
  return slug === "courier" ? { key: "courier", title: "Courier help center" } : slug === "business" ? { key: "shop", title: "Business help center" } : null;
}
