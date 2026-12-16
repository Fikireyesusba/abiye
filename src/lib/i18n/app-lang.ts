import "server-only";
import { cookies } from "next/headers";
import { getAdminContext } from "@/lib/auth/guards";
import { getSiteSettings } from "@/lib/catalog/settings";
import { APP_LANG_COOKIE, isAppLang, makeT, type AppLang, type T } from "./app-text";

/**
 * Amharic is offered only when the admin turned it on for the signed-in person's app
 * (Admin → Manage services → Amharic version): couriers → courier app, shop users → Business app.
 */
export async function appAmharicAllowed(): Promise<boolean> {
  const [{ languages }, ctx] = await Promise.all([getSiteSettings(), getAdminContext()]);
  if (!ctx) return false;
  return (languages.courier && ctx.permissions.has("deliveries.own")) || (languages.shop && ctx.permissions.has("partner.own"));
}

/** The language the courier / Business app user picked (cookie on their phone); English by default or when Amharic is off. */
export async function getAppLang(): Promise<AppLang> {
  const v = (await cookies()).get(APP_LANG_COOKIE)?.value;
  if (!isAppLang(v) || v === "en") return "en";
  return (await appAmharicAllowed()) ? v : "en";
}

export async function getAppT(): Promise<T> {
  return makeT(await getAppLang());
}
