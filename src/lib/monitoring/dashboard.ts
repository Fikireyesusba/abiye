/**
 * New Relic dashboard (0143) for "Dashboards → Import dashboard": the same pages the Grafana dashboard had. Built with the
 * person's account ID (New Relic needs it in every query); downloaded from Admin → Notifications → Monitoring.
 */
type Widget = { title: string; viz: "billboard" | "line" | "bar" | "table"; query: string; width?: number; height?: number };

const W = "FROM Metric WHERE app = 'abiye'";
const latest = (m: string) => `SELECT latest(${m}) ${W}`;
const facet = (m: string, by: string) => `SELECT latest(${m}) ${W} FACET ${by}`;

export const DASHBOARD_PAGES: { name: string; widgets: Widget[] }[] = [
  { name: "Shop today", widgets: [
    { title: "Website reporting (1 = yes)", viz: "billboard", query: latest("abiye.up") },
    { title: "Revenue today (ETB)", viz: "billboard", query: latest("abiye.revenue_today_etb") },
    { title: "Revenue this month (ETB)", viz: "billboard", query: latest("abiye.revenue_month_etb") },
    { title: "Paid orders today", viz: "billboard", query: latest("abiye.orders_paid_today") },
    { title: "Payments to verify", viz: "billboard", query: latest("abiye.payments_pending") },
    { title: "Oldest waiting payment (minutes)", viz: "billboard", query: latest("abiye.payments_oldest_pending_minutes") },
    { title: "Top-ups to verify", viz: "billboard", query: latest("abiye.topups_pending") },
    { title: "Orders by status", viz: "bar", query: facet("abiye.orders", "status"), width: 6 },
    { title: "Revenue today over time (ETB)", viz: "line", query: `SELECT latest(abiye.revenue_today_etb) ${W} TIMESERIES 15 minutes SINCE 1 day ago`, width: 6 },
  ] },
  { name: "Deliveries", widgets: [
    { title: "Deliveries by stage", viz: "bar", query: facet("abiye.deliveries", "stage"), width: 6 },
    { title: "Late deliveries by problem", viz: "bar", query: facet("abiye.deliveries_late", "kind"), width: 6 },
    { title: "Couriers online", viz: "billboard", query: latest("abiye.couriers_online") },
    { title: "Delivered today", viz: "billboard", query: latest("abiye.delivered_today") },
    { title: "Wrong PINs today", viz: "billboard", query: latest("abiye.wrong_pins_today") },
    { title: "Couriers online over time", viz: "line", query: `SELECT latest(abiye.couriers_online) ${W} TIMESERIES 15 minutes SINCE 1 day ago`, width: 6 },
  ] },
  { name: "Customers, stock, support, documents", widgets: [
    { title: "Accounts waiting for approval", viz: "billboard", query: latest("abiye.accounts_pending_approval") },
    { title: "Sign-ups today", viz: "billboard", query: latest("abiye.signups_today") },
    { title: "Customers", viz: "billboard", query: latest("abiye.customers_total") },
    { title: "Open support tickets", viz: "billboard", query: latest("abiye.support_open") },
    { title: "Products low on stock", viz: "billboard", query: latest("abiye.products_low_stock") },
    { title: "Products sold out", viz: "billboard", query: latest("abiye.products_out_of_stock") },
    { title: "Documents expiring (30 days)", viz: "billboard", query: latest("abiye.documents_expiring_30d") },
    { title: "Documents expired", viz: "billboard", query: latest("abiye.documents_expired") },
  ] },
  { name: "System, money back, security", widgets: [
    { title: "Active alerts (IDs)", viz: "table", query: `SELECT latest(abiye.alert) AS 'items', latest(ids) ${W} FACET alert SINCE 5 minutes ago`, width: 12 },
    { title: "Notifications not sent after 10 min", viz: "billboard", query: latest("abiye.notifications_backlog") },
    { title: "Notifications (24 h) by status", viz: "bar", query: facet("abiye.notifications_24h", "status") },
    { title: "Virus scans (24 h)", viz: "bar", query: facet("abiye.upload_scans_24h", "result") },
    { title: "Seconds since each daily job ran", viz: "bar", query: facet("abiye.job_last_run_age_seconds", "job") },
    { title: "Database size (bytes)", viz: "billboard", query: latest("abiye.database_size_bytes") },
    { title: "Money still to give back (ETB)", viz: "billboard", query: latest("abiye.refunds_due_etb") },
    { title: "Refunded this month (ETB)", viz: "billboard", query: latest("abiye.refunds_month_etb") },
    { title: "Cancelled after payment (month)", viz: "billboard", query: latest("abiye.orders_cancelled_after_payment_month") },
    { title: "High-risk emails", viz: "billboard", query: latest("abiye.security_high_risk_emails") },
    { title: "Staff sign-ins today", viz: "billboard", query: latest("abiye.staff_signins_today") },
    { title: "Admin changes today", viz: "billboard", query: latest("abiye.admin_changes_today") },
    { title: "Security events (24 h)", viz: "bar", query: facet("abiye.security_events_24h", "kind"), width: 6 },
  ] },
];

/** Metric names the dashboard reads (for the unit test: each one must be sent). */
export const dashboardMetrics = () => [...new Set(DASHBOARD_PAGES.flatMap((p) => p.widgets.flatMap((w) => w.query.match(/abiye\.[a-z0-9_]+/g) ?? [])))];

export function newRelicDashboard(accountId: number) {
  return {
    name: "Abiye",
    description: "Abiye shop, deliveries, stock, documents and system health (sent by the website every minute).",
    permissions: "PUBLIC_READ_WRITE",
    pages: DASHBOARD_PAGES.map((p) => {
      let column = 1;
      let row = 1;
      return {
        name: p.name,
        widgets: p.widgets.map((w) => {
          const width = w.width ?? 3;
          const height = w.height ?? 3;
          if (column + width > 13) { column = 1; row += 3; }
          const layout = { column, row, width, height };
          column += width;
          return { title: w.title, layout, visualization: { id: `viz.${w.viz}` }, rawConfiguration: { nrqlQueries: [{ accountIds: [accountId], query: w.query }] } };
        }),
      };
    }),
  };
}
