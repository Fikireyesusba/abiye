/**
 * The monitoring dashboard (0143, 0145): one list of pages and panels that builds both files, so Grafana and New Relic
 * show exactly the same pages, panels, order and numbers.
 * - New Relic: "Dashboards → Import dashboard" (NRQL; the metrics are "abiye.<name>", sent by the heartbeat).
 * - Grafana: "Dashboards → New → Import" (PromQL; the metrics are "abiye_<name>", read from /api/metrics).
 * Both are downloaded from Admin → Notifications → Telegram groups & alerts → Monitoring.
 */
type Viz = "number" | "bars" | "line" | "alerts";
/** metric = name without the "abiye" prefix; by = the label each bar shows. */
type Widget = { title: string; viz: Viz; metric: string; by?: string; width?: number };

export const DASHBOARD_PAGES: { name: string; widgets: Widget[] }[] = [
  { name: "Shop today", widgets: [
    { title: "Website reporting (1 = yes)", viz: "number", metric: "up" },
    { title: "Revenue today (ETB)", viz: "number", metric: "revenue_today_etb" },
    { title: "Revenue this month (ETB)", viz: "number", metric: "revenue_month_etb" },
    { title: "Paid orders today", viz: "number", metric: "orders_paid_today" },
    { title: "Payments to verify", viz: "number", metric: "payments_pending" },
    { title: "Oldest waiting payment (minutes)", viz: "number", metric: "payments_oldest_pending_minutes" },
    { title: "Top-ups to verify", viz: "number", metric: "topups_pending" },
    { title: "Orders by status", viz: "bars", metric: "orders", by: "status", width: 6 },
    { title: "Revenue today over time (ETB)", viz: "line", metric: "revenue_today_etb", width: 6 },
  ] },
  { name: "Deliveries", widgets: [
    { title: "Deliveries by stage", viz: "bars", metric: "deliveries", by: "stage", width: 6 },
    { title: "Late deliveries by problem", viz: "bars", metric: "deliveries_late", by: "kind", width: 6 },
    { title: "Couriers online", viz: "number", metric: "couriers_online" },
    { title: "Delivered today", viz: "number", metric: "delivered_today" },
    { title: "Wrong PINs today", viz: "number", metric: "wrong_pins_today" },
    { title: "Couriers online over time", viz: "line", metric: "couriers_online", width: 6 },
  ] },
  { name: "Customers, stock, support, documents", widgets: [
    { title: "Accounts waiting for approval", viz: "number", metric: "accounts_pending_approval" },
    { title: "Sign-ups today", viz: "number", metric: "signups_today" },
    { title: "Customers", viz: "number", metric: "customers_total" },
    { title: "Open support tickets", viz: "number", metric: "support_open" },
    { title: "Products low on stock", viz: "number", metric: "products_low_stock" },
    { title: "Products sold out", viz: "number", metric: "products_out_of_stock" },
    { title: "Documents expiring (30 days)", viz: "number", metric: "documents_expiring_30d" },
    { title: "Documents expired", viz: "number", metric: "documents_expired" },
  ] },
  { name: "Accounts, service desk, HR", widgets: [
    { title: "ID checks to review", viz: "number", metric: "identity_checks_pending" },
    { title: "Emails not verified", viz: "number", metric: "email_unverified" },
    { title: "Emails verified today", viz: "number", metric: "emails_verified_today" },
    { title: "Accounts never activated", viz: "number", metric: "activations_pending" },
    { title: "Accounts deleted today", viz: "number", metric: "accounts_deleted_today" },
    { title: "Accounts deleted this month", viz: "number", metric: "accounts_deleted_month" },
    { title: "Tickets past their target", viz: "number", metric: "service_sla_breached" },
    { title: "Leave waiting for HR", viz: "number", metric: "leave_pending_hr" },
    { title: "Emails not verified over time", viz: "line", metric: "email_unverified", width: 6 },
    { title: "Tickets past their target over time", viz: "line", metric: "service_sla_breached", width: 6 },
  ] },
  { name: "System, money back, security", widgets: [
    { title: "Active alerts (IDs)", viz: "alerts", metric: "alert", width: 12 },
    { title: "Notifications not sent after 10 min", viz: "number", metric: "notifications_backlog" },
    { title: "Notifications (24 h) by status", viz: "bars", metric: "notifications_24h", by: "status" },
    { title: "Virus scans (24 h)", viz: "bars", metric: "upload_scans_24h", by: "result" },
    { title: "Seconds since each daily job ran", viz: "bars", metric: "job_last_run_age_seconds", by: "job" },
    { title: "Database size (bytes)", viz: "number", metric: "database_size_bytes" },
    { title: "Money still to give back (ETB)", viz: "number", metric: "refunds_due_etb" },
    { title: "Refunded this month (ETB)", viz: "number", metric: "refunds_month_etb" },
    { title: "Cancelled after payment (month)", viz: "number", metric: "orders_cancelled_after_payment_month" },
    { title: "High-risk emails", viz: "number", metric: "security_high_risk_emails" },
    { title: "Staff sign-ins today", viz: "number", metric: "staff_signins_today" },
    { title: "Admin changes today", viz: "number", metric: "admin_changes_today" },
    { title: "Security events (24 h)", viz: "bars", metric: "security_events_24h", by: "kind", width: 6 },
  ] },
];

/** Metric names (Prometheus style, abiye_*) the dashboard reads: each one must be sent to both tools (unit test). */
export const dashboardMetrics = () => [...new Set(DASHBOARD_PAGES.flatMap((p) => p.widgets.map((w) => `abiye_${w.metric}`)))];

/** Places the panels on a 12-column grid, 3 rows high, left to right (the same layout in both tools). */
function layout(widgets: Widget[]) {
  let column = 0;
  let row = 0;
  return widgets.map((w) => {
    const width = w.width ?? 3;
    if (column + width > 12) { column = 0; row += 3; }
    const at = { column, row, width };
    column += width;
    return { w, ...at };
  });
}

// ------------------------------------------------------------ New Relic (NRQL)
const W = "FROM Metric WHERE app = 'abiye'";
export function nrql(w: Widget): string {
  const m = `abiye.${w.metric}`;
  switch (w.viz) {
    case "number": return `SELECT latest(${m}) ${W}`;
    case "bars": return `SELECT latest(${m}) ${W} FACET ${w.by}`;
    case "line": return `SELECT latest(${m}) ${W} TIMESERIES 15 minutes SINCE 1 day ago`;
    case "alerts": return `SELECT latest(abiye.alert) AS 'items', latest(ids) ${W} FACET alert SINCE 5 minutes ago`;
  }
}
const NR_VIZ: Record<Viz, string> = { number: "viz.billboard", bars: "viz.bar", line: "viz.line", alerts: "viz.table" };

export function newRelicDashboard(accountId: number) {
  return {
    name: "Abiye",
    description: "Abiye shop, deliveries, stock, documents and system health (sent by the website every minute). Same as the Grafana dashboard.",
    permissions: "PUBLIC_READ_WRITE",
    pages: DASHBOARD_PAGES.map((p) => ({
      name: p.name,
      widgets: layout(p.widgets).map(({ w, column, row, width }) => ({
        title: w.title,
        layout: { column: column + 1, row: row + 1, width, height: 3 },
        visualization: { id: NR_VIZ[w.viz] },
        rawConfiguration: { nrqlQueries: [{ accountIds: [accountId], query: nrql(w) }] },
      })),
    })),
  };
}

// ------------------------------------------------------------ Grafana (PromQL)
export function promql(w: Widget): string {
  const m = `abiye_${w.metric}`;
  switch (w.viz) {
    case "number": case "line": return `max(${m})`;
    case "bars": return `max by (${w.by}) (${m})`;
    case "alerts": return "max by (alert, ids) (abiye_alert) > 0";
  }
}
const DS = { type: "prometheus", uid: "${DS_PROMETHEUS}" };

function grafanaPanel(w: Widget, id: number, x: number, y: number, width: number) {
  const gridPos = { x: x * 2, y, w: width * 2, h: 6 };
  const target = { refId: "A", datasource: DS, expr: promql(w), instant: w.viz !== "line", range: w.viz === "line",
    ...(w.by ? { legendFormat: `{{${w.by}}}` } : {}), ...(w.viz === "alerts" ? { format: "table" } : {}) };
  const base = { id, title: w.title, datasource: DS, gridPos, targets: [target] };
  switch (w.viz) {
    case "number": return { ...base, type: "stat", options: { reduceOptions: { calcs: ["lastNotNull"], fields: "", values: false }, colorMode: "none", graphMode: "none", textMode: "value" } };
    case "bars": return { ...base, type: "bargauge", options: { orientation: "horizontal", displayMode: "basic", reduceOptions: { calcs: ["lastNotNull"], fields: "", values: false }, showUnfilled: true } };
    case "line": return { ...base, type: "timeseries", options: { legend: { showLegend: false } } };
    case "alerts": return { ...base, type: "table", transformations: [{ id: "organize", options: { excludeByName: { Time: true }, renameByName: { alert: "Alert", ids: "IDs", Value: "Items" } } }] };
  }
}

export function grafanaDashboard() {
  const panels: Record<string, unknown>[] = [];
  let id = 1;
  let y = 0;
  for (const p of DASHBOARD_PAGES) {
    panels.push({ id: id++, type: "row", title: p.name, collapsed: false, gridPos: { x: 0, y, w: 24, h: 1 }, panels: [] });
    y += 1;
    const placed = layout(p.widgets);
    for (const { w, column, row, width } of placed) panels.push(grafanaPanel(w, id++, column, y + row * 2, width));
    y += (Math.max(...placed.map((x) => x.row)) / 3 + 1) * 6;
  }
  return {
    __inputs: [{ name: "DS_PROMETHEUS", label: "Prometheus (Grafana Cloud)", type: "datasource", pluginId: "prometheus", pluginName: "Prometheus" }],
    title: "Abiye",
    description: "Abiye shop, deliveries, stock, documents and system health (read from the website every minute). Same as the New Relic dashboard.",
    uid: "abiye-overview",
    tags: ["abiye"],
    timezone: "browser",
    refresh: "1m",
    time: { from: "now-24h", to: "now" },
    schemaVersion: 39,
    version: 1,
    editable: true,
    panels,
  };
}
