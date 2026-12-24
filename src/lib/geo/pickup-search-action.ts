"use server";
import { z } from "zod";
import { getLocale } from "next-intl/server";
import { clientIpKey, rateLimitAll } from "@/lib/security/rate-limit";
import { searchPlaces, type Place } from "@/lib/geo/geocode";

export type PickupPlaceResult = { ok: true; places: Place[] } | { ok: false; error: "short" | "busy" | "unavailable" };

/**
 * Checkout (customers, signed in or not): find the area the customer types, so the pick-up points nearest to it
 * come first. Only the typed text goes to the address service; limited per IP.
 */
export async function searchPickupPlaces(q: unknown): Promise<PickupPlaceResult> {
  const v = z.string().trim().min(3).max(120).safeParse(q);
  if (!v.success) return { ok: false, error: "short" };
  if (!(await rateLimitAll([[`geo-pickup:ip:${await clientIpKey()}`, 20, 600]]))) return { ok: false, error: "busy" };
  try {
    return { ok: true, places: await searchPlaces(v.data, (await getLocale()) === "am" ? "am" : "en") };
  } catch {
    return { ok: false, error: "unavailable" };
  }
}
