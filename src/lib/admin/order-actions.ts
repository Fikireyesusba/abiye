"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { dispatchSoon } from "@/lib/telegram/dispatch";
import { ORDER_STATUSES } from "./order-flow";
import { dbError, fail, formObject, ok, type ActionResult } from "./result";

const guid = z.guid();
const note = z.string().trim().max(1000).optional().transform((v) => v || undefined);

export async function reviewPayment(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requirePermission("payments.verify");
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
    // Delivery / partner-shop orders get a courier automatically when the payment is verified (database trigger).
    const { data: sub } = await supabase.from("payment_submissions")
      .select("order:orders(fulfillment_method, partner_shop_id, city, courier:profiles!orders_courier_id_fkey(full_name))").eq("id", submissionId).maybeSingle();
    const o = sub?.order as { fulfillment_method?: string; partner_shop_id?: string | null; city?: string | null; courier?: { full_name?: string } | null } | null;
    if (o && (o.fulfillment_method === "delivery" || o.partner_shop_id)) {
      return ok(o.courier?.full_name
        ? `Payment verified — courier ${o.courier.full_name} assigned automatically.`
        : `Payment verified — no courier on duty for ${o.city ?? "that city"} right now: the order is open in the courier app (couriers for that city can take it) and under Couriers & delivery → Dispatch.`);
    }
  }
  return ok(decision === "verified" ? "Payment verified — order confirmed." : "Payment rejected — the order was cancelled automatically (stock released; printing documents deleted from storage, kept in Telegram).");
}

export async function updateOrderStatus(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requirePermission("orders.manage", "orders.update_fulfillment");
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
  const ctx = await requirePermission("orders.manage", "orders.update_fulfillment");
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
  await requirePermission("orders.manage", "orders.update_fulfillment");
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

export async function assignOrder(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requirePermission("orders.manage");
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
  await requirePermission("orders.manage");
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
  await requirePermission("orders.manage", "orders.update_fulfillment");
  const parsed = z.object({ orderId: guid, body: z.string().trim().min(1).max(2000) }).safeParse(formObject(fd));
  if (!parsed.success) return fail("Write a note first (max 2000 characters).");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("order_notes").insert({ order_id: parsed.data.orderId, body: parsed.data.body });
  if (error) return dbError(error);
  revalidatePath(`/admin/orders/${parsed.data.orderId}`);
  return ok("Note added.");
}
