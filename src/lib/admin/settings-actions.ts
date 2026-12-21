"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireEdit } from "@/lib/auth/guards";
import type { Json } from "@/lib/supabase/database.types";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { publicImageUrl } from "@/lib/storage";
import { normalizeEthiopianPhone } from "@/lib/validation/phone";
import { settingsSchemas, type SettingsKey } from "@/lib/validation/settings";
import { PRODUCT_IMAGE_TYPES, validateUpload } from "@/lib/validation/upload";
import { dbError, fail, formObject, ok, type ActionResult } from "./result";

const s = (v: string | undefined) => (v ?? "").trim();
const nullable = (v: string | undefined) => s(v) || null;
const num = (v: string | undefined) => (s(v) === "" ? null : Number(v));
const pair = (f: Record<string, string>, k: string) => ({ en: s(f[`${k}_en`]), am: s(f[`${k}_am`]) });

/** FormData → settings value, per key. Unknown fields are ignored. */
function build(key: SettingsKey, f: Record<string, string>, current: Record<string, unknown>): unknown {
  switch (key) {
    case "business":
      return { name: pair(f, "name"), tagline: pair(f, "tagline"), logo_path: current.logo_path ?? null, app_icon_path: current.app_icon_path ?? null };
    case "contact": {
      const phone = normalizeEthiopianPhone(s(f.phone)) ?? s(f.phone);
      return { phone, email: nullable(f.email), telegram: nullable(f.telegram), whatsapp: nullable(f.whatsapp), address: pair(f, "address"), map_url: nullable(f.map_url) };
    }
    case "hours":
      return pair(f, "hours");
    case "languages":
      // One switch for all apps (customer website, courier app, Business app).
      return { customer: f.amharic === "on", courier: f.amharic === "on", shop: f.amharic === "on" };
    case "services":
      return { shop: f.shop === "on", wallet: f.wallet === "on", reviews: f.reviews === "on", signup: f.signup === "on", customer_id: f.customer_id === "on", note: pair(f, "note") };
    case "social":
      return { facebook: nullable(f.facebook), instagram: nullable(f.instagram), tiktok: nullable(f.tiktok), telegram: nullable(f.telegram) };
    case "delivery":
      return {
        pickup_enabled: f.pickup_enabled === "on", delivery_enabled: f.delivery_enabled === "on",
        free_delivery_threshold_etb: num(f.free_delivery_threshold_etb), payment_window_minutes: Number(f.payment_window_minutes), payment_window_hours: Math.max(1, Math.ceil(Number(f.payment_window_minutes) / 60)),
        delivery_discounts: Array.isArray(current.delivery_discounts) ? current.delivery_discounts : [], // edited separately (Super Admin)
      };
    case "legal": {
      const long = (k: string) => ({ en: (f[`${k}_en`] ?? "").trim(), am: (f[`${k}_am`] ?? "").trim() });
      return { terms: long("terms"), privacy: long("privacy"), approved: f.approved === "on" };
    }
    case "about":
      return {
        title: pair(f, "title"),
        body: { en: (f.body_en ?? "").trim(), am: (f.body_am ?? "").trim() },
        show_services: f.show_services === "on", show_why_us: f.show_why_us === "on",
      };
    case "homepage":
      return {
        hero_title: pair(f, "hero_title"), hero_subtitle: pair(f, "hero_subtitle"), hero_image_path: current.hero_image_path ?? null, hero_video_path: current.hero_video_path ?? null,
        why_us: [0, 1, 2].map((i) => pair(f, `why_${i}`)).filter((w) => w.en || w.am),
      };
    case "landing":
      return {
        announcement_on: f.announcement_on === "on", announcement: pair(f, "announcement"), announcement_link: nullable(f.announcement_link),
        why_us_on: f.why_us_on === "on",
        stats_on: f.stats_on === "on",
        stats: [0, 1, 2, 3].map((i) => ({ value: s(f[`stat_value_${i}`]), label: pair(f, `stat_label_${i}`) })).filter((x) => x.value || x.label.en || x.label.am),
        steps_on: f.steps_on === "on",
        steps: [0, 1, 2, 3].map((i) => ({ title: pair(f, `step_title_${i}`), text: pair(f, `step_text_${i}`) })).filter((x) => x.title.en || x.title.am || x.text.en || x.text.am),
        reviews_on: f.reviews_on === "on",
        reviews: [0, 1, 2, 3, 4, 5].map((i) => ({ name: s(f[`review_name_${i}`]), text: pair(f, `review_text_${i}`), stars: Number(f[`review_stars_${i}`] || 5) }))
          .filter((x) => x.name || x.text.en || x.text.am),
        partners_on: f.partners_on === "on", sell_link: nullable(f.sell_link), courier_link: nullable(f.courier_link),
        visit_on: f.visit_on === "on",
      };
  }
}

export async function saveSettings(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("settings.manage");
  const key = String(fd.get("key")) as SettingsKey;
  if (!(key in settingsSchemas)) return fail("Unknown setting.");
  const supabase = await createSupabaseServerClient();
  const { data: row } = await supabase.from("website_settings").select("value").eq("key", key).maybeSingle();
  const value = build(key, formObject(fd), (row?.value as Record<string, unknown>) ?? {});
  const parsed = settingsSchemas[key].safeParse(value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return fail(`Check “${issue.path.join(" ")}”: ${issue.message}`);
  }
  const d = parsed.data as { pickup_enabled?: boolean; delivery_enabled?: boolean };
  if (key === "delivery" && !d.pickup_enabled && !d.delivery_enabled) {
    return fail("Keep at least one of delivery or pickup enabled, otherwise nobody can check out.");
  }
  // "languages" and "landing" may not exist yet (added without SQL): insert them the first time (public: the website reads them).
  const { error } = row
    ? await supabase.from("website_settings").update({ value: parsed.data as NonNullable<Json> }).eq("key", key)
    : await supabase.from("website_settings").insert({ key, value: parsed.data as NonNullable<Json>, is_public: true });
  if (error) return dbError(error);
  revalidatePath("/", "layout");
  if (key === "languages") return ok("Amharic version saved — live in all apps now.");
  if (key === "landing") return ok("Landing page saved — visitors see it now.");
  return ok("Settings saved — live on the website now.");
}

/** Super Admin: lower delivery fee for bigger purchases (up to 5 steps: from N ETB, P% off the city's delivery price). */
export async function saveDeliveryDiscounts(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requireEdit("settings.manage");
  if (ctx.role !== "super_admin") return fail("Only the Super Admin can change the delivery discounts.");
  const steps: { min_amount_etb: number; percent: number }[] = [];
  for (let i = 0; i < 5; i++) {
    const a = String(fd.get(`amount_${i}`) ?? "").trim();
    const p = String(fd.get(`pct_${i}`) ?? "").trim();
    if (!a && !p) continue;
    const amount = Number(a), pct = Number(p);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 100_000_000 || !Number.isFinite(pct) || pct <= 0 || pct > 100) {
      return fail(`Step ${i + 1}: enter a purchase amount (ETB) and a discount between 1 and 100 %.`);
    }
    steps.push({ min_amount_etb: Math.round(amount * 100) / 100, percent: Math.round(pct * 100) / 100 });
  }
  if (new Set(steps.map((s) => s.min_amount_etb)).size !== steps.length) return fail("Each step needs a different amount.");
  steps.sort((a, b) => a.min_amount_etb - b.min_amount_etb);
  const supabase = await createSupabaseServerClient();
  const { data: row } = await supabase.from("website_settings").select("value").eq("key", "delivery").maybeSingle();
  const value = { ...((row?.value as Record<string, unknown>) ?? {}), delivery_discounts: steps };
  const parsed = settingsSchemas.delivery.safeParse(value);
  if (!parsed.success) return fail("Check the steps.");
  const { error } = await supabase.from("website_settings").update({ value: parsed.data as NonNullable<Json> }).eq("key", "delivery");
  if (error) return dbError(error);
  revalidatePath("/", "layout");
  return ok(steps.length ? "Delivery discounts saved — checkout uses them now." : "Delivery discounts removed.");
}

/** Super Admin: delivery fee by distance (selling shop → pick-up shop) and Abiye's commission on delivery fees. */
export async function saveDeliveryPricing(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requireEdit("settings.manage");
  if (ctx.role !== "super_admin") return fail("Only the Super Admin sets delivery prices and the commission.");
  const num = (min: number, max: number) => z.coerce.number().min(min).max(max);
  const v = z.object({
    enabled: z.string().optional(),
    base_etb: num(0, 100000), per_km_etb: num(0, 10000), min_etb: num(0, 100000),
    max_etb: z.string().trim().optional().transform((x) => (x ? Number(x) : null)).pipe(z.number().min(1).max(1000000).nullable()),
    road_factor: num(1, 3), commission_pct: num(0, 100),
  }).safeParse(formObject(fd));
  if (!v.success) return fail("Check the numbers: base 0–100,000 ETB, per km 0–10,000 ETB, road factor 1–3, commission 0–100 %.");
  if (v.data.max_etb !== null && v.data.max_etb < v.data.min_etb) return fail("The maximum must not be below the minimum.");
  const { error } = await (await createSupabaseServerClient()).rpc("admin_set_delivery_pricing", { p: { ...v.data, enabled: v.data.enabled === "on" } });
  if (error) return dbError(error);
  revalidatePath("/", "layout");
  return ok(v.data.enabled === "on" ? "Delivery prices saved — new orders use them now." : "Saved. Distance prices are off: each pick-up shop's city price is used.");
}

const SLOTS = {
  logo: { key: "business", field: "logo_path", done: "Logo updated." },
  appIcon: { key: "business", field: "app_icon_path", done: "App icon updated." },
  hero: { key: "homepage", field: "hero_image_path", done: "Homepage image updated." },
  heroVideo: { key: "homepage", field: "hero_video_path", done: "Homepage video updated." },
} as const;
const slotSchema = z.enum(["logo", "appIcon", "hero", "heroVideo"]);
const imageSlotSchema = z.enum(["logo", "appIcon", "hero"]);
const HERO_VIDEO_MAX_BYTES = 30 * 1024 * 1024;

/** Logo / app icon / hero image: browser uploads to site-assets/branding/<uuid>.<ext>; we verify content, then link it. */
export async function setBrandImage(input: { slot: unknown; path: unknown }): Promise<ActionResult> {
  await requireEdit("settings.manage");
  const slot = imageSlotSchema.safeParse(input.slot);
  const path = typeof input.path === "string" ? input.path : "";
  const m = path.match(/^branding\/[0-9a-f-]{36}\.(jpg|png|webp)$/);
  if (!slot.success || !m) return fail("Invalid upload.");
  const supabase = await createSupabaseServerClient();
  const bucket = supabase.storage.from("site-assets");
  const { data: blob } = await bucket.download(path);
  // The app icon is drawn by the server image renderer, which reads PNG and JPG (not WebP).
  const allowed = slot.data === "appIcon" ? PRODUCT_IMAGE_TYPES.filter((t) => t !== "image/webp") : PRODUCT_IMAGE_TYPES;
  const check = blob ? validateUpload(new Uint8Array(await blob.arrayBuffer()), { allowed, maxBytes: 5 * 1024 * 1024 }) : null;
  if (!check?.ok) {
    await bucket.remove([path]);
    return fail(slot.data === "appIcon" ? "Use a PNG or JPG image (max 5 MB) for the app icon." : "That file is not a valid JPG, PNG or WebP image (max 5 MB).");
  }
  const { key, field, done } = SLOTS[slot.data];
  const { data: row } = await supabase.from("website_settings").select("value").eq("key", key).single();
  const value = { ...(row?.value as Record<string, Json>), [field]: path };
  const { error } = await supabase.from("website_settings").update({ value }).eq("key", key);
  if (error) return dbError(error);
  revalidatePath("/", "layout");
  revalidatePath("/manifest.webmanifest");
  return ok(done);
}

/**
 * Hero background video: the browser uploads to site-assets/branding/<uuid>.(mp4|webm); here the first bytes and the
 * size are checked (range request on the public file, no full download) before it is linked. A wrong file is deleted.
 */
export async function setHeroVideo(input: { path: unknown }): Promise<ActionResult> {
  await requireEdit("settings.manage");
  const path = typeof input.path === "string" ? input.path : "";
  if (!/^branding\/[0-9a-f-]{36}\.(mp4|webm)$/.test(path)) return fail("Invalid upload.");
  const supabase = await createSupabaseServerClient();
  const bucket = supabase.storage.from("site-assets");
  const bad = async (msg: string) => { await bucket.remove([path]); return fail(msg); };
  const url = publicImageUrl("site-assets", path);
  let head: Uint8Array | null = null;
  let size = NaN;
  try {
    const res = url ? await fetch(url, { headers: { Range: "bytes=0-127" }, cache: "no-store" }) : null;
    if (res?.ok) {
      head = new Uint8Array(await res.arrayBuffer()).subarray(0, 128);
      size = Number(res.headers.get("content-range")?.split("/")[1] ?? res.headers.get("content-length") ?? NaN);
    }
  } catch { /* checked below */ }
  const check = head ? validateUpload(head, { allowed: ["video/mp4", "video/webm"], maxBytes: Infinity }) : null;
  if (!check?.ok || !path.endsWith(`.${check.extension}`)) return bad("That file is not an MP4 or WebM video.");
  if (!Number.isFinite(size) || size > HERO_VIDEO_MAX_BYTES) return bad("The video is too big (maximum 30 MB). Use a short clip.");
  const { data: row } = await supabase.from("website_settings").select("value").eq("key", "homepage").single();
  const old = (row?.value as { hero_video_path?: string | null } | null)?.hero_video_path;
  const { error } = await supabase.from("website_settings").update({ value: { ...(row?.value as Record<string, Json>), hero_video_path: path } }).eq("key", "homepage");
  if (error) return bad("Could not save. Please try again.");
  if (old && old !== path) await bucket.remove([old]);
  revalidatePath("/", "layout");
  return ok("Homepage video updated.");
}

export async function clearBrandImage(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("settings.manage");
  const slot = slotSchema.safeParse(fd.get("slot"));
  if (!slot.success) return fail("Invalid request.");
  const { key, field } = SLOTS[slot.data];
  const supabase = await createSupabaseServerClient();
  const { data: row } = await supabase.from("website_settings").select("value").eq("key", key).single();
  const { error } = await supabase.from("website_settings").update({ value: { ...(row?.value as Record<string, Json>), [field]: null } }).eq("key", key);
  if (error) return dbError(error);
  revalidatePath("/", "layout");
  revalidatePath("/manifest.webmanifest");
  return ok(slot.data === "heroVideo" ? "Video removed." : "Image removed.");
}

// ---------------------------------------------------------------- bank accounts (Super Admin)
const bankSchema = z.object({
  id: z.union([z.literal(""), z.guid()]),
  bank_name: z.string().trim().min(2).max(80),
  account_holder: z.string().trim().min(2).max(120),
  account_number: z.string().trim().regex(/^[0-9 -]{6,30}$/, "Account number: 6–30 digits"),
  branch: z.string().trim().max(80),
  instructions_en: z.string().trim().max(1000),
  instructions_am: z.string().trim().max(1000),
  sort_order: z.coerce.number().int().min(0).max(100),
  is_active: z.literal("on").optional(),
});

export async function saveBankAccount(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("bank_accounts.manage");
  const parsed = bankSchema.safeParse(formObject(fd));
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the bank details.");
  const { id, is_active, branch, ...rest } = parsed.data;
  const row = { ...rest, branch: branch || null, is_active: is_active === "on" };
  const supabase = await createSupabaseServerClient();
  const { error } = id ? await supabase.from("bank_accounts").update(row).eq("id", id) : await supabase.from("bank_accounts").insert(row);
  if (error) return dbError(error);
  if (!row.is_active) {
    const { count } = await supabase.from("bank_accounts").select("id", { count: "exact", head: true }).eq("is_active", true);
    if (!count) return ok("Saved — WARNING: no active bank account, customers cannot check out until one is active.");
  }
  revalidatePath("/admin/settings");
  return ok("Bank account saved. New orders use it; existing orders keep the details they were placed with.");
}

// ---------------------------------------------------------------- delivery zones
const zoneSchema = z.object({
  id: z.union([z.literal(""), z.guid()]),
  name_en: z.string().trim().min(2).max(80),
  name_am: z.string().trim().min(1).max(80),
  fee_etb: z.coerce.number().min(0).max(100000),
  estimated_days: z.string().trim().max(40),
  sort_order: z.coerce.number().int().min(0).max(100000),
  is_active: z.literal("on").optional(),
});

export async function saveDeliveryZone(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("settings.manage");
  const parsed = zoneSchema.safeParse(formObject(fd));
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the delivery zone.");
  const { id, is_active, estimated_days, ...rest } = parsed.data;
  const row = { ...rest, estimated_days: estimated_days || null, is_active: is_active === "on" };
  const supabase = await createSupabaseServerClient();
  const { error } = id ? await supabase.from("delivery_zones").update(row).eq("id", id) : await supabase.from("delivery_zones").insert(row);
  if (error) return dbError(error);
  revalidatePath("/admin/settings");
  return ok("Delivery zone saved.");
}
