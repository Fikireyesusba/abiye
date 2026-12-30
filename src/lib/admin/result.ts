import { toAppError } from "@/lib/errors";

/** Uniform result for admin server actions (rendered by <ActionMessage/>). */
export type ActionResult = { ok: true; message?: string; at?: number } | { ok: false; error: string; at?: number };

export const ok = (message?: string): ActionResult => ({ ok: true, message, at: Date.now() });
export const fail = (error: string): ActionResult => ({ ok: false, error, at: Date.now() });

/** Human-readable admin error from a Postgres/PostgREST error. Never leaks SQL details. */
export function dbError(error: { code?: string; message?: string; details?: string | null } | null): ActionResult {
  if (!error) return fail("Unknown error");
  if (error.code === "23505") return fail("That value is already used (must be unique).");
  if (error.code === "23503") return fail("This item is referenced by other records and cannot be removed. Archive or deactivate it instead.");
  if (error.code === "23514") return fail("A value is outside the allowed range or format.");
  if (error.code === "42501") return fail("You do not have permission to do that.");
  const app = toAppError(error);
  if (app.code !== "unexpected") return fail(ADMIN_MESSAGES[app.code] ?? app.code.replaceAll("_", " "));
  console.error("[admin] db error:", error.code, error.message);
  return fail("Something went wrong. Please try again.");
}

const ADMIN_MESSAGES: Record<string, string> = {
  forbidden: "You do not have permission to do that.",
  chat_archived: "This conversation is archived.",
  chat_name_taken: "A channel with this name already exists. Choose another name.",
  email_taken: "Another account already uses this email.",
  account_delete_blocked: "The account cannot be deleted yet: finish open orders, deliveries or payouts first.",
  feedback_not_allowed: "Feedback can be sent once the order is completed.",
  feedback_closed: "Feedback can be changed for 7 days only.",
  promo_code_taken: "That promo code is already used. Choose another code.",
  promo_locked: "An approved promotion cannot be changed. End it and create a new one.",
  identity_required: "The identity is not verified yet (selfie and ID document).",
  identity_pending: "An identity check is already waiting for review.",
  identity_verified: "The identity is already verified.",
  rate_limited: "Too many tries. Please wait 15 minutes.",
  online_payment_off: "Online payment is switched off.",
  sms_off: "SMS verification is switched off.",
  sms_daily_limit: "The daily SMS limit is reached.",
  weak_pin: "Use 4–6 digits that are not all the same or in a row (like 1234).",
  pin_not_set: "Set a screen-lock PIN in My account first.",
  location_required: "The courier must start work from the courier app with their phone's location on.",
  no_vehicle: "This courier has no vehicle. Give them one (a bicycle is enough) under Users → Couriers → the courier → Vehicle.",
  screen_locked: "Your screen is locked. Unlock it with your PIN first.",
  not_found: "Not found (or not visible to your role).",
  invalid_transition: "That status change is not allowed from the current status.",
  shop_not_accepted: "The shop has not accepted this order yet.",
  offer_expired: "This delivery offer has ended.",
  note_required: "Please enter a reason.",
  id_number_required: "Enter the Fayda number or the passport number.",
  permission_audience: "Couriers and shop users only get courier / shop permissions, and staff only staff permissions.",
  product_house_only: "Staff change only Abiye shop products. Partner shops change their own products in the Business app (changes come to Product approvals).",
  queue_not_member: "You are not in a ticket queue yet. Ask a Super Admin to add you (Ticket queues → Queue members).",
  queue_no_access: "This person cannot work tickets of that level. Give them the queue permission first (Permissions).",
  already_reviewed: "This payment was already reviewed.",
  bank_locked: "The bank account is locked. A change needs a request approved by the Abiye finance office.",
  request_open: "There is already a request like this waiting.",
  application_exists: "This phone number already has an open application.",
  insufficient_stock: "Not enough stock for that adjustment.",
  cannot_modify_self: "You cannot change your own role or status.",
  last_super_admin: "At least one active Super Admin is required.",
  invalid_parent_category: "The parent must be a top-level category in the same department.",
  service_unavailable: "This service is paused (Admin → Manage services).",
  product_unavailable: "A product is no longer available.",
  invalid_quantity: "Check the quantities (1–1000).",
  invalid_amount: "Check the amount (the discount must be lower than the total).",
  invalid_reason: "Please give a reason (5–300 characters).",
  promo_in_use: "This promotion was used (or an order waiting for payment has it). Revoke it instead — it stays in the records.",
  staff_required: "Choose who prepares this order first.",
  courier_required: "Assign a courier before marking the order ready — delivery and partner-shop orders always go with a courier.",
  order_not_ready: "The order is not packed yet.",
  shop_items_not_collected: "Not every marketplace shop has handed its items to the courier yet.",
  marketplace_delivery_only: "Items from marketplace shops need home delivery or a partner pickup point.",
  phone_taken: "This phone number is already used by another customer account.",
  invalid_manager: "Choose a manager with the Manager or Super Admin permission set (not the person themselves).",
  not_their_manager: "Only the person's manager (or a Super Admin) can ask for access for them.",
  has_orders: "This account has orders or deliveries, so it cannot be deleted (the history must be kept). Deactivate it instead.",
  user_not_found: "Account not found.",
  promo_has_customers: "This code is given to customers. Remove it from each customer first.",
};

/** FormData → plain object of strings (files excluded). */

export function formObject(fd: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of fd.entries()) if (typeof v === "string") out[k] = v;
  // The website is English only: an Amharic field (…_am) the form no longer shows gets the English text.
  for (const k of Object.keys(out)) {
    if (!k.endsWith("_en")) continue;
    const am = `${k.slice(0, -3)}_am`;
    if (!out[am]?.trim()) out[am] = out[k];
  }
  return out;
}
