import type { OrderBreakdown } from "@/lib/orders/breakdown";
import { surfaceUrl } from "@/lib/security/hosts";
/**
 * Telegram message builders (parse_mode = HTML). Every value that can come from
 * a customer is escaped: Telegram's HTML mode would otherwise let a crafted
 * name or note inject links/formatting into the staff chat.
 */
import { actionLabel, entityLabel } from "@/lib/admin/activity";
import { APP_TIME_LABEL, formatDateTime, formatDatesIn } from "@/lib/datetime";
import { QUEUE_SHORT } from "@/lib/tickets/queues";
import { ALERTS } from "@/lib/monitoring/alerts";
import { detailLabel, idLabel, type AlertItem } from "@/lib/monitoring/metrics";
export function esc(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Queue name for a ticket level (L1–L3, HR, Finance); older payloads carry only the number. */
const queue = (level: unknown, name?: unknown) => String(name ?? QUEUE_SHORT[Number(level)] ?? `L${String(level ?? "")}`);
const etb = (n: unknown) => `${Number(n ?? 0).toLocaleString("en-US", { maximumFractionDigits: 2 })} ETB`;
const phone = (p: unknown) => {
  const s = String(p ?? "");
  return /^\+251\d{9}$/.test(s) ? `+251 ${s.slice(4, 6)} ${s.slice(6, 9)} ${s.slice(9)}` : s;
};
const line = (label: string, value: unknown) => `${label}: ${esc(typeof value === "string" ? formatDatesIn(value) : value)}`;

export interface OutboxRow {
  id: number;
  event_type: string;
  payload: Record<string, unknown>;
  attachment_bucket: string | null;
  attachment_path: string | null;
}

export interface BuiltMessage {
  text: string;
  /** Private receipt to attach (bucket/path), if any. */
  attachment: { bucket: string; path: string } | null;
}

/** Build the staff message for an outbox row. `appUrl` is used for admin deep links. */
/** Operations group alerts (0139). */
export const FINANCE_EVENTS = new Set(["new_order", "payment_resubmitted"]);
export const OPS_EVENTS = new Set(["ops_shop_overdue", "ops_shop_cancelled", "ops_no_courier", "operations_test"]);

export function buildMessage(row: OutboxRow, appUrl: string): BuiltMessage {
  const msg = buildBody(row, appUrl);
  const [service, event] = describe(row);
  const p = row.payload ?? {};
  // People are named by User ID only: drop name / phone / email lines (security alerts keep the email
  // that was tried when it is not one of our accounts — it is what can be blocked).
  const known = typeof p.user_id === "string" && /^[1-9][0-9]{5}$/.test(p.user_id);
  // Operations alerts keep the customer's name and phone: the team calls the customer (owner's decision, 0139).
  // Finance (manual payment to check) keeps them too: the owner asked for the customer's details there (0141).
  const ops = OPS_EVENTS.has(row.event_type) || FINANCE_EVENTS.has(row.event_type);
  let text = msg.text
    .split("\n")
    .filter((l) => ops || (!/^(Customer|Phone|To|Account|Name|Customer name)( [^:]*)?: /.test(l) && !(known && /^Email: /.test(l))))
    .filter((l) => !(p.by_user_id && /^(By|Approved by|Rejected by|Decided by|Handled by|Verified by): /.test(l)))
    .join("\n");
  // Every message: title, then service · type, who it is about (User ID) and who acted.
  const head = [
    `<i>Service: ${esc(service)} · Type: ${esc(event)}</i>`,
    ...(known ? [line("User ID", p.user_id)] : []),
    ...(typeof p.by_user_id === "string" && p.by_user_id ? [line("Action by User ID", p.by_user_id)] : []),
  ].join("\n");
  const nl = text.indexOf("\n");
  text = nl < 0 ? `${text}\n${head}` : `${text.slice(0, nl)}\n${head}${text.slice(nl)}`;
  // …and what to do next, before the admin link.
  const tip = suggestedAction(row);
  if (tip) {
    const link = text.lastIndexOf("\n\n<a href=");
    const add = `\n\n👉 <b>Suggested action:</b> ${esc(tip)}`;
    text = link < 0 ? text + add : `${text.slice(0, link)}${add}${text.slice(link)}`;
  }
  return { ...msg, text };
}

/** The next step for staff, per alert type. */
export function suggestedAction(row: OutboxRow): string | null {
  const p = row.payload ?? {};
  switch (row.event_type) {
    case "new_order":
    case "payment_resubmitted":
      return "Find this amount and reference in the bank statement, then Verify or Reject the payment under Payments.";
    case "online_payment_review":
      return "Check the payment with the provider; the order was not marked paid. Refund the customer or contact them.";
    case "payment_verified":
    case "wallet_order_paid":
      return "Prepare the order (pack it), then mark it Ready for pickup / Out for delivery.";
    case "wallet_topup":
      return "Find this amount and reference in the bank statement, then Approve or Reject the top-up under Wallet.";
    case "topup_verified":
      return "Nothing to do — the balance was credited and the customer was told.";
    case "topup_rejected":
      return "Nothing to do — the customer was told the reason. If the money arrives later, ask them to send a new top-up.";
    case "receipt_record":
      return "Keep this receipt for your accounting.";
    case "low_stock":
      return "Reorder this product, then add the new stock under Inventory.";
    case "out_of_stock":
      return "Restock as soon as possible — customers cannot buy it now (they can ask to be told when it is back).";
    case "security_event":
      if (p.kind === "admin_login_success") return "If this was not one of your staff, reset their password and two-step login under Staff right away.";
      if (p.kind === "rate_limited") return "Watch for repeats; block the email under Security if it continues.";
      if (p.kind === "login_blocked" || p.kind === "signup_blocked") return "Nothing to do — the email is already blocked.";
      if (p.kind === "upload_blocked") return "The file was deleted. Check this customer under Security; block the email if it happens again or looks deliberate.";
      if (p.kind === "scan_unavailable") return "Customers cannot upload files right now. Check CLOUDMERSIVE_API_KEY in Vercel and your Cloudmersive plan (monthly limit).";
      return "If you do not recognise this, block the email under Security; otherwise no action is needed.";
    case "security_alert":
      return "Open Security → Active alerts: block the email if it looks malicious, or mark it reviewed.";
    case "account_locked":
      return "If the owner calls, check who they are, then unlock under Security → Locked accounts (or they use “Forgot password”). Repeated locks: block the email.";
    case "admin_action":
      return "Nothing to do if this change was expected; otherwise check it in the Activity log.";
    case "promotion_alert":
      if (p.change === "used") return "Nothing to do — keep this for any complaint (the Promotions Excel lists every use).";
      if (p.change === "revoked" || p.change === "deleted" || p.change === "removed") return "Nothing to do if this was expected; otherwise ask the staff member why (Activity log).";
      return "If you did not expect this promotion change, revoke the promotion under Promotions and check the Activity log.";
    case "account_pending":
      return "Check the details under Account approvals, then approve or reject (with a reason).";
    case "delivery_update":
      if (p.step === "failed") return "Call the customer, then re-assign the courier (or arrange pickup) on the order.";
      if (p.step === "declined") return "Give the order to another courier under Couriers & delivery → Dispatch.";
      if (p.step === "open") return "Nothing to do if couriers will come on duty for this city; otherwise assign one under Couriers & delivery → Dispatch.";
      if (p.step === "cancelled") return "Make sure the parcel comes back from the courier / partner shop, and refund the customer if they paid.";
      if (p.step === "handoff_locked") return "Call the courier and the shop; re-assign the same courier on the order to unlock the hand-over.";
      if (p.step === "code_locked") return "Call the customer and the courier; re-assign the courier on the order to unlock the code.";
      return "Nothing to do — the customer sees the progress on their order page.";
    case "order_refunded":
      return p.method === "wallet" ? "Nothing to do — the money is already on the customer's balance." : "Send the money back (bank transfer / cash) if not done yet, and keep the reference.";
    case "monitoring_alert":
      return p.state === "resolved" ? "Nothing to do — it is fixed." : (ALERTS[String(p.alert)]?.action ?? null);
    case "document_expiry":
      return "Renew it and upload the new copy on the account's Documents tab (Users → Expiring documents opens it; set the new expiry date).";
    case "partner_application":
      return `Open Admin → Applications, call the applicant and set the status (contacted / approved / rejected).`;
    case "partner_request":
      if (p.step === "new") return "Open Admin → Courier & shop requests, check it (call them if needed) and approve or reject it.";
      return "Nothing to do — the courier / shop sees the answer in their app.";
    case "internal_ticket":
      if (p.step === "created") return p.kind === "engineering" ? "Engineering: take it under Internal requests → Engineering queue." : "Super Admin: approve or reject it under Internal requests → Approvals.";
      return "Nothing to do — the requester sees it on their request.";
    case "delivery_alert":
      if (p.kind === "not_dispatched") return "Assign a courier under Couriers & delivery → Dispatch (check who is on duty for that city).";
      if (p.kind === "not_picked_up") return "Call the courier; if they cannot take it, assign another courier.";
      if (p.kind === "delivery_late") return "Call the courier and the customer to find out where the order is.";
      if (p.kind === "not_collected") return "Call the customer to remind them to collect the order (the shop has their phone too).";
      return "Check the order in Admin → Delivery monitor.";
    case "delivery_pin_alert":
      return "Call the courier / shop and the customer. If this looks like someone guessing, keep the order on hold; 5 wrong PINs lock it.";
    case "excel_export":
      return "Keep this file as your copy. If nobody on your team downloaded it, check who did (Action by User ID).";
    case "notification_copy":
      return p.status === "dead" ? "The message could not be delivered — contact the customer another way (Support or phone)." : null;
    case "support_ticket":
      if (p.visitor) return "L1: take the ticket under Ticket queues and contact the visitor by the email or phone on the ticket (they have no account to read answers).";
      return "L1: assign the ticket and answer it under Ticket queues (move it to L2 if Engineering must fix something).";
    case "ticket_level":
      return Number(p.to_level) > 3 || Number(p.from_level) > 3 ? `${queue(p.to_level, p.to_queue)}: take the ticket under Ticket queues.`
        : Number(p.to_level) > Number(p.from_level) ? `L${String(p.to_level)}: take the ticket under Ticket queues and answer it.` : `L${String(p.to_level)}: the ticket is back with you under Ticket queues.`;
    case "support_reply":
      return "Answer the customer under Support tickets.";
    case "support_rating":
      return Number(p.rating) <= 2 ? "Low rating — read the ticket and follow up with the customer." : "Nothing to do — thank the team.";
    case "ops_shop_overdue":
      return "Call the shop: they accept it in the Business app (or staff with order rights press “Accept for the shop” on the order). If they cannot supply it, cancel the order and arrange the refund with Finance.";
    case "ops_shop_cancelled":
      return "Call the customer, then open a ticket for Finance (Internal requests) to refund them to the account they give you.";
    case "ops_no_courier":
      return "Call couriers for this city or ask one to go on duty; then press “Ring couriers again” on the order, or assign one under Couriers & delivery → Dispatch.";
    case "security_test": case "stock_test": case "receipts_test": case "support_test": case "delivery_test": case "test_message": case "operations_test":
    case "payments_test": case "exports_test":
      return "Nothing to do — this group is connected.";
    default:
      return null;
  }
}

const SECURITY_KIND: Record<string, [string, string]> = {
  admin_login_failed: ["Admin sign-in", "Wrong password"],
  admin_login_not_staff: ["Admin sign-in", "Non-staff account tried the admin panel"],
  admin_mfa_failed: ["Admin sign-in", "Wrong two-step code"],
  admin_login_success: ["Admin sign-in", "Signed in (password + two-step code)"],
  customer_login_failed: ["Customer sign-in", "Wrong password"],
  staff_customer_login: ["Customer sign-in", "Staff account tried the customer side"],
  login_blocked: ["Customer sign-in", "Blocked email tried to sign in"],
  signup_blocked: ["Customer sign-up", "Blocked email tried to sign up"],
  rate_limited: ["Rate limiter", "Too many attempts"],
  upload_blocked: ["File scan", "Upload blocked (virus / unsafe content)"],
  scan_unavailable: ["File scan", "Scanner unavailable — upload refused"],
};
const CHANNEL: Record<string, string> = { email: "Customer email", push: "Phone notification", archive: "Receipt archive (email)" };
const CUSTOMER_EVENT: Record<string, string> = {
  customer_order_placed: "Order placed (how to pay)", customer_order_confirmed: "Payment confirmed", customer_order_payment_rejected: "Payment rejected",
  customer_order_ready_for_pickup: "Ready for pickup", customer_order_out_for_delivery: "Out for delivery", customer_order_completed: "Order completed",
  customer_order_cancelled: "Order cancelled", customer_order_expired: "Order expired",
  customer_topup_verified: "Top-up verified", customer_topup_rejected: "Top-up rejected", customer_identity_approved: "Selfie / ID document approved", customer_identity_rejected: "Selfie / ID document not accepted",
  customer_back_in_stock: "Back in stock", customer_promo_gift: "Personal discount code sent", staff_low_stock: "Low stock (staff email)", staff_out_of_stock: "Sold out (staff email)",
  receipt_archive: "Receipt archived",
};
const ORDER_STEP: Record<string, string> = {
  processing: "Being prepared", ready_for_pickup: "Ready for pickup", out_for_delivery: "Out for delivery",
  completed: "Collected / delivered (completed)", expired: "Expired (not paid in time)",
};
const SUPPORT_TOPIC: Record<string, string> = {
  order: "An order", payment: "A payment", delivery: "Delivery or pickup", wallet: "Wallet",
  account: "My account", product: "A product", app: "Website or app problem", other: "Other",
  bank: "Bank account", team: "Team / agents", earnings: "Earnings & payments", technical: "Technical issue",
};
const titleCase = (s: string) => s.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase());

const DELIVERY_STEP: Record<string, string> = {
  assigned: "Assigned to a courier", picked_up: "Picked up — on the way", delivered: "Delivered (code checked)",
  failed: "Could not deliver", code_locked: "Delivery code locked (5 wrong tries)", declined: "Declined by the courier", ready: "Packed — ready for the courier", open: "No courier free — open for couriers of the city", cancelled: "Cancelled by the office (courier / shop told)", at_shop: "At the partner shop (PINs checked)", collected: "Collected at the partner shop", handoff_locked: "Shop hand-over locked (5 wrong PINs)",
};
const PROMO_CHANGE: Record<string, string> = {
  created: "Created", changed: "Changed", switched_on: "Switched on", switched_off: "Switched off", revoked: "Revoked",
  restored: "Brought back", deleted: "Deleted", given: "Code given to a customer", removed: "Code removed from a customer", used: "Code used",
};

/** [service, event name] for any outbox row. */
export function describe(row: OutboxRow): [string, string] {
  const p = row.payload ?? {};
  switch (row.event_type) {
    case "new_order": return ["Payments", "Receipt uploaded — verify payment"];
    case "order_placed": return ["Orders", "Order placed (awaiting payment)"];
    case "order_status": return ["Orders", ORDER_STEP[String(p.to)] ?? titleCase(String(p.to ?? ""))];
    case "security_test": return ["Monitoring group", "Test message"];
    case "payments_test": return ["Payments group", "Test message"];
    case "exports_test": return ["Data export group", "Test message"];
    case "stock_test": return ["Stock group", "Test message"];
    case "receipts_test": return ["Receipts group", "Test message"];
    case "promotion_alert": return ["Promotions", PROMO_CHANGE[String(p.change)] ?? titleCase(String(p.change ?? "change"))];
    case "excel_export": return ["Exports", `Excel: ${String(p.title ?? "file")}`];
    case "account_pending": return ["Customer accounts", "New account waiting for approval"];
    case "delivery_update": return ["Deliveries", DELIVERY_STEP[String(p.step)] ?? titleCase(String(p.step ?? ""))];
    case "order_refunded": return ["Payments", "Refund (money back)"];
    case "monitoring_alert": return ["Monitoring", `${ALERTS[String(p.alert)]?.title ?? titleCase(String(p.alert ?? "alert"))}: ${MON_STATE[String(p.state)] ?? "Alert"}`];
    case "document_expiry": return ["Expiring documents", p.expired ? "Expired" : "Expires soon"];
    case "partner_application": return ["Applications", p.kind === "courier" ? "New courier application" : "New shop application"];
    case "partner_request": return ["Courier & shop requests", `${String(p.kind ?? "Request")}: ${({ new: "New", approved: "Approved", rejected: "Rejected", closed: "Answered" } as Record<string, string>)[String(p.step)] ?? titleCase(String(p.step ?? ""))}`];
    case "internal_ticket": return ["Internal requests", `${ITICKET_KIND[String(p.kind)] ?? "Request"}: ${ITICKET_STEP[String(p.step)] ?? titleCase(String(p.step ?? ""))}`];
    case "delivery_alert": return ["Delivery monitor", MONITOR_KIND[String(p.kind)] ?? titleCase(String(p.kind ?? "alert"))];
    case "delivery_pin_alert": return [p.app === "business" ? "Abiye Business app" : "Courier app", `Wrong PINs: ${PIN_KIND[String(p.pin)] ?? String(p.pin ?? "")}`];
    case "support_test": return ["Support group", "Test message"];
    case "delivery_test": return ["Delivery group", "Test message"];
    case "operations_test": return ["Deliveries group", "Test message"];
    case "ops_shop_overdue": return ["Operations", "Shop has not accepted the order"];
    case "ops_shop_cancelled": return ["Operations", "Shop cancelled the order"];
    case "ops_no_courier": return ["Operations", "No courier accepted the delivery"];
    case "support_ticket": return ["Support", "New ticket"];
    case "ticket_level": return ["Ticket queues", `Moved to ${queue(p.to_level, p.to_queue)}`];
    case "support_reply": return ["Support", "Customer replied"];
    case "support_rating": return ["Support", "Ticket rated"];
    case "receipt_record": return [p.kind === "wallet_topup" ? "Wallet top-up receipt" : "Payment receipt", p.result === "rejected" ? "Rejected" : "Verified"];
    case "payment_resubmitted": return ["Payments", "Receipt resubmitted"];
    case "payment_verified": return ["Orders", "New order (payment verified)"];
    case "topup_verified": return ["Wallet", "Top-up approved"];
    case "topup_rejected": return ["Wallet", "Top-up rejected"];
    case "payment_rejected": return ["Payments", "Payment rejected"];
    case "online_payment_review": return ["Payments", "Online payment to check"];
    case "order_cancelled": return ["Orders", "Order cancelled"];
    case "wallet_topup": return ["Wallet", "Top-up to verify"];
    case "wallet_order_paid": return ["Orders", "New order (paid with balance)"];
    case "low_stock": return ["Inventory", "Low stock"];
    case "out_of_stock": return ["Inventory", "Sold out"];
    case "test_message": return ["Orders group", "Test message"];
    case "security_event": return SECURITY_KIND[String(p.kind)] ?? ["Security", titleCase(String(p.kind ?? "event"))];
    case "security_alert": return ["Security monitor", "High-risk email"];
    case "account_locked": return ["Security monitor", "Account locked after 3 wrong passwords"];
    case "admin_action": return [entityLabel(String(p.entity_type ?? "admin")), actionLabel(String(p.action ?? "action"))];
    case "notification_copy": return [CHANNEL[String(p.channel)] ?? titleCase(String(p.channel ?? "notification")), CUSTOMER_EVENT[String(p.event)] ?? titleCase(String(p.event ?? ""))];
    default: return ["Shop", titleCase(row.event_type)];
  }
}

const addisTime = (iso: unknown) =>
  typeof iso === "string" && !Number.isNaN(Date.parse(iso)) ? `${formatDateTime(iso).replace(",", "")} (${APP_TIME_LABEL})` : "";
const short = (v: unknown, n = 300) => {
  const s = typeof v === "string" ? v : v === null || v === undefined ? "" : JSON.stringify(v);
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
};

const CALLER_KIND: Record<string, string> = { customer: "Customer", courier: "Courier", shop: "Shop" };
const MON_STATE: Record<string, string> = { firing: "Started", repeat: "Still active", resolved: "Resolved" };
const ITICKET_KIND: Record<string, string> = { engineering: "Engineering ticket", access: "Access request", approval: "Approval request" };
const ITICKET_STEP: Record<string, string> = { created: "New", resolved: "Resolved", closed: "Closed", approved: "Approved", rejected: "Rejected" };
const MONITOR_KIND: Record<string, string> = {
  not_dispatched: "Paid order still without a courier", not_picked_up: "Courier has not picked up the order",
  delivery_late: "Delivery taking too long", not_collected: "Order not collected at the partner shop",
};
const PIN_KIND: Record<string, string> = {
  customer_pin_at_door: "customer PIN at the door", customer_pin_at_shop: "customer PIN at the partner shop", handover_pin: "courier ↔ shop hand-over PIN",
};

/** Every product with its price, the delivery fee (and its discount), the promo code and the total (read fresh by the dispatcher). */
function breakdownLines(b: OrderBreakdown): string[] {
  const money = (n: number) => esc(etb(n));
  const where = b.partner_shop ? `partner shop ${b.partner_shop}${b.city ? `, ${b.city}` : ""}` : b.city ?? "";
  const delivery = b.fulfillment === "pickup" && !b.partner_shop
    ? "Delivery: none (pickup at our shop)"
    : `Delivery${where ? ` (${esc(where)})` : ""}: <b>${b.delivery_fee_etb > 0 ? money(b.delivery_fee_etb) : "free"}</b>`
      + (b.delivery_discount_pct > 0 && b.delivery_full_etb ? ` — ${b.delivery_discount_pct}% off the full price ${money(b.delivery_full_etb)}` : "");
  return [
    `Products (${b.items.length}):`,
    ...b.items.slice(0, 30).map((i) => `• ${esc(i.name)} × ${i.quantity} — ${money(i.line_etb)}${i.quantity > 1 ? ` (${money(i.unit_etb)} each)` : ""}${i.shop ? `\n   Shop: ${esc(i.shop)}` : ""}`),
    ...(b.items.length > 30 ? [`• … and ${b.items.length - 30} more`] : []),
    `Subtotal: ${money(b.subtotal_etb)}`,
    delivery,
    b.promo_discount_etb > 0 ? `Promo code${b.promo_code ? ` ${esc(b.promo_code)}` : ""}: <b>−${money(b.promo_discount_etb)}</b>` : "Promo code: none",
    `Total: <b>${money(b.total_etb)}</b>`,
    ...(shopsOf(b).length > 1 ? [`Shops in this order (${shopsOf(b).length}): ${shopsOf(b).map(esc).join(", ")}`] : []),
  ];
}

/** The shops selling the products of an order, in order of appearance. */
function shopsOf(b: OrderBreakdown): string[] {
  return [...new Set(b.items.map((i) => i.shop).filter((s): s is string => !!s))];
}

type OpsShop = { name?: string; phone?: string; address?: string; status?: string; accepted?: boolean; items?: string; subtotal_etb?: number };

/** Operations alert: what happened, then everything needed to call the shop(s) and the customer. */
function opsLines(event: string, p: Record<string, unknown>): string[] {
  const title = event === "ops_shop_overdue" ? `⏰ <b>SHOP HAS NOT ACCEPTED (${esc(p.hours)} h)</b>`
    : event === "ops_shop_cancelled" ? "🚫 <b>SHOP CANCELLED THE ORDER</b>" : "🛵 <b>NO COURIER ACCEPTED</b>";
  const shops = Array.isArray(p.shops) ? (p.shops as OpsShop[]) : [];
  const where = p.fulfillment === "delivery" ? [p.city, p.address].filter(Boolean).join(" — ") : p.pickup_shop ? `Pickup at ${String(p.pickup_shop)}` : "Pickup at the Abiye store";
  return [
    title,
    "",
    line("Order", p.order_number),
    ...(event === "ops_shop_overdue" ? [line("Late shop", p.late_shop)] : []),
    ...(event === "ops_shop_cancelled" ? [line("Cancelled by", p.cancelled_by_shop), line("Reason", p.reason), "⚠️ <b>The customer paid — a refund is needed.</b>"] : []),
    ...(event === "ops_no_courier" ? [line("Couriers rung", p.rung ?? 0)] : []),
    `Total: <b>${esc(etb(p.total_etb))}</b> · ${esc(p.payment_method === "online" ? "paid online" : p.payment_method === "wallet" ? "paid from balance" : "bank transfer")}${p.paid_at ? ` · paid ${addisTime(p.paid_at)}` : ""}`,
    line("Delivery", where),
    "",
    "<b>Customer</b>",
    line("Customer name", p.customer_name ?? "—"),
    line("Phone", phone(p.customer_phone) || "—"),
    ...(shops.length ? ["", `<b>Shop${shops.length > 1 ? "s" : ""}</b>`] : []),
    ...shops.flatMap((sh) => [
      `• ${esc(sh.name)} — ${esc(phone(sh.phone))}${sh.accepted ? " ✓ accepted" : sh.status === "cancelled" ? " ✗ cancelled" : " ⏳ not accepted"}`,
      ...(sh.address ? [`  ${esc(sh.address)}`] : []),
      ...(sh.items ? [`  ${esc(short(sh.items, 200))}`] : []),
    ]),
  ];
}

function buildBody(row: OutboxRow, appUrl: string): BuiltMessage {
  const p = row.payload ?? {};
  // Ticket pages live in the service portal (0177): its own address when SERVICE_HOST is set.
  const admin = (path: string) => {
    const service = path.startsWith("/service") ? surfaceUrl("service") : null;
    const hr = path.startsWith("/hr") ? surfaceUrl("hr") : null;
    const base = service ?? hr ?? appUrl;
    return base ? `\n\n<a href="${esc(`${base}${path}`)}">${service ? "Open in the service portal" : hr ? "Open in the HR portal" : "Open in admin"}</a>` : "";
  };
  const orderLink = p.order_id ? admin(`/admin/orders/${p.order_id}`) : p.order_number ? admin(`/admin/orders?q=${encodeURIComponent(String(p.order_number))}`) : "";
  const attachment = row.attachment_bucket && row.attachment_path ? { bucket: row.attachment_bucket, path: row.attachment_path } : null;

  switch (row.event_type) {
    case "new_order":
    case "payment_resubmitted": {
      const items = Array.isArray(p.items) ? (p.items as { name?: unknown; quantity?: unknown }[]) : [];
      const address = p.fulfillment_method === "pickup" ? "Pickup at shop" : [p.city, p.address_line].filter(Boolean).join(" — ");
      const ref = p.transaction_reference ? esc(p.transaction_reference) : "—";
      const reused = p.reference_seen_before ? " ⚠️ <b>also used on another order</b>" : "";
      return {
        attachment,
        text: [
          p.resubmission || row.event_type === "payment_resubmitted" ? "🔁 <b>PAYMENT RESUBMITTED</b>" : "🛒 <b>NEW CUSTOMER ORDER</b>",
          "",
          line("Order ID", p.order_number),
          line("Customer", p.customer_name),
          line("Phone", phone(p.customer_phone)),
          ...(p.breakdown ? ["", ...breakdownLines(p.breakdown as OrderBreakdown)] : [
            "Products:",
            ...items.slice(0, 30).map((i) => `• ${esc(i.name)} × ${esc(i.quantity)}`),
            ...(items.length > 30 ? [`• … and ${items.length - 30} more`] : []),
            "",
            `Total: <b>${esc(etb(p.total_etb))}</b>`,
          ]),
          "",
          "Payment Method: Bank Transfer",
          `Transaction Reference: ${ref}${reused}`,
          "Payment Status: Pending Verification",
          line("Delivery Address", address),
        ].join("\n") + orderLink,
      };
    }
    case "payment_verified":
      return {
        attachment: null,
        text: `🛒 <b>NEW ORDER — PAYMENT VERIFIED</b>\n\n${line("Order", p.order_number)}\n`
          + (p.breakdown ? breakdownLines(p.breakdown as OrderBreakdown).join("\n") : `Amount: ${esc(etb(p.total_etb))}`) + orderLink,
      };
    case "topup_rejected":
      return {
        attachment: null,
        text: [
          "❌ <b>TOP-UP REJECTED</b>",
          "",
          line("Top-up", p.number),
          `Amount: <b>${esc(etb(p.amount_etb))}</b>`,
          line("Reference", p.reference ?? "—"),
          line("User ID", p.user_id ?? "—"),
          line("Reason", p.reason ?? "—"),
          line("Rejected by", p.decided_by ?? "—"),
        ].join("\n") + (p.topup_id ? admin(`/admin/wallet/${p.topup_id}`) : ""),
      };
    case "topup_verified":
      return {
        attachment: null,
        text: [
          "✅ <b>TOP-UP APPROVED</b>",
          "",
          line("Top-up", p.number),
          `Amount: <b>${esc(etb(p.amount_etb))}</b>`,
          line("Reference", p.reference ?? "—"),
          line("User ID", p.user_id ?? "—"),
          line("New balance", etb(p.balance_etb)),
          line("Approved by", p.decided_by ?? "—"),
        ].join("\n") + (p.topup_id ? admin(`/admin/wallet/${p.topup_id}`) : ""),
      };
    case "online_payment_review":
      return {
        attachment: null,
        text: `⚠️ <b>ONLINE PAYMENT TO CHECK</b>\n\n${line("Order", p.order_number)}\n${line("Provider", p.provider)}\nPaid: ${esc(etb(p.paid_etb))} · Order total: ${esc(etb(p.total_etb))}\n${line("Why", p.reason)}\nThe order was NOT marked paid. Check it in Admin → Online payment and refund if needed.${orderLink}`,
      };
    case "payment_rejected":
      return {
        attachment: null,
        text: `❌ <b>PAYMENT REJECTED</b>\n\n${line("Order", p.order_number)}\nAmount: ${esc(etb(p.total_etb))}\n${line("Reason", p.note)}${orderLink}`,
      };
    case "order_cancelled":
      return {
        attachment: null,
        text: `🚫 <b>ORDER CANCELLED</b>\n\n${line("Order", p.order_number)}\n${line("Reason", p.note)}${p.refund_required ? "\n⚠️ <b>Payment was verified — a refund is required.</b>" : ""}${orderLink}`,
      };
    case "wallet_topup":
      return {
        attachment,
        text: [
          "💰 <b>WALLET TOP-UP TO VERIFY</b>",
          "",
          line("Request", p.topup_number),
          line("Customer", p.customer),
          line("Amount", `${esc(p.amount_etb)} ETB`),
          line("Reference", p.transaction_reference ?? "—") + (p.reference_seen_before ? " ⚠️ <b>reference/receipt seen before</b>" : ""),
          "",
          "Check your bank account before verifying.",
        ].join("\n") + admin("/admin/wallet"),
      };
    case "wallet_order_paid": {
      const items = Array.isArray(p.items) ? (p.items as { name?: unknown; quantity?: unknown }[]) : [];
      return {
        attachment: null,
        text: [
          "💳 <b>NEW ORDER — PAID WITH BALANCE</b>",
          "",
          line("Order ID", p.order_number),
          line("Customer", p.customer_name),
          line("Phone", phone(p.customer_phone)),
          ...(p.breakdown ? breakdownLines(p.breakdown as OrderBreakdown) : [
            "Products:",
            ...items.slice(0, 30).map((i) => `• ${esc(i.name)} × ${esc(i.quantity)}`),
            "",
            line("Total", `${esc(p.total_etb)} ETB`),
          ]),
          line("Delivery", p.fulfillment_method === "pickup" ? "Pickup at shop" : [p.city, p.address_line].filter(Boolean).join(" — ")),
        ].join("\n") + orderLink,
      };
    }
    case "low_stock":
    case "out_of_stock":
      return {
        attachment: null,
        text: [
          row.event_type === "out_of_stock" ? "⛔ <b>SOLD OUT</b>" : "📉 <b>LOW STOCK</b>",
          "",
          line("Product", p.name),
          line("SKU", p.sku),
          line("In stock", p.stock) + (row.event_type === "low_stock" ? ` (alert level ${esc(p.threshold)})` : ""),
          "",
          row.event_type === "out_of_stock" ? "Customers can ask to be told when it is back." : "Reorder soon.",
        ].join("\n") + admin(p.product_id ? `/admin/products/${p.product_id}` : "/admin/inventory?filter=low"),
      };
    case "security_event": {
      const [service, what] = SECURITY_KIND[String(p.kind)] ?? ["Security", String(p.kind)];
      const details = p.details && typeof p.details === "object" ? Object.entries(p.details as Record<string, unknown>).filter(([, v]) => v !== null && v !== "") : [];
      const icon = p.kind === "admin_login_success" ? "✅" : String(p.kind).startsWith("admin_") ? "🔐" : p.kind === "rate_limited" ? "⏱" : "🔒";
      return {
        attachment: null,
        text: [
          `${icon} <b>SECURITY: ${esc(what.toUpperCase())}</b>`,
          "",
          line("What happened", `${what} (${service})`),
          line("Email used", p.email ?? "—") + (p.is_staff ? " · <b>staff account</b>" : ""),
          ...(p.account ? [line("Account", p.account)] : []),
          line("Network", p.network ?? "—"),
          ...(p.device ? [line("Device", short(p.device, 160))] : []),
          ...details.map(([k, v]) => line(titleCase(k), short(v, 120))),
          ...(Number(p.repeats) > 1 ? [`Repeated: <b>× ${esc(p.repeats)}</b> within 5 minutes`] : []),
          line("When", addisTime(p.at)),
        ].join("\n") + admin(`/admin/security?tab=events${p.email ? `&email=${encodeURIComponent(String(p.email))}` : ""}`),
      };
    }
    case "security_alert":
      return {
        attachment: null,
        text: [
          "🚨 <b>SECURITY ALERT: HIGH-RISK EMAIL</b>",
          "",
          line("Email", p.email) + (p.is_staff ? " · <b>this is a STAFF account</b>" : p.has_account ? " · has a customer account" : " · no account"),
          line("Risk score (24 h)", p.score),
          line("Latest", SECURITY_KIND[String(p.last_kind)]?.[1] ?? p.last_kind),
          line("Network", p.network ?? "—"),
          line("When", addisTime(p.at)),
          "",
          p.is_staff ? "Check with this staff member; reset their two-step login under Staff if needed." : "Open Security → block the email, or mark it as reviewed if it is fine.",
        ].join("\n") + admin("/admin/security?tab=emails"),
      };
    case "account_locked": {
      const ACCOUNT: Record<string, string> = { customer: "Customer", courier: "Courier", shop: "Shop user", staff: "Staff" };
      return {
        attachment: null,
        text: [
          "🔒 <b>ACCOUNT LOCKED after 3 wrong passwords</b>",
          "",
          // The person is named by User ID only (added to every message); no name, email or phone.
          line("Kind of account", ACCOUNT[String(p.account)] ?? p.account ?? "—"),
          line("Where", p.where === "customer_login" ? "Shop sign-in" : p.where === "admin_login" ? "Staff / courier / Business sign-in" : p.where ?? "—"),
          "",
          line("Locked for", Number(p.minutes) >= 1440 ? "24 hours" : Number(p.minutes) >= 60 ? "1 hour" : Number(p.minutes) > 0 ? `${Number(p.minutes)} minutes` : "until unlocked"),
          "",
          "It opens again by itself, or at once when the owner uses “Forgot password” or staff unlock it.",
        ].join("\n") + admin("/admin/security?tab=locked"),
      };
    }
    case "promotion_alert": {
      const when = (v: unknown) => (typeof v === "string" ? addisTime(v) : "—");
      const used = p.change === "used";
      return {
        attachment: null,
        text: [
          `${used ? "🏷" : "🛡"} <b>PROMOTION: ${esc((PROMO_CHANGE[String(p.change)] ?? String(p.change ?? "changed")).toUpperCase())}</b>`,
          "",
          line("Promotion", p.title),
          ...(p.code ? [line("Code", p.code)] : []),
          line("Discount", p.discount),
          line("For", p.audience),
          line("Applies to", p.applies_to),
          ...(used ? [
            line("Order", p.order_number),
            line("Original price", etb(p.original_etb)),
            line("Discount given", etb(p.discount_etb)),
            `Price paid: <b>${esc(etb(p.total_etb))}</b>`,
            line("Paid with", p.payment_method === "wallet" ? "Balance" : "Bank transfer"),
          ] : [
            ...(p.min_order_etb ? [line("Minimum order", etb(p.min_order_etb))] : []),
            ...(p.usage_limit ? [line("Usage limit", `${p.usage_limit} order(s)`)] : []),
            ...(p.starts_at || p.ends_at ? [line("Valid", `${when(p.starts_at)} → ${p.ends_at ? when(p.ends_at) : "no end"}`)] : []),
            line("Status", p.active ? "Active" : "Off"),
            ...(p.homepage ? ["Shown on the homepage"] : []),
          ]),
          ...(p.changed ? [line("Changed", p.changed)] : []),
          ...(p.reason ? [line("Reason", p.reason)] : []),
          line("When", addisTime(p.at)),
        ].join("\n") + (used && p.order_id ? admin(`/admin/orders/${p.order_id}`) : admin("/admin/promotions")),
      };
    }
    case "account_pending":
      return {
        attachment: null,
        text: ["🆕 <b>NEW CUSTOMER ACCOUNT — WAITING FOR APPROVAL</b>", "", line("When", addisTime(p.at))].join("\n") + admin("/admin/approvals"),
      };
    case "order_refunded":
      return {
        attachment: null,
        text: [
          "↩️ <b>REFUND — MONEY BACK</b>",
          "",
          line("Order", p.order_number),
          `Refund: <b>${esc(etb(p.amount_etb))}</b> (${esc(({ bank_transfer: "bank transfer", cash: "cash", wallet: "to the customer's balance", other: "other" } as Record<string, string>)[String(p.method)] ?? String(p.method))})`,
          line("Reason", `${({ wrong_item: "Wrong item", damaged: "Damaged / broken", missing_item: "Item missing", not_delivered: "Not delivered", late: "Late", cancelled: "Cancelled", other: "Other" } as Record<string, string>)[String(p.reason_kind)] ?? p.reason_kind} — ${p.reason ?? ""}`),
          line("Refunded so far", `${etb(p.refunded_total_etb)} of ${etb(p.total_etb)}`),
          line("When", addisTime(p.at)),
        ].join("\n") + orderLink,
      };
    case "partner_application": {
      const VEHICLE: Record<string, string> = { motorbike: "Motorbike", car: "Car", bicycle: "Bicycle", on_foot: "On foot", other: "Other" };
      return {
        attachment: null,
        text: [
          p.kind === "courier" ? "🛵 <b>NEW COURIER APPLICATION</b>" : "🏪 <b>NEW SHOP APPLICATION</b>",
          "",
          line("Application", p.number),
          line("City", p.city),
          ...(p.kind === "courier"
            ? [line("Vehicle", VEHICLE[String(p.vehicle)] ?? p.vehicle), line("Driving licence", p.has_licence ? "Yes" : "No")]
            : [line("Business", p.business_name), line("Trade licence", p.has_licence ? "Yes" : "No")]),
        ].join("\n") + admin(`/admin/applications?kind=${p.kind === "courier" ? "courier" : "shop"}`),
      };
    }
    case "partner_request":
      return {
        attachment: null,
        text: [
          `📨 <b>${esc(String(p.kind ?? "Request").toUpperCase())}: ${esc(({ new: "NEW", approved: "APPROVED", rejected: "REJECTED", closed: "ANSWERED" } as Record<string, string>)[String(p.step)] ?? String(p.step ?? "").toUpperCase())}</b>`,
          "",
          line("Request", p.number),
          line("From", p.party === "courier" ? `Courier, User ID ${String(p.user_id ?? "")}` : `${String(p.shop ?? "Shop")}, User ID ${String(p.user_id ?? "")}`),
        ].join("\n") + (p.ticket_id ? admin(`/service/customer/${String(p.ticket_id)}`) : admin("/service/queues")),
      };
    case "internal_ticket":
      return {
        attachment: null,
        text: [
          `🎫 <b>${esc((ITICKET_KIND[String(p.kind)] ?? "Internal request").toUpperCase())}: ${esc((ITICKET_STEP[String(p.step)] ?? String(p.step ?? "")).toUpperCase())}</b>`,
          "",
          line("Request", `${p.number ?? ""} — ${p.title ?? ""}`),
          ...(p.permission ? [line("Access asked for", p.permission)] : []),
          ...(p.priority && p.priority !== "normal" ? [line("Priority", titleCase(String(p.priority)))] : []),
          line("From User ID", p.requester_user_id),
          ...(p.caller ? [line("Reported by", [CALLER_KIND[String(p.caller)] ?? "Caller", p.caller_user_id ? `User ID ${String(p.caller_user_id)}` : null,
            p.shop ? String(p.shop) : null, p.order_number ? `Order ${String(p.order_number)}` : null].filter(Boolean).join(", ") + " (phoned in)")] : []),
          ...(p.step !== "created" && p.by_user_id ? [line("By User ID", p.by_user_id)] : []),
          ...(p.note ? [line("Note", p.note)] : []),
          line("When", addisTime(p.at)),
        ].join("\n") + admin(`/service/internal/${String(p.ticket_id ?? "")}`),
      };
    case "monitoring_alert": {
      const def = ALERTS[String(p.alert)];
      const title = def?.title ?? titleCase(String(p.alert ?? "alert"));
      const ids = Array.isArray(p.ids) ? p.ids.map(String) : [];
      const items = Array.isArray(p.items) ? (p.items as AlertItem[]) : [];
      const count = Number(p.count ?? 0);
      const head = p.state === "resolved" ? `✅ <b>RESOLVED: ${esc(title.toUpperCase())}</b>`
        : p.state === "repeat" ? `🔁 <b>STILL ACTIVE: ${esc(title.toUpperCase())}</b>` : `🚨 <b>${esc(title.toUpperCase())}</b>`;
      const details = items.length ? detailLabel(String(p.alert), items, count) : "";
      return {
        attachment: null,
        text: [
          head,
          "",
          ...(p.state === "resolved" ? [line("Fixed", addisTime(p.at)), line("Was active since", addisTime(p.since))]
            : [esc(def ? def.summary(count, idLabel(ids)) : `${count} item(s)`), line("Since", addisTime(p.since)), ...(def ? [line("Severity", def.severity)] : [])]),
          ...(details ? ["", "<b>Details</b> (newest first):", esc(details)] : []),
        ].join("\n") + (def ? admin(def.page) : ""),
      };
    }
    case "document_expiry":
      return {
        attachment: null,
        text: [
          `📄 <b>${p.expired ? "EXPIRED" : "EXPIRES SOON"}: ${esc(String(p.label ?? "document")).toUpperCase()}</b>`,
          "",
          line(String(p.item ?? "").startsWith("vehicle") ? "Vehicle" : String(p.item ?? "") === "document" ? "For" : "Courier", p.who),
          line("Expiry date", p.expires_on),
        ].join("\n") + admin("/admin/documents?tab=expiring"),
      };
    case "delivery_alert":
      return {
        attachment: null,
        text: [
          `⏰ <b>DELIVERY MONITOR: ${esc((MONITOR_KIND[String(p.kind)] ?? String(p.kind ?? "")).toUpperCase())}</b>`,
          "",
          line("Order", p.order_number),
          ...(p.shop ? [line("Partner shop", p.shop)] : []),
          ...(p.city ? [line("City", p.city)] : []),
          ...(p.courier_user_id ? [line("Courier User ID", p.courier_user_id)] : []),
          line("Waiting", `${esc(p.hours)} h (since ${addisTime(p.since)})`),
        ].join("\n") + orderLink,
      };
    case "delivery_pin_alert":
      return {
        attachment: null,
        text: [
          `🔐 <b>WRONG PINS: ${esc((PIN_KIND[String(p.pin)] ?? String(p.pin ?? "")).toUpperCase())}</b>`,
          "",
          line("Order", p.order_number),
          line("Wrong tries", `${esc(p.tries)} (locked at 5)`),
          line("App", p.app === "business" ? "Abiye Business (partner shop)" : "Courier app"),
          ...(p.shop ? [line("Partner shop", p.shop)] : []),
          ...(p.courier_user_id ? [line("Courier User ID", p.courier_user_id)] : []),
          line("When", addisTime(p.at)),
        ].join("\n") + orderLink,
      };
    case "delivery_update":
      return {
        attachment: null,
        text: [
          `🚚 <b>DELIVERY: ${esc((DELIVERY_STEP[String(p.step)] ?? String(p.step ?? "")).toUpperCase())}</b>`,
          "",
          line("Order", p.order_number),
          ...(p.courier_user_id ? [line("Courier User ID", p.courier_user_id)] : []),
          ...(p.city ? [line("City", p.city)] : []),
          ...(p.shop ? [line("Partner shop", p.shop)] : []),
          ...(p.reason ? [line("Reason", p.reason)] : []),
          line("When", addisTime(p.at)),
        ].join("\n") + orderLink,
      };
    case "excel_export":
      return {
        attachment,
        text: [
          "📊 <b>EXCEL EXPORT</b>",
          "",
          line("Export", p.title),
          line("File", p.file_name),
          ...(p.rows !== undefined && p.rows !== null ? [line("Rows", p.rows)] : []),
          line("When", addisTime(p.at)),
        ].join("\n"),
      };
    case "admin_action": {
      const meta = p.metadata && typeof p.metadata === "object" ? Object.entries(p.metadata as Record<string, unknown>).filter(([, v]) => v !== null && v !== "") : [];
      return {
        attachment: null,
        text: [
          `🛡 <b>ADMIN ACTION: ${esc(actionLabel(String(p.action)).toUpperCase())}</b>`,
          "",
          // Staff messages name people by User ID only.
          line("Action by", p.actor_user_id ? `User ID ${p.actor_user_id}${p.role ? ` (${String(p.role).replaceAll("_", " ")})` : ""}` : "System"),
          line("Area", entityLabel(String(p.entity_type ?? ""))),
          ...(p.subject_user_id ? [line("Changed account", `User ID ${p.subject_user_id}`)] : []),
          ...(p.entity_id ? [line("Item", p.entity_id)] : []),
          ...meta.slice(0, 10).map(([k, v]) => line(titleCase(k), short(v, 200))),
          ...(p.before ? [line("Before", short(p.before, 400))] : []),
          ...(p.after ? [line("After", short(p.after, 400))] : []),
          line("When", addisTime(p.at)),
        ].join("\n") + admin("/admin/activity"),
      };
    }
    case "notification_copy": {
      const ok = p.status === "sent";
      const ref = p.order_number ?? p.job_number ?? p.number ?? p.product;
      return {
        attachment: null,
        text: [
          `${ok ? "📣" : "⚠️"} <b>${ok ? "SENT" : "FAILED"}: ${esc((CUSTOMER_EVENT[String(p.event)] ?? titleCase(String(p.event))).toUpperCase())}</b>`,
          "",
          line("Channel", CHANNEL[String(p.channel)] ?? p.channel),
          line("To", p.to ?? "—"),
          ...(ref ? [line("About", ref)] : []),
          ...(p.amount_etb ? [line("Amount", etb(p.amount_etb))] : []),
          ...(p.note ? [line("Note", p.note)] : []),
          line("Result", ok ? `Delivered after ${p.attempts} attempt(s)` : `Failed after ${p.attempts} attempt(s)`),
          ...(!ok && p.error ? [line("Error", p.error)] : []),
          line("When", addisTime(p.at)),
        ].join("\n") + (ok ? "" : admin("/admin/notifications")),
      };
    }
    case "order_placed": {
      const items = Array.isArray(p.items) ? (p.items as { name?: unknown; quantity?: unknown }[]) : [];
      return {
        attachment: null,
        text: [
          "🧾 <b>ORDER PLACED — AWAITING PAYMENT</b>",
          "",
          line("Order ID", p.order_number),
          line("Customer", p.customer_name),
          line("Phone", phone(p.customer_phone)),
          "Products:",
          ...items.slice(0, 30).map((i) => `• ${esc(i.name)} × ${esc(i.quantity)}`),
          "",
          `Total: <b>${esc(etb(p.total_etb))}</b>`,
          line("Delivery", p.fulfillment_method === "pickup" ? "Pickup at shop" : [p.city, p.address_line].filter(Boolean).join(" — ")),
          line("Pay by", addisTime(p.payment_due_at)),
          "",
          "The customer still has to transfer the money and upload the receipt.",
        ].join("\n") + orderLink,
      };
    }
    case "order_status": {
      const icon = ({ processing: "📦", ready_for_pickup: "🛍", out_for_delivery: "🚚", completed: "✅", expired: "⌛" } as Record<string, string>)[String(p.to)] ?? "ℹ️";
      return {
        attachment: null,
        text: [
          `${icon} <b>ORDER ${esc((ORDER_STEP[String(p.to)] ?? String(p.to)).toUpperCase())}</b>`,
          "",
          line("Order ID", p.order_number),
          line("Customer", p.customer_name),
          line("Phone", phone(p.customer_phone)),
          line("Total", etb(p.total_etb)),
          line("Delivery", p.fulfillment_method === "pickup" ? "Pickup at shop" : [p.city, p.address_line].filter(Boolean).join(" — ")),
          line("Status", `${titleCase(String(p.from ?? ""))} → ${titleCase(String(p.to ?? ""))}`),
          ...(p.by ? [line("By", p.by)] : [line("By", "System")]),
          ...(p.note ? [line("Note", p.note)] : []),
        ].join("\n") + orderLink,
      };
    }
    case "receipt_record": {
      const ok = p.result === "verified";
      return {
        attachment,
        text: [
          `${ok ? "✅" : "❌"} <b>${p.kind === "wallet_topup" ? "TOP-UP" : "PAYMENT"} ${ok ? "VERIFIED" : "REJECTED"}</b>`,
          "",
          line(p.kind === "wallet_topup" ? "Top-up" : "Order", p.number),
          line("Amount", etb(p.amount_etb)),
          line("Reference", p.reference ?? "—"),
          line("Paid into", [p.bank_name, p.account_number].filter(Boolean).join(" · ") || "—"),
          line("Customer", [p.customer_name, phone(p.customer_phone)].filter(Boolean).join(" · ") || "—"),
          line("Decided by", p.decided_by ?? "—"),
          ...(p.reason ? [line("Reason", p.reason)] : []),
          line("When", addisTime(p.decided_at)),
        ].join("\n") + (p.order_id ? admin(`/admin/orders/${p.order_id}`) : ""),
      };
    }
    case "support_ticket":
    case "support_reply": {
      const isNew = row.event_type === "support_ticket";
      return {
        attachment: null,
        text: [
          isNew ? "🆘 <b>NEW SUPPORT TICKET</b>" : `💬 <b>${p.source === "courier" ? "COURIER" : p.source === "shop" ? "SHOP" : "CUSTOMER"} REPLIED</b>`,
          "",
          line("Ticket", p.number),
          ...(isNew ? [line("Topic", SUPPORT_TOPIC[String(p.category)] ?? p.category)] : []),
          line("Subject", p.subject),
          ...(p.order_number ? [line("Order", p.order_number)] : []),
          p.visitor ? "From: a visitor (not signed in) — their contact details are on the ticket"
            : line(p.source === "courier" ? "Courier" : p.source === "shop" ? "Shop user" : "Customer", [p.customer, p.email].filter(Boolean).join(" · ") || "—"),
          ...(p.shop ? [line("Shop", p.shop)] : []),
          ...(p.request ? [line("Request", p.request)] : []),
          ...(p.visitor ? [] : [line("User ID", p.user_id ?? "—")]),
          "",
          esc(short(isNew ? p.details : p.message, 1500)),
        ].join("\n") + (p.ticket_id ? admin(`/service/customer/${p.ticket_id}`) : ""),
      };
    }
    case "ticket_level":
      return {
        attachment: null,
        text: [
          `${Number(p.to_level) > 3 || Number(p.from_level) > 3 ? "➡️" : Number(p.to_level) > Number(p.from_level) ? "⬆️" : "⬇️"} <b>TICKET MOVED: ${esc(queue(p.from_level, p.from_queue))} → ${esc(queue(p.to_level, p.to_queue))}</b>`,
          "",
          line("Ticket", p.number),
          line("Subject", p.subject),
          line("From", p.source === "courier" ? "Courier" : p.source === "shop" ? "Shop" : p.source === "system" ? "Abiye (automatic)" : "Customer"),
          line("User ID", p.user_id ?? "—"),
          line("Moved by", p.by ?? "—"),
          "",
          esc(short(p.note, 1000)),
        ].join("\n") + (p.ticket_id ? admin(`/service/customer/${String(p.ticket_id)}`) : ""),
      };
    case "support_rating": {
      const n = Math.max(1, Math.min(5, Number(p.rating) || 0));
      return {
        attachment: null,
        text: [
          `⭐ <b>TICKET RATED ${n}/5</b> ${"★".repeat(n)}${"☆".repeat(5 - n)}`,
          "",
          line("Ticket", p.number),
          line("Subject", p.subject),
          line("User ID", p.user_id ?? "—"),
          ...(p.assigned ? [line("Handled by", p.assigned)] : []),
          line("Feedback", p.feedback ?? "—"),
        ].join("\n") + (p.ticket_id ? admin(`/service/customer/${p.ticket_id}`) : ""),
      };
    }
    case "ops_shop_overdue":
    case "ops_shop_cancelled":
    case "ops_no_courier":
      return { attachment: null, text: opsLines(row.event_type, p).join("\n") + orderLink };
    case "operations_test":
      return { attachment: null, text: `✅ <b>Test message — F. Deliveries (operations)</b>\n\nShops that do not accept in time, shop cancellations and deliveries no courier accepted will arrive here (with the customer's and the shop's details).` };
    case "delivery_test":
      return { attachment: null, text: `✅ <b>Test message — delivery group</b>\n\nDelivery steps (picked up, delivered, declined, could not deliver, at the partner shop) will arrive here.\n${line("Requested by", p.requested_by)}` };
    case "support_test":
      return { attachment: null, text: `✅ <b>Test message — A. Support tickets</b>\n\nNew tickets (also visitors' technical issues), replies, account approvals, applications and requests will arrive here.\n${line("Requested by", p.requested_by)}` };
    case "payments_test":
      return { attachment: null, text: `✅ <b>Test message — C. Payments (Finance)</b>\n\nManual payments to check (products, their shops, the customer, reference and receipt), receipt files, top-ups and refunds will arrive here.\n${line("Requested by", p.requested_by)}` };
    case "exports_test":
      return { attachment: null, text: `✅ <b>Test message — D. Data export</b>\n\nA copy of every Excel export (the file) will arrive here.\n${line("Requested by", p.requested_by)}` };
    case "stock_test":
      return { attachment: null, text: `✅ <b>Test message — stock group</b>\n\nLow-stock and sold-out alerts will arrive here.\n${line("Requested by", p.requested_by)}` };
    case "receipts_test":
      return { attachment: null, text: `✅ <b>Test message — receipts group</b>\n\nEvery verified or rejected payment receipt (with the file) will arrive here.\n${line("Requested by", p.requested_by)}` };
    case "security_test":
      return { attachment: null, text: `✅ <b>Test message — E. Security</b>\n\nLocked accounts, blocked uploads, critical admin changes and promotions will arrive here (no sign-in messages). Monitoring problems come from Grafana to its own group.\n${line("Requested by", p.requested_by)}` };
    case "test_message":
      return { attachment: null, text: "✅ <b>Test message — B. Orders</b>\n\nNew paid orders (products, shops, prices) will arrive here. Shop late / cancelled and no courier go to F. Deliveries." };
    default:
      return { attachment: null, text: `ℹ️ ${esc(row.event_type)}${p.order_number ? `\n${line("Order", p.order_number)}` : ""}` };
  }
}

/** Telegram limits: 4096 chars for messages, 1024 for media captions. */
export const MESSAGE_LIMIT = 4096;
export const CAPTION_LIMIT = 1024;

export function truncate(text: string, limit: number): string {
  if (text.length <= limit) return text;
  // Cut on a line boundary so no HTML tag is left open.
  const cut = text.slice(0, limit - 2).lastIndexOf("\n");
  return `${text.slice(0, cut > 0 ? cut : limit - 2)}\n…`;
}
