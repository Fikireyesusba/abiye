import type { FikirApp } from "./engine";

/** Where each app shows its knowledge base and its support tickets. */
export const KB_BASE: Record<FikirApp, string> = { customer: "/kb", courier: "/courier/kb", shop: "/business/kb" };
export const kbHref = (app: FikirApp, slug: string) => `${KB_BASE[app]}/${slug}`;
export const ticketHref = (app: FikirApp, ticketId: string) =>
  app === "customer" ? `/support/${ticketId}` : app === "courier" ? `/courier/requests/${ticketId}` : `/business/requests/${ticketId}`;

/** Customer articles about a service that Admin → Manage services can switch off (hidden while it is off). */
export const KB_SERVICE: Record<string, "shop" | "wallet"> = { shopping: "shop", wallet: "wallet" };
export const kbVisible = (app: FikirApp, slug: string, services: Partial<Record<"shop" | "wallet", boolean>>) =>
  app !== "customer" || !KB_SERVICE[slug] || services[KB_SERVICE[slug]] !== false;
