"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/lib/auth/guards";
import { rateLimitAll } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { dbError, fail, formObject, ok, type ActionResult } from "./result";

/** Billing (billing.manage): the shop's monthly price for each extra user licence. Empty = not set yet (no charge). */
export async function setLicencePrice(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requirePermission("billing.manage");
  const v = z.object({ shopId: z.guid(), price: z.union([z.literal(""), z.coerce.number().min(0, "Price: 0 or more.").max(100000)]) }).safeParse(formObject(fd));
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Invalid price.");
  if (!(await rateLimitAll([[`billing:${ctx.userId}`, 60, 3600]]))) return fail("Too many actions. Please wait a while.");
  const price = v.data.price === "" ? null : Math.round(v.data.price * 100) / 100;
  const { error } = await (await createSupabaseServerClient()).rpc("admin_set_licence_price", { p_shop: v.data.shopId, p_price: price as number });
  if (error) return dbError(error);
  revalidatePath("/admin/billing", "layout");
  return ok(price === null ? "Licence price cleared — extra users are not charged." : `Licence price saved: ${price} ETB per extra user per month.`);
}

/** Bill a finished month now (normally the daily job does it on the 1st). */
export async function billShopMonth(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requirePermission("billing.manage");
  const v = z.object({ shopId: z.guid(), month: z.string().regex(/^\d{4}-\d{2}$/) }).safeParse(formObject(fd));
  if (!v.success) return fail("Invalid request.");
  if (!(await rateLimitAll([[`billing:${ctx.userId}`, 60, 3600]]))) return fail("Too many actions. Please wait a while.");
  const { data, error } = await (await createSupabaseServerClient()).rpc("admin_bill_shop_month", { p_shop: v.data.shopId, p_month: `${v.data.month}-01` });
  if (error) return error.details === "month not finished" ? fail("This month is not finished yet.") : dbError(error);
  revalidatePath("/admin/billing", "layout");
  return ok(Number(data) > 0 ? `Billed ${Number(data)} ETB — taken from the shop's next payment.` : "Nothing to bill (already billed, or no extra users / no price).");
}
