"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireEdit } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { dispatchSoon } from "@/lib/telegram/dispatch";
import { ORDER_STATUSES } from "./order-flow";
import { dbError, fail, formObject, ok, type ActionResult } from "./result";

const guid = z.guid();
const note = z.string().trim().max(1000).optional().transform((v) => v || undefined);

export async function reviewPayment(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("payments.verify");
  const parsed = z
    .object({ submissionId: guid, decision: z.enum(["verified", "rejected"]), note, orderId: guid.optional() })
    .safeParse(formObject(fd));
  if (!parsed.success) return fail("Invalid request.");
  const { submissionId, decision, note: reason } = parsed.data;
  if (decision === "rejected" && !reason) return fail("Please enter the reason for rejecting this payment (the customer will see it).");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("admin_review_payment", { p_submission_id: submissionId, p_decision: decision, p_note: reason });
  if (error) return dbError(error);
  dispatchSoon();
  revalidatePath("/admin", "layout");
  if (decision === "verified") {
    // The order now goes to the shop(s) to accept; couriers are rung (database) once every shop has accepted.
    const { data: sub } = await supabase.from("payment_submissions")
      .select("order:orders(fulfillment_method, partner_shop_id, shops_accepted_at, courier:profiles!orders_courier_id_fkey(full_name))").eq("id", submissionId).maybeSingle();
    const o = sub?.order as { fulfillment_method?: string; partner_shop_id?: string | null; shops_accepted_at?: string | null; courier?: { full_name?: string } | null } | null;
    if (o && (o.fulfillment_method === "delivery" || o.partner_shop_id)) {
      return ok(o.courier?.full_name ? `Payment verified — courier ${o.courier.full_name} assigned.`
        : o.shops_accepted_at ? "Payment verified — couriers for the city are being rung."
          : "Payment verified — the order went to the shop to accept; couriers are rung once every shop accepts.");
    }
  }
  return ok(decision === "verified" ? "Payment verified — order confirmed." : "Payment rejected — the order was cancelled automatically (stock released).");
}

export async function updateOrderStatus(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("orders.manage", "orders.update_fulfillment");
  const parsed = z.object({ orderId: guid, status: z.enum(ORDER_STATUSES), note }).safeParse(formObject(fd));
  if (!parsed.success) return fail("Invalid request.");
  const { orderId, status, note: n } = parsed.data;
  if (status === "cancelled" && !n) return fail("Please enter the reason for cancelling.");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("admin_update_order_status", { p_order_id: orderId, p_status: status, p_note: n });
  if (error) return dbError(error);
  dispatchSoon(); // staff alert on cancellation + customer email for status changes
  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath("/admin/orders");
  return ok("Order status updated.");
}

/** Step 2: a staff member starts preparing the paid order. */
export async function startPreparing(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requireEdit("orders.manage", "orders.update_fulfillment");
  const parsed = z.object({ orderId: guid, staff: z.union([guid, z.literal("")]) }).safeParse(formObject(fd));
  if (!parsed.success) return fail("Invalid request.");
  const staff = parsed.data.staff || ctx.userId;
  const { error } = await (await createSupabaseServerClient()).rpc("admin_start_preparing", { p_order_id: parsed.data.orderId, p_staff: staff });
  if (error) {
    if (error.message === "invalid_assignee") return fail("Choose an active staff member (not a courier or partner shop).");
    if (error.message === "invalid_transition") return fail("Only a paid order waiting to be prepared can be started.");
    return dbError(error);
  }
  dispatchSoon();
  revalidatePath(`/admin/orders/${parsed.data.orderId}`);
  revalidatePath("/admin/orders");
  return ok("Preparing — the order is assigned.");
}

/** Step 3: packed. Delivery / partner shop: a courier is required (it rings in their app); our shop: ready for the customer. */
export async function markReady(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("orders.manage", "orders.update_fulfillment");
  const parsed = z.object({ orderId: guid, courier: z.union([guid, z.literal("")]).default("") }).safeParse(formObject(fd));
  if (!parsed.success) return fail("Invalid request.");
  const { error } = await (await createSupabaseServerClient()).rpc("admin_mark_ready", {
    p_order_id: parsed.data.orderId, p_courier: (parsed.data.courier || null) as unknown as string,
  });
  if (error) {
    if (error.message === "invalid_assignee") return fail("Choose an active courier.");
    if (error.message === "invalid_transition") return fail("Only an order being prepared can be marked ready.");
    return dbError(error);
  }
  dispatchSoon();
  revalidatePath(`/admin/orders/${parsed.data.orderId}`);
  revalidatePath("/admin/orders");
  return ok("Marked ready — for delivery orders the courier's app rings to pick it up.");
}

/** Money back on a paid order (Super Admin): full or partial; to the customer's balance at once, or paid outside (bank / cash). */
export async function refundOrder(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requireEdit("refunds.manage");
  if (ctx.role !== "super_admin") return fail("Only the Super Admin can refund.");
  const v = z.object({
    orderId: guid,
    amount: z.coerce.number().positive("Enter the amount to refund.").max(100_000_000),
    method: z.enum(["bank_transfer", "cash", "wallet", "other"], { message: "Choose how the money goes back." }),
    reason_kind: z.enum(["wrong_item", "damaged", "missing_item", "not_delivered", "late", "cancelled", "other"], { message: "Choose the reason." }),
    reason: z.string().trim().min(3, "Describe what happened (at least 3 characters).").max(500),
    reference: z.string().trim().max(80).default(""),
    shopPart: z.union([z.literal(""), guid]).default(""),
    shopAmount: z.union([z.literal(""), z.coerce.number().positive("Amount from the shop: more than 0.").max(100_000_000)]).default(""),
  }).safeParse(formObject(fd));
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Check the refund.");
  const d = v.data;
  if (d.shopPart && d.shopAmount === "") return fail("Enter how much to take back from the shop.");
  if (!d.shopPart && d.shopAmount !== "") return fail("Choose the shop to take the money back from.");
  const { data, error } = await (await createSupabaseServerClient()).rpc("admin_refund_order", {
    p_order_id: d.orderId, p_amount: Math.round(d.amount * 100) / 100, p_method: d.method, p_reason_kind: d.reason_kind, p_reason: d.reason,
    p_reference: d.reference || undefined,
    p_shop_part: d.shopPart || undefined,
    p_shop_amount: d.shopAmount === "" ? undefined : Math.round(Number(d.shopAmount) * 100) / 100,
  });
  if (error) {
    if (error.message === "invalid_amount") return fail("The amount must be more than 0 and not more than what is left to refund.");
    if (error.message === "wallet_limit") return fail("The customer's balance would go over the maximum — refund by bank or cash instead.");
    if (error.message === "invalid_request" && error.details === "shop amount") return fail("From the shop: not more than the refund or than what is left of the shop's share.");
    if (error.message === "invalid_request" && error.details === "shop part") return fail("That shop has not handed its items over yet — the shop's share can't be taken back.");
    if (error.message === "invalid_request") return fail("This order cannot be refunded (not paid, or no customer account for a balance refund).");
    return dbError(error);
  }
  dispatchSoon();
  revalidatePath(`/admin/orders/${d.orderId}`);
  const r = data as { fully_refunded: boolean; refunded_total_etb: number; shop_deduction_etb?: number | null };
  return ok(`Refund recorded${d.method === "wallet" ? " and added to the customer's balance" : ""} — the customer is emailed.${r.fully_refunded ? " The order is now fully refunded." : ""}${r.shop_deduction_etb ? ` ${r.shop_deduction_etb} ETB will be deducted from the shop's payout.` : ""}`);
}

/** Bonus (+) or deduction (−) for a courier or a partner shop, settled with their next payout (Super Admin). */
export async function adjustEarning(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requireEdit("refunds.manage");
  if (ctx.role !== "super_admin") return fail("Only the Super Admin can adjust earnings.");
  const v = z.object({
    party: z.enum(["courier", "partner"]), id: guid,
    sign: z.enum(["plus", "minus"]),
    amount: z.coerce.number().positive("Enter the amount.").max(100000),
    reason: z.string().trim().min(3, "Give a reason (at least 3 characters).").max(300),
    order_number: z.string().trim().max(40).regex(/^[A-Za-z0-9-]*$/, "Order number: letters, digits and - only").default(""),
  }).safeParse(formObject(fd));
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Check the adjustment.");
  const d = v.data;
  const amount = (d.sign === "minus" ? -1 : 1) * Math.round(d.amount * 100) / 100;
  const { error } = await (await createSupabaseServerClient()).rpc("admin_adjust_earning", {
    p_party: d.party, p_id: d.id, p_amount: amount, p_reason: d.reason, p_order_number: d.order_number || undefined,
  });
  if (error) return dbError(error);
  revalidatePath(d.party === "courier" ? `/admin/couriers/${d.id}` : `/admin/partners/${d.id}`);
  return ok(`${amount > 0 ? "Bonus" : "Deduction"} of ${Math.abs(amount)} ETB recorded — it is part of the next payment.`);
}

export async function assignOrder(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("orders.manage");
  const parsed = z.object({ orderId: guid, assignee: z.union([guid, z.literal("")]) }).safeParse(formObject(fd));
  if (!parsed.success) return fail("Invalid request.");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("admin_assign_order", {
    p_order_id: parsed.data.orderId,
    p_assignee: (parsed.data.assignee || null) as string,
  });
  if (error) return dbError(error);
  revalidatePath(`/admin/orders/${parsed.data.orderId}`);
  return ok(parsed.data.assignee ? "Order assigned." : "Assignment removed.");
}

/** Give a delivery order to a courier (or take it back). The customer gets a 4-digit delivery code. */
export async function assignCourier(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("orders.manage");
  const parsed = z.object({ orderId: guid, courier: z.union([guid, z.literal("")]) }).safeParse(formObject(fd));
  if (!parsed.success) return fail("Invalid request.");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("admin_assign_courier", {
    p_order_id: parsed.data.orderId,
    p_courier: (parsed.data.courier || null) as string,
  });
  if (error) {
    if (error.message === "invalid_assignee") return fail("Choose an active courier (Staff → permission set Courier).");
    if (error.message === "invalid_transition") return fail("Couriers can be assigned to paid delivery orders that are not finished (and not taken back while on the way).");
    return dbError(error);
  }
  dispatchSoon();
  revalidatePath(`/admin/orders/${parsed.data.orderId}`);
  return ok(parsed.data.courier ? "Courier assigned — the delivery is in their app." : "Courier removed.");
}

export async function addOrderNote(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("orders.manage", "orders.update_fulfillment");
  const parsed = z.object({ orderId: guid, body: z.string().trim().min(1).max(2000) }).safeParse(formObject(fd));
  if (!parsed.success) return fail("Write a note first (max 2000 characters).");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("order_notes").insert({ order_id: parsed.data.orderId, body: parsed.data.body });
  if (error) return dbError(error);
  revalidatePath(`/admin/orders/${parsed.data.orderId}`);
  return ok("Note added.");
}

/** Accept a shop's part for the shop (e.g. the shop phoned in). Engineering / managers only (orders.manage). */
export async function acceptPartForShop(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("orders.manage");
  const v = z.object({ partId: guid }).safeParse(formObject(fd));
  if (!v.success) return fail("Invalid request.");
  const { error } = await (await createSupabaseServerClient()).rpc("admin_part_accept", { p_part: v.data.partId });
  if (error) return error.message === "invalid_transition" ? fail("This shop's part cannot be accepted now (already accepted or cancelled).") : dbError(error);
  dispatchSoon();
  revalidatePath("/admin/orders", "layout");
  return ok("Accepted for the shop. Couriers are rung once every shop has accepted.");
}

/** Start ringing couriers again from the longest-idle one (after nobody accepted, or more couriers came on duty). */
export async function ringCouriersAgain(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("orders.manage");
  const v = z.object({ orderId: guid }).safeParse(formObject(fd));
  if (!v.success) return fail("Invalid request.");
  const { data, error } = await (await createSupabaseServerClient()).rpc("admin_ring_couriers", { p_order: v.data.orderId });
  if (error) {
    if (error.message === "shop_not_accepted") return fail("Not every shop has accepted yet — couriers are rung after that.");
    if (error.message === "invalid_transition") return fail("This order does not need a courier now (already assigned, cancelled or not paid).");
    return dbError(error);
  }
  dispatchSoon();
  revalidatePath("/admin/orders", "layout");
  return data ? ok("Ringing couriers again.") : fail("No courier is on duty for this city right now — the order is open for couriers to take.");
}

/** How long a courier's phone rings for an order, and how long shops have to accept. */
export async function saveOrderFlow(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("orders.manage");
  const v = z.object({ ringMinutes: z.coerce.number().int().min(1).max(30), acceptHours: z.coerce.number().int().min(1).max(72) }).safeParse(formObject(fd));
  if (!v.success) return fail("Ring time is 1–30 minutes; shop accept time is 1–72 hours.");
  const { error } = await (await createSupabaseServerClient()).rpc("admin_set_order_flow", { p_ring_minutes: v.data.ringMinutes, p_accept_hours: v.data.acceptHours });
  if (error) return dbError(error);
  revalidatePath("/admin", "layout");
  return ok("Saved.");
}

/** Which courier is rung first: couriers idle longer than N minutes (0 = off), then the nearest to the shop. */
export async function saveCourierDispatch(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("orders.manage");
  const v = z.object({ idleMinutes: z.coerce.number().int().min(0).max(600), freshMinutes: z.coerce.number().int().min(1).max(120),
    radiusKm: z.coerce.number().min(1).max(200) }).safeParse(formObject(fd));
  if (!v.success) return fail("Idle time is 0–600 minutes; a location counts for 1–120 minutes; the distance is 1–200 km.");
  const { error } = await (await createSupabaseServerClient()).rpc("admin_set_courier_dispatch", {
    p_idle_minutes: v.data.idleMinutes, p_fresh_minutes: v.data.freshMinutes, p_radius_km: v.data.radiusKm });
  if (error) return dbError(error);
  revalidatePath("/admin", "layout");
  return ok("Saved.");
}
