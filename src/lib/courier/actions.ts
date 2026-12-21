"use server";
import { getAppT } from "@/lib/i18n/app-lang";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireEdit } from "@/lib/auth/guards";
import { dbError, fail, formObject, ok, type ActionResult } from "@/lib/admin/result";
import { rateLimitAll } from "@/lib/security/rate-limit";
import { dispatchSoon } from "@/lib/telegram/dispatch";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/** Courier app: only the courier's own deliveries (checked again in the database). */
const orderId = z.object({ orderId: z.guid() });

export async function pickUp(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("deliveries.own");
  const v = orderId.safeParse(formObject(fd));
  if (!v.success) return fail("Invalid request.");
  const { error } = await (await createSupabaseServerClient()).rpc("courier_pick_up", { p_order_id: v.data.orderId });
  if (error) {
    if (error.message === "shop_items_not_collected") return fail("Collect the items from every shop first — each shop enters your code.");
    return error.message === "invalid_transition" ? fail("This order cannot be picked up now (ask the office).") : dbError(error);
  }
  dispatchSoon(); // customer: "on its way" (with the delivery code); office: Telegram
  revalidatePath("/courier");
  return ok("Picked up — the customer has been told it is on its way.");
}

export async function deliver(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requireEdit("deliveries.own");
  const v = z.object({ orderId: z.guid(), code: z.string().trim().regex(/^\d{4}$/, "Enter the customer's 4-digit code.") }).safeParse(formObject(fd));
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Invalid request.");
  if (!(await rateLimitAll([[`deliver:${ctx.userId}`, 30, 3600]]))) return fail("Too many tries. Please wait a while.");
  const { data, error } = await (await createSupabaseServerClient()).rpc("courier_deliver", { p_order_id: v.data.orderId, p_code: v.data.code });
  if (error) {
    if (error.message === "delivery_locked") return fail("Too many wrong codes — this delivery is locked. Call the office.");
    if (error.message === "invalid_transition") return fail("Mark the order as picked up first.");
    return dbError(error);
  }
  dispatchSoon();
  revalidatePath("/courier");
  return data === true ? ok("Delivered. Thank you!") : fail("That code is not right. Ask the customer to check their order page or email.");
}

/** Take an open delivery for one of my cities (first courier wins). */
export async function takeDelivery(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requireEdit("deliveries.own");
  const v = orderId.safeParse(formObject(fd));
  if (!v.success) return fail("Invalid request.");
  if (!(await rateLimitAll([[`take:${ctx.userId}`, 30, 3600]]))) return fail("Too many tries. Please wait a while.");
  const { error } = await (await createSupabaseServerClient()).rpc("courier_take", { p_order_id: v.data.orderId });
  if (error) return error.message === "invalid_transition" ? fail("Another courier already took this delivery.") : dbError(error);
  dispatchSoon();
  revalidatePath("/courier", "layout");
  // Home with ?go=1 opens Google Maps to the shop straight away (when the shop's location is known).
  redirect("/courier?go=1");
}

/** Partner shop order: the courier enters the PIN the shop shows them (the shop enters the courier's PIN too). */
export async function handOffToShop(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requireEdit("deliveries.own");
  const v = z.object({ orderId: z.guid(), code: z.string().trim().regex(/^\d{4}$/, "Enter the shop's 4-digit PIN.") }).safeParse(formObject(fd));
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Invalid request.");
  if (!(await rateLimitAll([[`deliver:${ctx.userId}`, 30, 3600]]))) return fail("Too many tries. Please wait a while.");
  const { data, error } = await (await createSupabaseServerClient()).rpc("courier_handoff", { p_order_id: v.data.orderId, p_shop_code: v.data.code });
  if (error) {
    if (error.message === "handoff_locked") return fail("Too many wrong PINs — this hand-over is locked. Call the office.");
    if (error.message === "invalid_transition") return fail("Mark the order as picked up first.");
    return dbError(error);
  }
  dispatchSoon();
  revalidatePath("/courier");
  return data === true ? ok("Shop PIN checked. Handed over once the shop has entered your PIN.") : fail("That PIN is not right. Ask the shop to check the Abiye Business app.");
}

export async function couldNotDeliver(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("deliveries.own");
  const v = z.object({ orderId: z.guid(), reason: z.string().trim().min(3, "Say what happened (at least 3 characters).").max(300) }).safeParse(formObject(fd));
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Invalid request.");
  const { error } = await (await createSupabaseServerClient()).rpc("courier_fail", { p_order_id: v.data.orderId, p_reason: v.data.reason });
  if (error) return error.message === "invalid_transition" ? fail("Only an order on its way can be marked as not delivered.") : dbError(error);
  dispatchSoon();
  revalidatePath("/courier");
  return ok("Recorded — the office has been told and will arrange the next step.");
}

/** Off duty (no Telegram alert). Going on duty is startWork (with the phone's location). */
export async function setDuty(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("deliveries.own");
  if (fd.get("on") === "true") return fail("Allow this phone's location to start work. Turn on location and try again.");
  const { error } = await (await createSupabaseServerClient()).rpc("courier_set_duty", { p_on: false });
  if (error) return dbError(error);
  revalidatePath("/courier", "layout");
  return ok("You are off duty.");
}

/** Start work with this phone's location: the courier is rung for deliveries from shops near them. */
export async function startWork(input: { lat: number; lng: number; accuracy?: number; device: string }): Promise<ActionResult> {
  const ctx = await requireEdit("deliveries.own");
  const v = z.object({
    lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), accuracy: z.number().min(0).max(100000).optional(),
    device: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
  }).safeParse(input);
  if (!v.success) return fail("Allow this phone's location to start work. Turn on location and try again.");
  if (!(await rateLimitAll([[`courier-duty:${ctx.userId}`, 30, 3600]]))) return fail("Too many tries. Wait a few minutes and try again.");
  const { error } = await (await createSupabaseServerClient()).rpc("courier_start_work", {
    p_lat: v.data.lat, p_lng: v.data.lng, p_accuracy: v.data.accuracy === undefined ? 0 : Math.round(v.data.accuracy), p_device: v.data.device,
  });
  if (error) {
    if (error.message === "no_vehicle") return fail("You need a vehicle before you can start work. Ask the office to give you one (a bicycle is enough).");
    if (error.message.startsWith("identity_required")) return fail("Verify your identity to go on duty and take deliveries.");
    return dbError(error);
  }
  revalidatePath("/courier", "layout");
  return ok("You are on duty.");
}

/** The courier keeps their phone up to date (vehicle and documents are set by the office). */
export async function updateMyDetails(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("deliveries.own");
  const v = z.object({ phone: z.string().trim().regex(/^(\+251|0)?[79]\d{8}$/, "Enter an Ethiopian mobile number (e.g. 0911223344).") }).safeParse(formObject(fd));
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Check your phone number.");
  const { error } = await (await createSupabaseServerClient()).rpc("courier_update_details", { p_phone: `+251${v.data.phone.replace(/^(\+251|0)/, "")}` });
  if (error) return dbError(error);
  revalidatePath("/courier", "layout");
  return ok("Details saved.");
}

/** The courier's own bank account for payments (the office sees that the courier changed it). */
export async function saveMyBank(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requireEdit("deliveries.own");
  const v = z.object({
    bank_name: z.string().trim().min(2, "Bank: at least 2 characters.").max(80),
    account_holder: z.string().trim().min(2, "Account name: at least 2 characters.").max(120),
    account_number: z.string().trim().regex(/^[0-9][0-9 -]{4,32}[0-9]$/, "Account number: digits only (spaces or dashes allowed)."),
  }).safeParse(formObject(fd));
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Check the bank details.");
  if (!(await rateLimitAll([[`courier-bank:${ctx.userId}`, 5, 3600]]))) return fail("Too many changes. Please wait a while.");
  const { data, error } = await (await createSupabaseServerClient()).rpc("courier_set_bank", {
    p_bank_name: v.data.bank_name, p_account_holder: v.data.account_holder, p_account_number: v.data.account_number,
  });
  if (error) {
    if (error.message === "bank_locked") return fail("Your bank account is locked. Send a change request to the office instead.");
    return error.message === "invalid_request" ? fail("Check the bank details.") : dbError(error);
  }
  revalidatePath("/courier", "layout");
  const b = data as { bank_name: string; account_ending: string };
  return ok((await getAppT())("Bank account saved — payments go to {bank} ending {ending}. It is now locked; to change it later, send a request.", { bank: b.bank_name, ending: b.account_ending }));
}

/** Decline an assigned delivery before pickup: back to the office; you are set off duty (turn it on again when ready). */
export async function declineDelivery(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("deliveries.own");
  const v = z.object({ orderId: z.guid(), reason: z.string().trim().min(3, "Say why (at least 3 characters).").max(300) }).safeParse(formObject(fd));
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Invalid request.");
  const { error } = await (await createSupabaseServerClient()).rpc("courier_decline", { p_order_id: v.data.orderId, p_reason: v.data.reason });
  if (error) return error.message === "invalid_transition" ? fail("Already picked up — use “Couldn't deliver” instead.") : dbError(error);
  dispatchSoon();
  revalidatePath("/courier", "layout");
  return ok("Declined — the office has been told. You are now off duty; go on duty again when you are ready.");
}

export async function markNotificationsRead(): Promise<void> {
  await requireEdit("deliveries.own");
  await (await createSupabaseServerClient()).rpc("courier_mark_notifications_read");
}

/** Delete one of the courier's own notifications (swipe left or the bin button). */
export async function deleteNotification(id: number): Promise<boolean> {
  await requireEdit("deliveries.own");
  if (!Number.isSafeInteger(id) || id <= 0) return false;
  const { error } = await (await createSupabaseServerClient()).rpc("courier_delete_notification", { p_id: id });
  revalidatePath("/courier", "layout");
  return !error;
}

/** Delete all of the courier's own notifications. */
export async function clearNotifications(): Promise<boolean> {
  await requireEdit("deliveries.own");
  const { error } = await (await createSupabaseServerClient()).rpc("courier_clear_notifications");
  revalidatePath("/courier", "layout");
  return !error;
}

/** A ringing delivery offer: accept it (first answer wins) before the ring ends. */
export async function acceptOffer(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requireEdit("deliveries.own");
  const v = z.object({ offerId: z.guid() }).safeParse(formObject(fd));
  if (!v.success) return fail("Invalid request.");
  if (!(await rateLimitAll([[`offer:${ctx.userId}`, 60, 3600]]))) return fail("Too many tries. Please wait a while.");
  const { error } = await (await createSupabaseServerClient()).rpc("courier_offer_accept", { p_offer: v.data.offerId });
  if (error) return error.message === "offer_expired" ? fail("This offer has ended — it went to another courier.") : dbError(error);
  dispatchSoon();
  revalidatePath("/courier", "layout");
  redirect("/courier?go=1");
}

/** Decline a ringing offer; the next courier is rung straight away. */
export async function declineOffer(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requireEdit("deliveries.own");
  const v = z.object({ offerId: z.guid() }).safeParse(formObject(fd));
  if (!v.success) return fail("Invalid request.");
  if (!(await rateLimitAll([[`offer:${ctx.userId}`, 60, 3600]]))) return fail("Too many tries. Please wait a while.");
  const { error } = await (await createSupabaseServerClient()).rpc("courier_offer_decline", { p_offer: v.data.offerId });
  if (error) return error.message === "offer_expired" ? fail("This offer has ended — it went to another courier.") : dbError(error);
  dispatchSoon();
  revalidatePath("/courier", "layout");
  return ok("Declined.");
}
