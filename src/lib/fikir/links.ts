import { surfaceUrl } from "@/lib/security/hosts";
import type { FikirApp } from "./engine";

/**
 * The help center (knowledge base) is a public part of the customer website (0157): it opens in the phone's
 * browser, outside the courier / Business apps. Paths on the customer address; support tickets stay in each app.
 */
export const KB_BASE: Record<FikirApp, string> = { customer: "/kb", courier: "/help/courier", shop: "/help/business" };
export const kbHref = (app: FikirApp, slug: string) => `${KB_BASE[app]}/${slug}`;
/** Full address of the help center (server only: the customer address from Vercel; relative when not split). */
export const helpUrl = (app: FikirApp, slug?: string) => `${surfaceUrl("customer") ?? ""}${slug ? kbHref(app, slug) : KB_BASE[app]}`;
export const ticketHref = (app: FikirApp, ticketId: string) =>
  app === "customer" ? `/support/${ticketId}` : app === "courier" ? `/courier/requests/${ticketId}` : `/business/requests/${ticketId}`;

/** Customer articles about a service that Admin → Manage services can switch off (hidden while it is off). */
export const KB_SERVICE: Record<string, "shop" | "wallet"> = { shopping: "shop", wallet: "wallet" };
export const kbVisible = (app: FikirApp, slug: string, services: Partial<Record<"shop" | "wallet", boolean>>) =>
  app !== "customer" || !KB_SERVICE[slug] || services[KB_SERVICE[slug]] !== false;
