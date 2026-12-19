"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireEdit } from "@/lib/auth/guards";
import { dbError, fail, formObject, ok, type ActionResult } from "@/lib/admin/result";
import { rateLimitAll } from "@/lib/security/rate-limit";
import { dispatchSoon } from "@/lib/telegram/dispatch";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/** Abiye Business app: only the orders of the signed-in staff member's shop (checked again in the database). */
const pinForm = (what: string) => z.object({ orderId: z.guid(), code: z.string().trim().regex(/^\d{4}$/, `Enter the ${what}'s 4-digit PIN.`) });

/** The courier arrived: the shop enters the courier's PIN. */
export async function receiveFromCourier(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requireEdit("partner.own");
  const v = pinForm("courier").safeParse(formObject(fd));
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Invalid request.");
  if (!(await rateLimitAll([[`partner-pin:${ctx.userId}`, 40, 3600]]))) return fail("Too many tries. Please wait a while.");
  const { data, error } = await (await createSupabaseServerClient()).rpc("partner_receive", { p_order_id: v.data.orderId, p_courier_code: v.data.code });
  if (error) {
    if (error.message === "handoff_locked") return fail("Too many wrong PINs — this hand-over is locked. Call the Abiye office.");
    if (error.message === "invalid_transition") return fail("This order is not on its way to you now.");
    return dbError(error);
  }
  dispatchSoon();
  revalidatePath("/business", "layout");
  return data === true ? ok("Courier's PIN checked. The courier now enters your shop PIN.") : fail("That PIN is not right. Ask the courier to check their app.");
}

/** The customer came: the shop enters the customer's PIN → order completed. */
export async function handToCustomer(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requireEdit("partner.own");
  const v = pinForm("customer").safeParse(formObject(fd));
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Invalid request.");
  if (!(await rateLimitAll([[`partner-pin:${ctx.userId}`, 40, 3600]]))) return fail("Too many tries. Please wait a while.");
  const { data, error } = await (await createSupabaseServerClient()).rpc("partner_hand_over", { p_order_id: v.data.orderId, p_pin: v.data.code });
  if (error) {
    if (error.message === "delivery_locked") return fail("Too many wrong PINs — this order is locked. Call the Abiye office.");
    if (error.message === "invalid_transition") return fail("This order is not waiting at your shop.");
    return dbError(error);
  }
  dispatchSoon();
  revalidatePath("/business", "layout");
  return data === true ? ok("Handed over to the customer. Thank you!") : fail("That PIN is not right. Ask the customer to check their order page or email.");
}

/** Marketplace: the shop has packed its items of an order → the courier is told to come and collect them. */
export async function packShopPart(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requireEdit("partner.own");
  const v = z.object({ partId: z.guid() }).safeParse(formObject(fd));
  if (!v.success) return fail("Invalid request.");
  if (!(await rateLimitAll([[`merchant:${ctx.userId}`, 120, 3600]]))) return fail("Too many tries. Please wait a while.");
  const { error } = await (await createSupabaseServerClient()).rpc("merchant_part_ready", { p_part: v.data.partId });
  if (error) {
    if (error.message === "invalid_transition") return fail("This order cannot be packed now. Refresh the page.");
    if (error.message === "shop_not_accepted") return fail("Accept the order first.");
    return dbError(error);
  }
  dispatchSoon();
  revalidatePath("/business", "layout");
  return ok("Marked as packed. The courier will come with a 4-digit code.");
}

/** A new paid order: the shop accepts it (couriers are rung once every shop in the order has accepted). */
export async function acceptShopPart(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requireEdit("partner.own");
  const v = z.object({ partId: z.guid() }).safeParse(formObject(fd));
  if (!v.success) return fail("Invalid request.");
  if (!(await rateLimitAll([[`merchant:${ctx.userId}`, 120, 3600]]))) return fail("Too many tries. Please wait a while.");
  const { error } = await (await createSupabaseServerClient()).rpc("merchant_part_accept", { p_part: v.data.partId });
  if (error) {
    if (error.message === "invalid_transition") return fail("This order can no longer be accepted. Refresh the page.");
    return dbError(error);
  }
  dispatchSoon();
  revalidatePath("/business", "layout");
  return ok("Order accepted. Pack the items; an Abiye courier will be assigned.");
}

/** The shop cannot supply the order: a written reason is required; the whole order is cancelled for the customer. */
export async function cancelShopPart(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requireEdit("partner.own");
  const v = z.object({ partId: z.guid(), reason: z.string().trim().min(5, "Write the reason (at least 5 characters).").max(300, "The reason is too long (300 characters at most).") })
    .safeParse(formObject(fd));
  if (!v.success) return fail(v.error.issues[0]?.path[0] === "reason" ? v.error.issues[0].message : "Invalid request.");
  if (!(await rateLimitAll([[`merchant:${ctx.userId}`, 120, 3600]]))) return fail("Too many tries. Please wait a while.");
  const { error } = await (await createSupabaseServerClient()).rpc("merchant_part_cancel", { p_part: v.data.partId, p_reason: v.data.reason });
  if (error) {
    if (error.message === "invalid_transition") return fail("This order can no longer be cancelled. Refresh the page.");
    if (error.message === "invalid_reason") return fail("Write the reason (at least 5 characters).");
    return dbError(error);
  }
  dispatchSoon();
  revalidatePath("/business", "layout");
  return ok("Order cancelled. The customer and the Abiye team were told the reason.");
}

/** Marketplace: the courier came to collect; the shop enters the code shown in the courier's app. */
export async function handPartToCourier(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requireEdit("partner.own");
  const v = z.object({ partId: z.guid(), code: z.string().trim().regex(/^\d{4}$/, "Enter the courier's 4-digit code.") }).safeParse(formObject(fd));
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Invalid request.");
  if (!(await rateLimitAll([[`partner-pin:${ctx.userId}`, 40, 3600]]))) return fail("Too many tries. Please wait a while.");
  const { data, error } = await (await createSupabaseServerClient()).rpc("merchant_part_handover", { p_part: v.data.partId, p_code: v.data.code });
  if (error) {
    if (error.message === "handoff_locked") return fail("Too many wrong codes — this hand-over is locked. Call the Abiye office.");
    if (error.message === "courier_required") return fail("No courier is assigned yet. Wait for the Abiye courier.");
    if (error.message === "invalid_transition") return fail("This order is not waiting for a courier now. Refresh the page.");
    return dbError(error);
  }
  dispatchSoon();
  revalidatePath("/business", "layout");
  return data === true ? ok("Handed to the courier. Your payout is added when the customer receives the order.") : fail("That code is not right. Ask the courier to check their app.");
}

/** Collect at the shop: the customer came; the shop enters the customer's PIN → order completed. */
export async function handPartToCustomer(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requireEdit("partner.own");
  const v = z.object({ partId: z.guid(), code: z.string().trim().regex(/^\d{4}$/, "Enter the customer's 4-digit PIN.") }).safeParse(formObject(fd));
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Invalid request.");
  if (!(await rateLimitAll([[`partner-pin:${ctx.userId}`, 40, 3600]]))) return fail("Too many tries. Please wait a while.");
  const { data, error } = await (await createSupabaseServerClient()).rpc("merchant_part_collect", { p_part: v.data.partId, p_pin: v.data.code });
  if (error) {
    if (error.message === "delivery_locked") return fail("Too many wrong PINs — this order is locked. Call the Abiye office.");
    if (error.message === "invalid_transition") return fail("This order is not waiting for the customer now. Refresh the page.");
    return dbError(error);
  }
  dispatchSoon();
  revalidatePath("/business", "layout");
  return data === true ? ok("Handed over to the customer. Your payout is added to your earnings.") : fail("That PIN is not right. Ask the customer to check their order page or email.");
}
