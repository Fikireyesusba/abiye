import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle2, XCircle } from "lucide-react";
import { ActionForm } from "@/components/admin/action-form";
import { PageHeader, Panel, SubTabs, Table, Td, fieldClass, pickTab } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { createMetricsToken, clearNotifications, retryAllFailed, retryNotification, reconnectShopsBot, startMonitoring, stopMonitoring, sendGroupTest } from "@/lib/admin/notification-actions";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { describe } from "@/lib/telegram/format";
import { archivePastReceipts, saveReceiptArchive, sendArchiveTest } from "@/lib/admin/archive-actions";
import { Input } from "@/components/ui/input";
import { requirePermission } from "@/lib/auth/guards";
import { formatDateTime, zoneDayStartIso, zoneToday } from "@/lib/datetime";
import { getServerEnv } from "@/lib/env";
import { ALERTS } from "@/lib/monitoring/alerts";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { GROUP_ENV, groupConfig, ownGroupConfig, type TelegramGroup } from "@/lib/telegram/dispatch";
import { shopsBotStatus } from "@/lib/telegram/shops";
import { emailConfigured } from "@/lib/email/dispatch";
import { pushConfigured, pushSetupProblems } from "@/lib/push/dispatch";
import { getSiteSettings } from "@/lib/catalog/settings";
import { VapidKeyGenerator } from "@/components/admin/vapid-keys";

export const metadata: Metadata = { title: "Notifications" };
export const maxDuration = 60; // "Send past receipts" keeps emailing for up to ~50 s

type Row = { id: number; channel: string; event_type: string; status: "pending" | "processing" | "sent" | "failed" | "dead"; attempts: number; max_attempts: number;
  last_error: string | null; created_at: string; sent_at: string | null; reference: string | null };
/** The six staff groups (0141, 0145), in the order they are shown. Which message goes where: private.telegram_group. */
const GROUPS: { key: TelegramGroup; letter: string; title: string; gets: string }[] = [
  { key: "support", letter: "A", title: "Support tickets", gets: "Every new ticket (customers, couriers, shop users and visitors' technical issues), customer replies and ratings, new accounts to approve, courier / shop applications and requests, internal requests and tickets moved between queues." },
  { key: "orders", letter: "B", title: "Orders", gets: "New orders only: once the payment is verified (or paid with balance / online), with every product, its shop and price. No order or delivery status changes." },
  { key: "payments", letter: "C", title: "Payments (Finance)", gets: "Every manual payment waiting for approval: the products (each with its shop), the customer, the amount, the bank reference and the receipt. Resubmitted receipts, the receipt file of every verified / rejected payment, wallet top-ups, online payments to check and refunds." },
  { key: "exports", letter: "D", title: "Data export (Excel)", gets: "A copy of every Excel export (the file itself), with who exported it." },
  { key: "monitoring", letter: "E", title: "Security", gets: "Accounts locked after 3 wrong passwords, blocked uploads (virus scan), critical admin changes (permissions, staff, bank accounts, settings, blocked emails, data resets, wallet adjustments), and promotion changes. No sign-in messages. Monitoring problems come from Grafana to its own group (see below)." },
  { key: "delivery", letter: "F", title: "Deliveries (operations)", gets: "Problems to act on: a shop that has not accepted in time, a shop that cancelled (refund needed), no courier accepted — with the customer's and the shop's phone." },
];
const CATEGORIES = [
  ...GROUPS.map((g) => ({ key: g.key, label: `${g.letter}. ${g.title}`, hint: g.gets, group: g.key })),
  { key: "shops", label: "Shops", hint: "Paid orders sent to each shop's own Telegram (shop bot)", group: "shops" },
  { key: "customers", label: "Customer messages", hint: "Emails and phone notifications to customers, receipt-archive emails", group: "customers" },
] as const;
const SUPPORT_EVENTS = ["support_ticket", "support_reply", "support_rating", "support_test", "account_pending", "partner_application", "partner_request", "internal_ticket", "ticket_level"];
const PAYMENT_EVENTS = ["new_order", "payment_resubmitted", "payment_rejected", "receipt_record", "receipts_test", "payments_test", "wallet_topup", "topup_verified", "topup_rejected", "online_payment_review", "order_refunded"];
const MONITORING_EVENTS = ["security_event", "security_alert", "admin_action", "security_test", "account_locked", "promotion_alert", "delivery_pin_alert", "document_expiry", "low_stock", "out_of_stock", "stock_test"];
function categoryOf(r: Pick<Row, "channel" | "event_type">): (typeof CATEGORIES)[number]["key"] {
  if (r.channel !== "telegram" || r.event_type === "notification_copy") return "customers";
  if (r.event_type.startsWith("shop_")) return "shops";
  if (SUPPORT_EVENTS.includes(r.event_type)) return "support";
  if (PAYMENT_EVENTS.includes(r.event_type)) return "payments";
  if (r.event_type === "excel_export" || r.event_type === "exports_test") return "exports";
  if (MONITORING_EVENTS.includes(r.event_type)) return "monitoring";
  if (r.event_type.startsWith("ops_") || r.event_type === "operations_test") return "delivery";
  return "orders";
}
// Names in the list (the detailed name is in each Telegram message).
const LIST_LABEL: Record<string, string> = {
  security_event: "Security event", security_alert: "🚨 Security alert", admin_action: "Admin action",
  notification_copy: "Copy of a customer message", security_test: "Test message (security group)", test_message: "Test message (orders group)",
  stock_test: "Test message (stock group)", receipts_test: "Test message (receipts group)", receipt_record: "Receipt file",
  payments_test: "Test message (payments group)", exports_test: "Test message (exports group)", account_locked: "🔒 Account locked",
  operations_test: "Test message (deliveries group)", ops_shop_overdue: "Shop has not accepted", ops_shop_cancelled: "Shop cancelled", ops_no_courier: "No courier accepted",
};
const CHANNEL_LABEL: Record<string, string> = { telegram: "Telegram", email: "Email", push: "Phone", archive: "Archive email" };
const TONE = { sent: "success", pending: "secondary", processing: "info", failed: "warning", dead: "destructive" } as const;

export default async function NotificationsPage({ searchParams }: PageProps<"/admin/notifications">) {
  const ctx = await requirePermission("settings.manage");
  const env = getServerEnv();
  const receiptsBot = !!(env.TELEGRAM_RECEIPTS_BOT_TOKEN && env.TELEGRAM_RECEIPTS_CHAT_ID);
  /** How a group is connected: its own bot, an older bot it falls back to, or not at all. */
  const groupStatus = (g: TelegramGroup) => ownGroupConfig(g) ? "own"
    : !groupConfig(g) ? "none"
    : g === "monitoring" ? "security" : receiptsBot && (g === "payments" || g === "exports") ? "receipts" : "orders";
  const FALLBACK_NAME: Record<string, string> = { security: "the security bot (TELEGRAM_SECURITY_…)", receipts: "the receipts bot (TELEGRAM_RECEIPTS_…)", orders: "the orders bot" };
  const emailOn = emailConfigured();
  const pushOn = pushConfigured();
  const pushProblems = pushSetupProblems();
  const settings = await getSiteSettings();
  const supabase = await createSupabaseServerClient();
  // Search (text + Warsaw dates) or the latest 600.
  const sq = await searchParams;
  const DAY = /^\d{4}-\d{2}-\d{2}$/;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const nq = one(sq.q).trim().slice(0, 100);
  const nFrom = DAY.test(one(sq.from)) ? one(sq.from) : "";
  const nTo = DAY.test(one(sq.to)) ? one(sq.to) : "";
  const searching = !!(nq || nFrom || nTo);
  const nextDay = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
  const { data: rowsRaw } = searching
    ? await supabase.rpc("admin_notifications_search", {
        p_search: nq || undefined, p_limit: 2000,
        p_from: nFrom ? zoneDayStartIso(nFrom) : undefined, p_to: nTo ? zoneDayStartIso(nextDay(nTo)) : undefined })
    : await supabase.rpc("admin_notifications", { p_limit: 600 });
  const rows = (rowsRaw ?? []) as Row[];
  const isProblem = (r: Row) => r.status === "failed" || (r.status === "dead" && !r.last_error?.startsWith("skipped"));
  const problems = rows.filter(isProblem).length;
  const { data: archiveRaw } = await supabase.rpc("admin_receipt_archive_status");
  const archive = (archiveRaw ?? null) as { email: string | null; sent: number; waiting: number; dead: number; last_sent_at: string | null; last_error: string | null } | null;
  const [{ data: feedRaw }, { data: monitoringRaw }] = await Promise.all([
    supabase.rpc("admin_telegram_feed"),
    supabase.rpc("admin_monitoring_status"),
  ]);
  const monitoring = (monitoringRaw ?? null) as {
    running: boolean; late: boolean; url: string | null; started_at: string | null; last_heartbeat_at: string | null;
    last_push_at: string | null; last_push_ok: boolean | null; last_push_error: string | null; alerts: { key: string; count: number; fired_at: string }[];
    grafana_token?: boolean; grafana_token_at?: string | null; grafana_read_at?: string | null; grafana_late?: boolean;
  } | null;
  const newRelicKey = !!getServerEnv().NEW_RELIC_LICENSE_KEY;
  // Why the key is not used (never shows the key itself): missing in this deployment, or not a licence key.
  const rawKey = (process.env.NEW_RELIC_LICENSE_KEY ?? "").trim().replace(/^["']+|["']+$/g, "");
  const newRelicKeyProblem = newRelicKey ? null
    : !rawKey ? "NEW_RELIC_LICENSE_KEY is not in this deployment: check it is set for Production in Vercel, then Deployments → latest → ⋯ → Redeploy."
    : /^NRAK-/i.test(rawKey) ? "the key in NEW_RELIC_LICENSE_KEY is a User key (starts with NRAK-). Use the key of type INGEST - LICENSE instead, then redeploy."
    : /^NRII-/i.test(rawKey) ? "the key in NEW_RELIC_LICENSE_KEY is an Insert key (starts with NRII-). Use the key of type INGEST - LICENSE instead, then redeploy."
    : `the key in NEW_RELIC_LICENSE_KEY does not look like a licence key (${rawKey.length} characters${/["'\s]/.test(rawKey) ? ", with quotes or spaces" : ""}; expected about 40 letters and digits, often ending in NRAL). Copy the INGEST - LICENSE key again, then redeploy.`;
  const feed = (feedRaw ?? null) as { security: boolean; admin: boolean; notifications: boolean; order_progress?: boolean; pending_payments?: boolean } | null;
  const today = zoneToday();
  const monthAgo = new Date(Date.parse(`${today}T00:00:00Z`) - 30 * 86400000).toISOString().slice(0, 10);
  const sp = sq;
  const TABS = [
    { key: "messages", label: "Messages", count: problems },
    { key: "telegram", label: "Telegram groups & alerts" },
    { key: "customers", label: "Customer emails & phone" },
    { key: "archive", label: "Receipt archive" },
  ];
  const tab = pickTab(TABS, sp.tab);
  const shopBot = tab === "telegram" ? await shopsBotStatus() : null;
  const cats = CATEGORIES.map((c) => {
    const list = rows.filter((r) => categoryOf(r) === c.key);
    return { ...c, list, failed: list.filter(isProblem).length, waiting: list.filter((r) => r.status === "pending" || r.status === "processing").length };
  });
  // Opens on the first category with a failed message, else the first one.
  const cat = cats.find((c) => c.key === (Array.isArray(sp.cat) ? sp.cat[0] : sp.cat)) ?? cats.find((c) => c.failed) ?? cats[0];

  return (
    <>
      <PageHeader title="Notifications" description="Staff alerts go to your private Telegram chat; customers get emails and (if they turn them on) phone notifications. Orders are never affected if a service is down." />
      <SubTabs base="/admin/notifications" tabs={TABS} active={tab} />
      {tab === "customers" && (
      <div className="mb-6 grid gap-4 md:grid-cols-2">
        <Panel title="Customer emails">
          <p className="flex items-center gap-2 text-sm">
            {emailOn ? <CheckCircle2 className="size-5 text-success" aria-hidden /> : <XCircle className="size-5 text-destructive" aria-hidden />}
            {emailOn ? "Configured (Resend). Customers get an email at every order step." : "Not configured — set RESEND_API_KEY and EMAIL_FROM in Vercel (docs/DEPLOYMENT.md §9)."}
          </p>
        </Panel>
        <Panel title="Customer phone notifications">
          <p className="mb-3 flex items-center gap-2 text-sm">
            {pushOn ? <CheckCircle2 className="size-5 text-success" aria-hidden /> : <XCircle className="size-5 text-destructive" aria-hidden />}
            {pushOn ? "Configured. Customers can turn them on in My account and on their order page." : "Not configured yet. Create the keys below and add them to Vercel."}
          </p>
          {!pushOn && (
            <div className="mb-3 space-y-1 rounded-md bg-muted/60 p-3 text-sm">
              <p className="font-medium">What the website sees right now:</p>
              <ul className="list-disc space-y-0.5 pl-5 text-destructive">{pushProblems.map((p) => <li key={p}>{p}</li>)}</ul>
              <p className="text-muted-foreground">
                {pushProblems.length === 3
                  ? "If you already added them in Vercel: make sure “Production” is ticked for each, then Deployments → ⋯ → Redeploy."
                  : "Fix the listed variable in Vercel (Production), then Redeploy."}
              </p>
            </div>
          )}
          {!pushOn && <VapidKeyGenerator suggestedSubject={`mailto:${settings.contact.email || "orders@example.com"}`} />}
        </Panel>
      </div>
      )}
      {tab === "archive" && (
      <div className="mb-6 grid gap-4 md:grid-cols-2">
        <Panel title="Archive address">
          <p className="mb-3 flex items-center gap-2 text-sm">
            {archive?.email && emailOn ? <CheckCircle2 className="size-5 text-success" aria-hidden /> : <XCircle className="size-5 text-destructive" aria-hidden />}
            {!archive ? "Database update needed (migration 20261120000030)." : archive.email
              ? (emailOn ? <>Every verified or rejected receipt is emailed to <strong>{archive.email}</strong> with the receipt attached.</> : "Address saved, but email is not configured in Vercel yet — receipts wait in the queue.")
              : "Off. Enter an address you control (e.g. a separate Gmail used only for receipts)."}
          </p>
          {archive && (
            <ActionForm action={saveReceiptArchive} submitLabel="Save address" size="sm" className="space-y-2">
              <Input type="email" name="email" defaultValue={archive.email ?? ""} placeholder="receipts@example.com" maxLength={254} aria-label="Archive email address" />
              <p className="text-xs text-muted-foreground">Only a Super Admin can change this. The old address gets a notice when it changes, and the change is in the Activity log. Leave empty to turn archiving off.</p>
            </ActionForm>
          )}
          {archive?.email && <div className="mt-3"><ActionForm action={sendArchiveTest} submitLabel="Send test email" variant="outline" size="sm" /></div>}
        </Panel>
        <Panel title="Archive status">
          {archive ? (
            <>
              <dl className="grid grid-cols-3 gap-2 text-center text-sm">
                <div className="rounded-md bg-muted/60 p-2"><dt className="text-xs text-muted-foreground">Archived</dt><dd className="text-lg font-semibold tabular-nums">{archive.sent}</dd></div>
                <div className="rounded-md bg-muted/60 p-2"><dt className="text-xs text-muted-foreground">Waiting</dt><dd className="text-lg font-semibold tabular-nums">{archive.waiting}</dd></div>
                <div className="rounded-md bg-muted/60 p-2"><dt className="text-xs text-muted-foreground">Failed</dt><dd className={`text-lg font-semibold tabular-nums ${archive.dead ? "text-destructive" : ""}`}>{archive.dead}</dd></div>
              </dl>
              {archive.last_sent_at && <p className="mt-2 text-xs text-muted-foreground">Last archived {formatDateTime(archive.last_sent_at, "en")}</p>}
              {archive.last_error && <p className="mt-1 text-xs break-words text-destructive">Last error: {archive.last_error}</p>}
              {archive.email && (
                <details className="mt-3">
                  <summary className="cursor-pointer text-sm font-medium">Send past receipts</summary>
                  <ActionForm action={archivePastReceipts} submitLabel="Send receipts" size="sm" variant="outline" className="mt-2 flex flex-wrap items-end gap-2">
                    <label className="text-sm">Decided from<input type="date" name="from" required defaultValue="2026-01-01" max={today} className={`${fieldClass} mt-1 block`} /></label>
                    <label className="text-sm">To<input type="date" name="to" required defaultValue={today} max={today} className={`${fieldClass} mt-1 block`} /></label>
                  </ActionForm>
                  <p className="mt-1 text-xs text-muted-foreground">For receipts verified or rejected before the archive was set up. Receipts already archived are never sent twice.</p>
                </details>
              )}
            </>
          ) : <p className="text-sm text-muted-foreground">—</p>}
        </Panel>
      </div>
      )}
      {tab === "telegram" && (<>
      <div className="mb-6 grid gap-4 md:grid-cols-2">
        {GROUPS.map((g) => {
          const st = groupStatus(g.key);
          const e = GROUP_ENV[g.key];
          return (
            <Panel key={g.key} title={`${g.letter}. ${g.title}`}>
              <p className="mb-2 flex items-center gap-2 text-sm" data-testid={`group-${g.key}-status`} data-status={st}>
                {st === "none" ? <XCircle className="size-5 text-destructive" aria-hidden /> : <CheckCircle2 className="size-5 text-success" aria-hidden />}
                {st === "own" ? `Connected (${e.token} / ${e.chat}).`
                  : st === "none" ? `Not connected — create a bot and a group, then set ${e.token} and ${e.chat} in Vercel and redeploy.${g.key === "exports" ? " Until then Excel copies are not sent." : ""}`
                  : `Sent with ${FALLBACK_NAME[st]} for now. For its own group, set ${e.token} and ${e.chat} in Vercel and redeploy.`}
              </p>
              <p className="mb-3 text-xs text-muted-foreground">{g.gets}</p>
              <ActionForm action={sendGroupTest} hidden={{ group: g.key }} submitLabel="Send test message" variant="outline" size="sm" />
            </Panel>
          );
        })}
        {shopBot && <Panel title="Shop bot (paid orders to shops)">
          {(() => {
            const b = shopBot;
            const good = b.configured && b.reachable && !!b.webhookUrl && !b.lastError;
            return (
              <div className="space-y-2 text-sm" data-testid="shops-bot">
                <p className="flex items-center gap-2">
                  {good ? <CheckCircle2 className="size-5 text-success" aria-hidden /> : <XCircle className="size-5 text-destructive" aria-hidden />}
                  {!b.configured ? "No bot — set TELEGRAM_SHOPS_BOT_TOKEN in Vercel, then redeploy."
                    : !b.reachable ? "Telegram refused the token or could not be reached — check TELEGRAM_SHOPS_BOT_TOKEN in Vercel (copy it again from BotFather, no spaces), then redeploy."
                    : !b.webhookUrl ? "The bot is not connected to this site yet — press the button below."
                    : b.lastError ? "Telegram cannot reach the site — press the button below." : "Working: the bot answers when people tap Start."}
                </p>
                {b.configured && (
                  <ul className="space-y-1 text-xs text-muted-foreground">
                    <li>Bot: {b.username ? <a href={`https://t.me/${b.username}`} target="_blank" rel="noopener noreferrer" className="text-primary underline">@{b.username}</a> : "—"} {b.ownBot ? "(TELEGRAM_SHOPS_BOT_TOKEN)" : "(no shop bot set — using the orders bot TELEGRAM_BOT_TOKEN)"}</li>
                    <li>Connected to: <span className="font-mono">{b.webhookUrl ?? "nothing"}</span></li>
                    {b.pending > 0 && <li>Messages waiting at Telegram: {b.pending}</li>}
                    {b.lastError && <li className="text-destructive">Last Telegram error{b.lastErrorAt ? ` (${formatDateTime(b.lastErrorAt, "en")})` : ""}: {b.lastError}</li>}
                  </ul>
                )}
                <p className="text-xs text-muted-foreground">Shop owners choose a Telegram @username in the Business app (Shop settings → Telegram); that person taps Start in this bot once and then gets every paid order of the shop.</p>
                {b.configured && <ActionForm action={reconnectShopsBot} submitLabel="Connect the bot to this site again" variant="outline" size="sm" locked={false} />}
              </div>
            );
          })()}
        </Panel>}
      </div>
      {feed && (
        <Panel title="Monitoring (Grafana + New Relic)" className="mb-6">
          <p className="mb-3 text-sm text-muted-foreground">Each message goes to one of the six groups above. Sign-in activity and order / delivery status changes are not sent to Telegram. Problems found by monitoring — payments or top-ups waiting too long, late deliveries, orders without a courier, locked orders, <strong>sold-out and low stock</strong>, <strong>documents expiring or expired</strong>, stuck notifications, money to give back, accounts waiting, website down — are sent by <strong>Grafana</strong> to its Telegram group: 🚨 when it starts, repeated every 5 minutes while it lasts (no message when it is fixed). <strong>New Relic</strong> shows the same numbers and the same dashboard, without alerts.</p>
          {monitoring && (
            <div className="space-y-2 text-sm" data-testid="monitoring-status">
              <p>Checks every minute: <strong data-testid="monitoring-running">{monitoring.running ? "on" : "off"}</strong>
                {monitoring.running && <> — last check {monitoring.last_heartbeat_at ? formatDateTime(monitoring.last_heartbeat_at, "en") : "not yet"}
                  {monitoring.late && <span className="text-destructive"> (no check for 5 minutes: is the site address right and the site up?)</span>}</>}</p>
              <p data-testid="grafana-status">Grafana: {!monitoring.grafana_token ? <span className="text-destructive">no token yet — Grafana cannot read the numbers (create one below and put it in Grafana)</span>
                : <>token made {formatDateTime(monitoring.grafana_token_at ?? "", "en")} — {monitoring.grafana_read_at ? <>last read {formatDateTime(monitoring.grafana_read_at, "en")}</> : "not read yet"}
                  {monitoring.grafana_late && <span className="text-destructive"> (Grafana has not read the numbers for 10 minutes: check the token in its scrape job)</span>}</>}</p>
              <p>New Relic: {!newRelicKey ? <span className="text-destructive" data-testid="newrelic-key-problem">not set up — {newRelicKeyProblem}</span>
                : monitoring.last_push_at ? (monitoring.last_push_ok ? <>numbers sent {formatDateTime(monitoring.last_push_at, "en")}</>
                  : <span className="text-destructive">failed {formatDateTime(monitoring.last_push_at, "en")}: {monitoring.last_push_error}</span>)
                : "waiting for the first check"}</p>
              {monitoring.alerts.length > 0 && (
                <ul className="list-disc pl-5" data-testid="monitoring-alerts">
                  {monitoring.alerts.map((a) => <li key={a.key}>{ALERTS[a.key]?.title ?? a.key}: {a.count} — since {formatDateTime(a.fired_at, "en")}</li>)}
                </ul>
              )}
              {ctx.role === "super_admin" && (
                <div className="flex flex-wrap gap-2 border-t pt-3">
                  <ActionForm action={startMonitoring} submitLabel={monitoring.running ? "Restart monitoring" : "Start monitoring"} size="sm" variant="outline" locked={false} />
                  {monitoring.running && <ActionForm action={stopMonitoring} submitLabel="Stop monitoring" size="sm" variant="secondary" locked={false} confirm="Stop monitoring? No more New Relic numbers and no timer runs every minute until you start it again (Grafana keeps reading)." />}
                </div>
              )}
              {ctx.role === "super_admin" && (
                <div className="space-y-2 border-t pt-3" data-testid="grafana-token">
                  <p className="text-xs text-muted-foreground">Grafana metrics link: <span className="font-mono">{env.APP_URL.replace(/\/$/, "")}/api/metrics</span> (Basic authentication: user name <span className="font-mono">grafana</span>, password = the token).</p>
                  <div className="flex flex-wrap gap-2">
                    <ActionForm action={createMetricsToken} keepSuccess submitLabel={monitoring.grafana_token ? "Create a new Grafana token (the old one stops working)" : "Create Grafana token"} size="sm" variant="outline"
                      confirm={monitoring.grafana_token ? "Create a new token? Grafana stops reading until you put the new one in its scrape job." : undefined} />
                    {monitoring.grafana_token && <ActionForm action={createMetricsToken} hidden={{ remove: "1" }} submitLabel="Remove Grafana token" size="sm" variant="secondary" confirm="Remove the token? Grafana can no longer read the numbers." />}
                  </div>
                  <div className="flex flex-wrap gap-2 text-sm">
                    {/* File downloads (route handlers), not pages. */}
                    <form action="/admin/notifications/grafana-dashboard" method="get" data-testid="grafana-dashboard"><button type="submit" className="rounded-md border px-3 py-1.5 hover:bg-muted">Download the Grafana dashboard file</button></form>
                    <form action="/admin/notifications/grafana-alerts" method="get" data-testid="grafana-alerts"><button type="submit" className="rounded-md border px-3 py-1.5 hover:bg-muted">Download the Grafana alert rules file</button></form>
                  </div>
                </div>
              )}
              {ctx.role === "super_admin" && (
                <form action="/admin/notifications/newrelic-dashboard" method="get" className="flex flex-wrap items-end gap-2 border-t pt-3" data-testid="newrelic-dashboard">
                  <label className="text-sm">New Relic account ID <span className="text-xs text-muted-foreground">(top right in New Relic → your name → Administration; 6–10 digits)</span>
                    <input name="account" inputMode="numeric" pattern="[0-9]{4,12}" required className="mt-1 block h-9 rounded-md border bg-background px-2 text-sm" />
                  </label>
                  <button type="submit" className="h-9 rounded-md border px-3 text-sm hover:bg-muted">Download the New Relic dashboard file</button>
                </form>
              )}
            </div>
          )}
        </Panel>
      )}
      </>)}

      {tab === "messages" && (<>
      {ctx.role === "super_admin" && (
      <details className="mb-4 rounded-lg border bg-card p-4" data-testid="notif-export-clear">
        <summary className="flex cursor-pointer items-center gap-2 text-sm font-medium text-destructive"><Trash2 className="size-4" aria-hidden /> Clear notifications (after exporting)</summary>
        <div className="mt-3 grid gap-4 lg:grid-cols-2">
          <p className="text-sm"><span className="font-medium">1. Export</span> — download the Notifications export on{" "}
            <Link href="/admin/exports" className="text-primary underline">Excel exports</Link> with the same dates.</p>
          <ActionForm action={clearNotifications} submitLabel="Clear these notifications" variant="destructive" size="sm"
            confirm="Permanently remove the sent / failed notifications of these dates? (Allowed only after you downloaded their Excel export.)">
            <p className="text-sm font-medium">2. Clear (within 30 minutes of the export)</p>
            <div className="flex flex-wrap gap-3">
              <label className="text-sm">From<input type="date" name="from" required defaultValue={monthAgo} max={today} className={`${fieldClass} mt-1 block`} /></label>
              <label className="text-sm">To<input type="date" name="to" required defaultValue={today} max={today} className={`${fieldClass} mt-1 block`} /></label>
            </div>
            <p className="text-xs text-muted-foreground">Any dates. Messages still waiting to be sent are kept. The clearing is recorded in the Activity log.</p>
          </ActionForm>
        </div>
      </details>
      )}
      <p className="mb-3 text-sm text-muted-foreground">
        {searching ? `${rows.length} message${rows.length === 1 ? "" : "s"} found` : `The latest ${rows.length} messages`}, newest first. Pick a category above. Failed messages are retried automatically (1, 2, 4… minutes); after the last attempt press <strong>Retry</strong>.
        {problems > 0 && <span className="font-medium text-destructive"> {problems} need attention.</span>}
      </p>
      {problems > 0 && (
        <div className="mb-3 space-y-2">
          {rows.some((r) => isProblem(r) && /not enough rights|chat not found|bot was kicked|forbidden/i.test(r.last_error ?? "")) && (
            <p className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm">
              Telegram says the bot <strong>cannot post in the group</strong>. In Telegram: open the group → Edit → Administrators → Add Admin → choose the bot →
              switch every right off → Save (admins can always post). Or allow members to send messages. Then press <strong>Retry all failed</strong>.
            </p>
          )}
          <ActionForm action={retryAllFailed} submitLabel={`Retry all failed (${problems})`} variant="outline" size="sm" />
        </div>
      )}
      <form method="get" className="mb-3 flex flex-wrap items-end gap-2" data-testid="notif-search">
        <input type="hidden" name="tab" value="messages" />
        <input name="q" defaultValue={nq} placeholder="Order / job number, email, event or error" maxLength={100} aria-label="Search notifications" className={`${fieldClass} max-w-xs`} />
        <label className="text-sm">From<input type="date" name="from" defaultValue={nFrom} max={today} className={`${fieldClass} mt-1 block w-auto`} /></label>
        <label className="text-sm">To<input type="date" name="to" defaultValue={nTo} max={today} className={`${fieldClass} mt-1 block w-auto`} /></label>
        <Button type="submit" variant="outline">Search</Button>
        {searching && <Link href="/admin/notifications?tab=messages" className="pb-2 text-sm text-primary underline">Clear search</Link>}
      </form>
      <SubTabs base="/admin/notifications" param="cat" level={2} keep={{ tab: "messages", q: nq || undefined, from: nFrom || undefined, to: nTo || undefined }} active={cat.key}
        tabs={cats.map((c) => ({ key: c.key, label: c.failed ? `${c.label} · ${c.failed} failed` : c.label, count: c.list.length }))} />
      <section data-category={cat.key} className="space-y-2">
        <p className="text-xs text-muted-foreground">{cat.hint}{cat.key !== "customers" && ` · ${({ support: "Support group", orders: "Orders group", payments: "Payments group", exports: "Data export group", monitoring: "Security group", delivery: "Deliveries group", shops: "Each shop's Telegram" } as Record<string, string>)[cat.group]}`}
          {cat.waiting > 0 && <Badge variant="info" className="ml-2">{cat.waiting} waiting</Badge>}</p>
        <Table scroll head={["#", "Event", "Via", "About", "Status", "Attempts", "Created", "Last error", ""]} empty="Nothing yet.">
          {cat.list.map((r) => (
            <tr key={r.id}>
              <Td className="text-xs text-muted-foreground tabular-nums">{r.id}</Td>
              <Td>{LIST_LABEL[r.event_type] ?? describe({ id: r.id, event_type: r.event_type, payload: {}, attachment_bucket: null, attachment_path: null })[1]}</Td>
              <Td className="text-xs">{CHANNEL_LABEL[r.channel] ?? r.channel}</Td>
              <Td className="max-w-[12rem] font-mono text-xs break-all">{r.reference ?? "—"}</Td>
              <Td><Badge variant={TONE[r.status]}>{r.status === "dead" && r.last_error?.startsWith("skipped") ? "skipped" : r.status}</Badge></Td>
              <Td className="tabular-nums">{r.attempts}/{r.max_attempts}</Td>
              <Td className="text-xs text-muted-foreground">{formatDateTime(r.created_at, "en")}{r.sent_at && <span className="block">sent {formatDateTime(r.sent_at, "en")}</span>}</Td>
              <Td className="max-w-xs text-xs break-words text-destructive">{r.last_error}</Td>
              <Td>{isProblem(r) && <ActionForm action={retryNotification} hidden={{ id: String(r.id) }} submitLabel="Retry" size="sm" variant="outline" />}</Td>
            </tr>
          ))}
        </Table>
      </section>
      </>)}
    </>
  );
}
