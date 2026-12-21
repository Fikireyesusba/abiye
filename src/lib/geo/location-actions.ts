"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireEdit } from "@/lib/auth/guards";
import { getAppLang, getAppT } from "@/lib/i18n/app-lang";
import { rateLimitAll } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { placeName, searchPlaces, type Place } from "@/lib/geo/geocode";

export type PlaceResult = { ok: true; places: Place[] } | { ok: false; error: string };
export type SaveResult = { ok: true; label: string | null } | { ok: false; error: string };

const point = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), label: z.string().trim().max(300).optional() });

async function search(key: string, q: unknown): Promise<PlaceResult> {
  const t = await getAppT();
  const v = z.string().trim().min(3).max(120).safeParse(q);
  if (!v.success) return { ok: false, error: t("Type at least 3 letters of the address.") };
  if (!(await rateLimitAll([[key, 30, 600]]))) return { ok: false, error: t("Too many searches. Please wait a few minutes.") };
  try {
    return { ok: true, places: await searchPlaces(v.data, await getAppLang()) };
  } catch {
    return { ok: false, error: t("The address search is not available right now. Use your current location instead.") };
  }
}

async function label(key: string, lat: number, lng: number, given?: string): Promise<string | null> {
  if (given) return given;
  if (!(await rateLimitAll([[key, 30, 600]]))) return null;
  return placeName(lat, lng, await getAppLang());
}

/** Business app (shop owner): find the shop's address. */
export async function searchMyShopPlace(q: string): Promise<PlaceResult> {
  const ctx = await requireEdit("partner.own");
  return search(`geo:${ctx.userId}`, q);
}

/** Business app: save the shop's fixed location (owner only — checked again in the database). */
export async function saveMyShopLocation(input: { lat: number; lng: number; label?: string }): Promise<SaveResult> {
  const ctx = await requireEdit("partner.own");
  const t = await getAppT();
  const v = point.safeParse(input);
  if (!v.success) return { ok: false, error: t("Choose a place first.") };
  if (!(await rateLimitAll([[`shop-loc:${ctx.userId}`, 10, 3600]]))) return { ok: false, error: t("Too many changes. Please wait a while.") };
  const name = await label(`geo:${ctx.userId}`, v.data.lat, v.data.lng, v.data.label);
  const { error } = await (await createSupabaseServerClient()).rpc("merchant_set_shop_location", { p_lat: v.data.lat, p_lng: v.data.lng, p_label: name ?? undefined });
  if (error) return { ok: false, error: error.message === "forbidden" ? t("Only the shop owner can set the location.") : t("Could not save. Please try again.") };
  revalidatePath("/business", "layout");
  return { ok: true, label: name };
}

/** Admin → Partner shops: find an address. */
export async function adminSearchShopPlace(q: string): Promise<PlaceResult> {
  const ctx = await requireEdit("partners.manage");
  return search(`geo:${ctx.userId}`, q);
}

/** Admin → Partner shops: set a shop's location. */
export async function adminSaveShopLocation(shopId: string, input: { lat: number; lng: number; label?: string }): Promise<SaveResult> {
  const ctx = await requireEdit("partners.manage");
  const v = point.safeParse(input);
  if (!v.success || !z.guid().safeParse(shopId).success) return { ok: false, error: "Choose a place first." };
  if (!(await rateLimitAll([[`shop-loc:${ctx.userId}`, 30, 3600]]))) return { ok: false, error: "Too many changes. Please wait a while." };
  const name = await label(`geo:${ctx.userId}`, v.data.lat, v.data.lng, v.data.label);
  const { error } = await (await createSupabaseServerClient()).rpc("admin_set_shop_location", { p_shop: shopId, p_lat: v.data.lat, p_lng: v.data.lng, p_label: name ?? undefined });
  if (error) return { ok: false, error: error.message === "forbidden" ? "You cannot change shops." : "Could not save. Please try again." };
  revalidatePath(`/admin/partners/${shopId}`);
  return { ok: true, label: name };
}

/** Courier app, while on duty: the phone's position (about once a minute; the database ignores faster updates). */
export async function reportCourierLocation(input: { lat: number; lng: number; accuracy?: number; device?: string }): Promise<{ ok: boolean }> {
  const ctx = await requireEdit("deliveries.own");
  const v = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), accuracy: z.number().min(0).max(100000).optional(),
    device: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/).optional() }).safeParse(input);
  if (!v.success) return { ok: false };
  if (!(await rateLimitAll([[`courier-loc:${ctx.userId}`, 240, 3600]]))) return { ok: false };
  const { data, error } = await (await createSupabaseServerClient()).rpc("courier_set_location", {
    p_lat: v.data.lat, p_lng: v.data.lng, p_accuracy: v.data.accuracy === undefined ? undefined : Math.round(v.data.accuracy), p_device: v.data.device,
  });
  return { ok: !error && data === true };
}
