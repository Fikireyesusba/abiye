/**
 * Monitoring alerts (0143, 0145): which numbers count as a problem, and how each one is worded. The website works them out
 * from the database snapshot every minute. Grafana sends them to Telegram from the abiye_alert series of /api/metrics
 * (prometheus.ts: title, summary, IDs, details, action, link as labels; one rule per alert in grafanaAlertRules()).
 * New Relic gets abiye.alert for its dashboard; the admin panel lists them (private.monitoring_alerts).
 * Sign-in alerts are never sent (0141: no sign-in messages).
 */
import { ALERT_PAGES, idList, itemList, map, num, type AlertItem } from "./metrics";

export type Severity = "critical" | "warning" | "info";
export type AlertDef = { title: string; severity: Severity; summary: (count: number, ids: string) => string; action: string; page: string };

const withIds = (ids: string, label = "") => (ids ? ` — ${label}${ids}` : "");

export const ALERTS: Record<string, AlertDef> = {
  payments_waiting_1h: { title: "Payment waiting too long", severity: "warning", page: ALERT_PAGES.payments_waiting_1h,
    summary: (n, ids) => `${n} payment(s) waiting more than an hour for verification${withIds(ids, "order(s): ")}`, action: "Admin → Payments → verify or reject." },
  topups_waiting_1h: { title: "Top-up waiting", severity: "warning", page: ALERT_PAGES.topups_waiting_1h,
    summary: (n, ids) => `${n} wallet top-up(s) waiting more than an hour${withIds(ids)}`, action: "Admin → Wallet." },
  no_courier_30m: { title: "Paid orders without a courier", severity: "warning", page: ALERT_PAGES.no_courier_30m,
    summary: (n, ids) => `${n} paid order(s) without a courier for 30+ minutes${withIds(ids)}`, action: "Couriers & delivery → Dispatch." },
  no_courier_online: { title: "No courier online", severity: "warning", page: ALERT_PAGES.waiting_courier,
    summary: (n, ids) => `No courier is on duty and ${n} order(s) are waiting${withIds(ids)}`, action: "Call the couriers." },
  late: { title: "Late deliveries", severity: "warning", page: ALERT_PAGES.late,
    summary: (n, ids) => `${n} delivery / pickup order(s) are late${withIds(ids)}`, action: "Admin → Delivery monitor → Now." },
  locked: { title: "Orders locked by wrong PINs", severity: "critical", page: ALERT_PAGES.locked,
    summary: (n, ids) => `${n} order(s) locked after 5 wrong PINs${withIds(ids)}`, action: "Call the courier / shop and customer; re-assign the courier to unlock." },
  wrong_pins: { title: "Many wrong PINs today", severity: "warning", page: "/admin/delivery-monitor?tab=log",
    summary: (n) => `${n} wrong PINs entered today in the courier / Business apps.`, action: "Admin → Delivery monitor → App log." },
  sold_out: { title: "Products sold out", severity: "warning", page: ALERT_PAGES.sold_out,
    summary: (n, ids) => `${n} product(s) sold out${withIds(ids, "SKU: ")}`, action: "Admin → Inventory (restock)." },
  low_stock: { title: "Products low on stock", severity: "info", page: ALERT_PAGES.low_stock,
    summary: (n, ids) => `${n} product(s) at or below their low-stock level${withIds(ids, "SKU: ")}`, action: "Admin → Inventory." },
  documents_expiring: { title: "Documents expiring", severity: "info", page: ALERT_PAGES.documents_expiring,
    summary: (n, ids) => `${n} document(s) / insurance / licence(s) expire within 30 days${withIds(ids, "User ID / plate: ")}`, action: "Admin → Users → Expiring documents." },
  documents_expired: { title: "Documents expired", severity: "warning", page: ALERT_PAGES.documents_expired,
    summary: (n, ids) => `${n} document(s) / insurance / licence(s) have expired${withIds(ids, "User ID / plate: ")}`, action: "Renew and upload the new copy." },
  notifications_backlog: { title: "Notifications stuck", severity: "warning", page: "/admin/notifications",
    summary: (n) => `${n} Telegram / email / phone notification(s) not sent after 10 minutes.`, action: "Admin → Notifications (check the bot settings)." },
  notifications_dead: { title: "Notifications failing", severity: "warning", page: "/admin/notifications",
    summary: (n) => `${n} notification(s) failed for good in the last 24 h.`, action: "Admin → Notifications → Retry." },
  jobs_late: { title: "Daily job did not run", severity: "warning", page: "/admin/notifications",
    summary: (_n, ids) => `A daily job has not run for more than 26 hours${withIds(ids, "job: ")}.`, action: "Vercel → Settings → Cron Jobs." },
  suspicious_emails: { title: "Suspicious email (possible attack)", severity: "critical", page: ALERT_PAGES.suspicious_emails,
    summary: (n, ids) => `${n} email(s) look like an attack (many failed sign-ins / codes) and are not blocked${withIds(ids, "User ID(s): ")}`, action: "Admin → Security → Active alerts: block the email or mark it reviewed." },
  refunds_due_1d: { title: "Money to give back", severity: "warning", page: ALERT_PAGES.refunds_due_1d,
    summary: (n, ids) => `${n} order(s) cancelled after payment, not refunded for a day${withIds(ids)}`, action: "Open the cancelled order → Refunds (money back)." },
  accounts_waiting_2h: { title: "Accounts waiting for approval", severity: "info", page: ALERT_PAGES.accounts_waiting_2h,
    summary: (n, ids) => `${n} new customer account(s) waiting for approval for 2+ hours${withIds(ids, "User ID(s): ")}`, action: "Admin → Account approvals." },
  identity_waiting_1d: { title: "ID check waiting", severity: "warning", page: ALERT_PAGES.identity_waiting_1d,
    summary: (n, ids) => `${n} ID check(s) waiting more than a day for review${withIds(ids, "User ID(s): ")}`, action: "Admin → Users → ID checks: approve or reject." },
  activation_waiting_7d: { title: "Account never activated", severity: "info", page: ALERT_PAGES.activation_waiting_7d,
    summary: (n, ids) => `${n} account(s) created by an admin were not opened for 7+ days${withIds(ids, "User ID(s): ")}`, action: "Open the account → Send the activation email again." },
  service_sla_breached: { title: "Tickets past their target", severity: "warning", page: ALERT_PAGES.service_sla_breached,
    summary: (n, ids) => `${n} open ticket(s) are past their resolution target${withIds(ids)}`, action: "Service portal → resolve or update the ticket." },
  leave_waiting_hr_2d: { title: "Leave waiting for HR", severity: "info", page: ALERT_PAGES.leave_waiting_hr_2d,
    summary: (n, ids) => `${n} leave request(s) approved by the manager wait 2+ days for HR${withIds(ids, "User ID(s): ")}`, action: "HR portal → Leave: approve or reject." },
  database_size: { title: "Database nearly full", severity: "warning", page: "/admin",
    summary: (n) => `Database is ${Math.round(n / 1_000_000)} MB (free plan limit 500 MB).`, action: "Upgrade Supabase or clear old data." },
};

/**
 * Never sent as monitoring alerts: sign-ins (0141), and what the Monitoring group already gets as its own message
 * (critical admin changes, blocked uploads / scan problems). They stay in New Relic.
 */
const NOT_SENT = new Set(["signin_customer", "signin_staff", "admin_changes", "waiting_courier"]);
const DB_LIMIT = 450_000_000;
const JOB_LATE_SECONDS = 93_600;

export type ActiveAlert = { key: string; count: number; ids: string[]; items: AlertItem[] };

/** The alerts active now (count > 0), from the database snapshot (metrics_snapshot + alert_details). */
export function activeAlerts(s: Record<string, unknown>): ActiveAlert[] {
  const ids = map(s.alert_ids);
  const details = map(s.alert_details);
  const out: ActiveAlert[] = [];
  const add = (key: string, count: number, list: string[] = [], items: AlertItem[] = []) => { if (count > 0) out.push({ key, count, ids: list, items }); };
  for (const key of Object.keys(ALERT_PAGES)) {
    if (NOT_SENT.has(key) || !ALERTS[key]) continue;
    const list = idList(ids[key]);
    add(key, list.length, list, itemList(details[key]));
  }
  const waiting = idList(ids.waiting_courier);
  if (waiting.length && num(s.couriers_online) < 1) add("no_courier_online", waiting.length, waiting, itemList(details.waiting_courier));
  if (num(s.wrong_pins_today) > 3) add("wrong_pins", num(s.wrong_pins_today));
  add("notifications_backlog", num(s.notifications_backlog));
  add("notifications_dead", num(map(s.notifications_24h).dead));
  const lateJobs = Object.entries(map(s.cron_last_run_age_seconds)).filter(([, v]) => num(v) > JOB_LATE_SECONDS).map(([k]) => k).sort();
  add("jobs_late", lateJobs.length, lateJobs);
  if (num(s.database_size_bytes) > DB_LIMIT) add("database_size", num(s.database_size_bytes));
  return out;
}
