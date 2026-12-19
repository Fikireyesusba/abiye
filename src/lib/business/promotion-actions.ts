"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireEdit } from "@/lib/auth/guards";
import { dbError, fail, formObject, ok, type ActionResult } from "@/lib/admin/result";
import { fromZoneInput } from "@/lib/datetime";
import { rateLimitAll } from "@/lib/security/rate-limit";
import { dispatchSoon } from "@/lib/telegram/dispatch";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Abiye Business → My products → Promotions (shop owner only; checked again in the database).
 * A code for the shop's own products waits for Abiye's approval; the discount comes off the shop's share.
 */
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const schema = z.object({
  id: z.union([z.literal(""), z.guid()]).transform((v) => v || null),
  title: z.string().trim().min(3, "Title: at least 3 letters.").max(80),
  code: z.string().trim().regex(/^[A-Za-z0-9_-]{3,30}$/, "Code: 3–30 letters, digits, - or _").transform((v) => v.toUpperCase()),
  discount_type: z.enum(["percent", "fixed"]),
  discount_value: z.coerce.number().positive("Enter the discount.").max(1_000_000),
  product_id: z.union([z.literal(""), z.guid()]).transform((v) => v || null),
  min_order_etb: z.union([z.literal(""), z.coerce.number().min(0).max(10_000_000)]).transform((v) => (v === "" ? 0 : v)),
  starts_on: z.union([z.literal(""), date]),
  ends_on: date,
  max_redemptions: z.union([z.literal(""), z.coerce.number().int().min(1).max(100_000)]).transform((v) => (v === "" ? null : v)),
}).superRefine((v, ctx) => {
  if (v.discount_type === "percent" && v.discount_value > 90) ctx.addIssue({ code: "custom", path: ["discount_value"], message: "A percentage discount can be at most 90%." });
  if (v.starts_on && v.starts_on > v.ends_on) ctx.addIssue({ code: "custom", path: ["ends_on"], message: "The end date must be after the start date." });
});

function promoError(error: { message?: string; details?: string | null; code?: string }): ActionResult {
  if (error.message === "forbidden") return fail("Only the shop owner can create promotions.");
  if (error.message === "invalid_request" && error.details === "dates") return fail("Check the dates: the end must be in the future (at most one year).");
  return dbError(error);
}

export async function saveShopPromotion(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requireEdit("partner.own");
  if (!(await rateLimitAll([[`shop-promo:${ctx.userId}`, 30, 3600]]))) return fail("Too many requests. Try again later.");
  const parsed = schema.safeParse(formObject(fd));
  if (!parsed.success) return fail(parsed.error.issues.find((i) => i.code === "custom" || i.message.includes(":") || i.message.startsWith("Enter"))?.message ?? "Please check the highlighted values.");
  const v = parsed.data;
  const { error } = await (await createSupabaseServerClient()).rpc("merchant_save_promotion", {
    p_id: v.id ?? undefined, p_title: v.title, p_code: v.code, p_type: v.discount_type, p_value: v.discount_value,
    p_product: v.product_id ?? undefined, p_min: v.min_order_etb,
    p_starts: (v.starts_on && fromZoneInput(`${v.starts_on}T00:00`)) || undefined,
    p_ends: fromZoneInput(`${v.ends_on}T23:59`) ?? "",
    p_max: v.max_redemptions ?? undefined,
  });
  if (error) return promoError(error);
  dispatchSoon();
  revalidatePath("/business/products/promotions");
  return ok("Sent to Abiye for approval. The code works once it is approved.");
}

export async function endShopPromotion(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requireEdit("partner.own");
  if (!(await rateLimitAll([[`shop-promo:${ctx.userId}`, 30, 3600]]))) return fail("Too many requests. Try again later.");
  const id = z.guid().safeParse(fd.get("id"));
  if (!id.success) return fail("Invalid request.");
  const { data, error } = await (await createSupabaseServerClient()).rpc("merchant_end_promotion", { p_id: id.data });
  if (error) return promoError(error);
  dispatchSoon();
  revalidatePath("/business/products/promotions");
  return ok(data === "withdrawn" ? "Promotion withdrawn." : "Promotion ended — the code no longer works.");
}
