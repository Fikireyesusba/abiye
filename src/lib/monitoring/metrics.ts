/**
 * Monitoring numbers from the database's metrics_snapshot() (sent to New Relic): totals, plus for each alert the User IDs /
 * order, ticket and top-up numbers / SKUs / plates it is about and a link to the admin page — never names, phones, emails
 * or order contents.
 */
import { formatDateTime } from "@/lib/datetime";
import { actionLabel, entityLabel } from "@/lib/admin/activity";
import { surfaceUrl } from "@/lib/security/hosts";

type Snap = Record<string, unknown>;
export type Metric = { name: string; help: string; type?: "gauge" | "counter"; values: [Record<string, string> | null, number][] };

export const num = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0)) || 0;
export const map = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
const one = (name: string, help: string, v: unknown): Metric => ({ name, help, values: [[null, num(v)]] });
const byLabel = (name: string, help: string, label: string, v: unknown, always: string[] = []): Metric => {
  const m = map(v);
  const keys = [...new Set([...always, ...Object.keys(m)])];
  return { name, help, values: keys.map((k) => [{ [label]: k }, num(m[k])]) };
};

/** Admin page each alert opens (the alert's "Open in admin" link). */
export const ALERT_PAGES: Record<string, string> = {
  payments_waiting_1h: "/admin/payments?status=pending",
  topups_waiting_1h: "/admin/wallet",
  no_courier_30m: "/admin/couriers",
  waiting_courier: "/admin/couriers",
  late: "/admin/delivery-monitor",
  locked: "/admin/delivery-monitor",
  sold_out: "/admin/inventory?filter=low",
  low_stock: "/admin/inventory?filter=low",
  documents_expiring: "/admin/documents?tab=expiring",
  documents_expired: "/admin/documents?tab=expiring",
  accounts_waiting_2h: "/admin/approvals",
  support_open: "/service/customer",
  refunds_due_1d: "/admin/orders?status=cancelled",
  signin_customer: "/admin/security",
  signin_staff: "/admin/security",
  suspicious_emails: "/admin/security",
  admin_changes: "/admin/activity",
  // 0194
  identity_waiting_1d: "/admin/identity",
  activation_waiting_7d: "/admin/users",
  service_sla_breached: "/service",
  leave_waiting_hr_2d: "/hr/leave",
};

/** The link an alert opens: the Service / HR portal's own address when it has one, otherwise the admin address. */
export function alertLink(page: string, adminBase: string): string {
  const portal = /^\/service(\/|$)/.test(page) ? surfaceUrl("service") : /^\/hr(\/|$)/.test(page) ? surfaceUrl("hr") : null;
  return `${(portal ?? adminBase).replace(/\/$/, "")}${page}`;
}
const MAX_IDS = 10;
export const idList = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => String(x)).filter(Boolean) : []);
/** "ET-10012, ET-10013 +3 more" — kept short so a Telegram message stays readable. */
export function idLabel(ids: string[]): string {
  const safe = ids.map((x) => x.replace(/[^A-Za-z0-9 _.-]/g, "").slice(0, 40));
  return safe.length > MAX_IDS ? `${safe.slice(0, MAX_IDS).join(", ")} +${safe.length - MAX_IDS} more` : safe.join(", ");
}

/** One item of an alert (from private.alert_details()): when, what, which item, which user, who did it, why. */
export type AlertItem = { at?: string; what?: string; ref?: string; user?: string; by?: string; role?: string; reason?: string };
const MAX_DETAIL_LINES = 5;
const MAX_DETAILS = 1000;
/** "09.12.2026 14:03" in Warsaw time. */
export function alertTime(at: string | undefined): string {
  const d = at ? new Date(at) : null;
  return d && !Number.isNaN(d.getTime()) ? formatDateTime(d.toISOString()).replace(",", "") : "";
}
// Safe for a New Relic attribute and a Telegram HTML message: no markup, quotes or line breaks inside a value.
const clean = (v: unknown, max = 120) => String(v ?? "").replace(/[<>&"\\\r\n\t]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
/** "admin_changes" items say "action:table" — shown as the activity log does ("Changed — Staff member"). */
function what(alert: string, w: string | undefined): string {
  if (alert === "admin_changes" && w?.includes(":")) {
    const [action, entity] = w.split(":");
    return `${actionLabel(action)} — ${entityLabel(entity)}`;
  }
  return w ?? "";
}
/**
 * One line per item, newest first:
 * "09 Dec 14:03 · ET-10012 · paid, Addis Ababa · user 123456 · by 654321 (Operations) · no courier 30 min+".
 * Only fixed values (times, numbers), so the text changes only when something new happens.
 */
export function detailLabel(alert: string, items: AlertItem[], total: number): string {
  if (!items.length) return ""; // database not updated yet: the IDs are still there
  const lines = items.slice(0, MAX_DETAIL_LINES).map((i) => [
    alertTime(i.at),
    clean(i.ref, 40),
    clean(what(alert, i.what)),
    i.user ? `user ${clean(i.user, 20)}` : "",
    i.by ? `by ${clean(i.by, 20)}${i.role ? ` (${clean(i.role, 40)})` : ""}` : i.role ? `(${clean(i.role, 40)})` : "",
    i.reason ? clean(i.reason) : "",
  ].filter(Boolean).join(" · "));
  const more = Math.max(total, items.length) - lines.length;
  let out = lines.join("\n");
  if (more > 0) out += `\n… and ${more} more`;
  return out.length > MAX_DETAILS ? `${out.slice(0, MAX_DETAILS - 1)}…` : out;
}
export const itemList = (v: unknown): AlertItem[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === "object") as AlertItem[] : []);

const ORDER_STATUSES = ["awaiting_payment", "pending_verification", "payment_rejected", "confirmed", "processing", "ready_for_pickup", "out_for_delivery", "completed", "cancelled", "expired"];

/** Every number the website sends to New Relic (totals only), from the database's metrics_snapshot(). */
export function collectMetrics(s: Snap): Metric[] {
  const d = map(s.deliveries);
  const metrics: Metric[] = [
    byLabel("abiye_orders", "Orders by status (open ones, plus those that finished today)", "status", s.orders_by_status, ORDER_STATUSES),
    one("abiye_orders_created_today", "Orders placed today", s.orders_created_today),
    one("abiye_orders_paid_today", "Orders whose payment was verified today", s.orders_paid_today),
    one("abiye_orders_completed_today", "Orders completed today", s.orders_completed_today),
    one("abiye_orders_cancelled_today", "Orders cancelled today", s.orders_cancelled_today),
    one("abiye_revenue_today_etb", "Revenue today (ETB): orders paid today minus refunds, without orders cancelled after payment — same as the admin dashboard", s.revenue_today_etb),
    one("abiye_revenue_month_etb", "Revenue this month (ETB): orders paid this month minus refunds, without orders cancelled after payment", s.revenue_month_etb),
    one("abiye_revenue_gross_month_etb", "Paid this month before refunds and cancellations (ETB)", s.revenue_gross_month_etb),
    one("abiye_orders_cancelled_after_payment_month", "Orders cancelled after payment this month", s.orders_cancelled_after_payment_month),
    one("abiye_refunds_due_etb", "Money still to give back: orders cancelled after payment, not refunded yet (ETB)", s.refunds_due_etb),
    one("abiye_refunds_today_etb", "Money refunded to customers today (ETB)", s.refunds_today_etb),
    one("abiye_refunds_month_etb", "Money refunded to customers this month (ETB)", s.refunds_month_etb),
    one("abiye_payments_pending", "Payment receipts waiting for verification", s.payments_pending),
    one("abiye_payments_oldest_pending_minutes", "Minutes the oldest waiting payment has waited", s.payments_oldest_pending_minutes),
    one("abiye_topups_pending", "Wallet top-ups waiting for verification", s.topups_pending),
    { name: "abiye_deliveries", help: "Paid delivery / partner-shop orders by stage",
      values: ["waiting_courier", "to_pick_up", "on_the_way", "at_partner_shops", "locked"].map((k) => [{ stage: k }, num(d[k])]) },
    byLabel("abiye_deliveries_late", "Late deliveries (delivery monitor limits)", "kind", s.deliveries_late, ["not_dispatched", "not_picked_up", "delivery_late", "not_collected"]),
    one("abiye_delivered_today", "Deliveries / partner-shop pickups completed today", s.delivered_today),
    one("abiye_couriers_online", "Couriers on duty now", s.couriers_online),
    one("abiye_couriers_active", "Active courier accounts", s.couriers_active),
    one("abiye_wrong_pins_today", "Wrong PINs entered today (courier and Business apps)", s.wrong_pins_today),
    one("abiye_support_open", "Open support tickets", s.support_open),
    one("abiye_accounts_pending_approval", "New customer accounts waiting for approval", s.accounts_pending_approval),
    one("abiye_signups_today", "Customer accounts created today", s.signups_today),
    one("abiye_customers_total", "Customer accounts", s.customers_total),
    one("abiye_products_active", "Products on sale", s.products_active),
    one("abiye_products_low_stock", "Products at or below their low-stock level", s.products_low_stock),
    one("abiye_products_out_of_stock", "Products sold out", s.products_out_of_stock),
    byLabel("abiye_notifications_24h", "Notifications (Telegram / email / phone) in the last 24 h by status", "status", s.notifications_24h, ["pending", "processing", "sent", "failed", "dead"]),
    one("abiye_notifications_backlog", "Notifications not sent after 10 minutes", s.notifications_backlog),
    one("abiye_security_high_risk_emails", "Emails that look like an attack (risk score 6+ in 24 h, not blocked) — Admin → Security", s.security_high_risk_emails),
    one("abiye_staff_signins_today", "Staff sign-ins today", s.staff_signins_today),
    one("abiye_admin_changes_15m", "Sensitive admin changes in the last 15 minutes (staff, permissions, bank accounts, settings, exports …)", s.admin_changes_15m),
    one("abiye_admin_changes_today", "Sensitive admin changes today", s.admin_changes_today),
    byLabel("abiye_security_events_15m", "Security events in the last 15 minutes by kind (failed sign-ins …)", "kind", s.security_events_15m, ["customer_login_failed", "admin_login_failed", "admin_mfa_failed", "admin_login_not_staff", "staff_customer_login", "login_blocked", "signup_blocked", "rate_limited"]),
    byLabel("abiye_security_events_24h", "Security events in the last 24 h by kind", "kind", s.security_events_24h),
    byLabel("abiye_upload_scans_24h", "Virus scans of uploads in the last 24 h by result", "result", s.upload_scans_24h, ["clean", "blocked", "unavailable"]),
    one("abiye_documents_expiring_30d", "Documents / insurance / licences expiring within 30 days", s.documents_expiring_30d),
    one("abiye_documents_expired", "Documents / insurance / licences already expired", s.documents_expired),
    byLabel("abiye_job_last_run_age_seconds", "Seconds since each daily job last ran", "job", s.cron_last_run_age_seconds),
    byLabel("abiye_job_last_ok", "1 if the job's last run succeeded", "job", s.cron_last_ok),
    one("abiye_delivery_monitor_last_check_age_seconds", "Seconds since the delivery monitor last checked (-1 = never)", s.monitor_last_scan_age_seconds),
    one("abiye_database_size_bytes", "Database size", s.database_size_bytes),
    // 0194
    one("abiye_identity_checks_pending", "People whose ID check (selfie / document) waits for review", s.identity_checks_pending),
    one("abiye_email_unverified", "Customer, courier and shop accounts that have not verified their email yet", s.email_unverified),
    one("abiye_emails_verified_today", "Emails verified today", s.emails_verified_today),
    one("abiye_activations_pending", "Accounts created by an admin and never opened (activation email not used)", s.activations_pending),
    one("abiye_accounts_deleted_today", "Accounts deleted by their holder today", s.accounts_deleted_today),
    one("abiye_accounts_deleted_month", "Accounts deleted by their holder this month", s.accounts_deleted_month),
    one("abiye_service_sla_breached", "Open service tickets (requests and incidents) past their resolution target", s.service_sla_breached),
    one("abiye_leave_pending_hr", "Leave requests waiting for HR", s.leave_pending_hr),
  ];
  return metrics;
}
