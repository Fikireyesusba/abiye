import { describe, expect, it, vi } from "vitest";
import { activeAlerts, ALERTS } from "@/lib/monitoring/alerts";
import { dashboardMetrics, grafanaDashboard, newRelicDashboard } from "@/lib/monitoring/dashboard";
import { grafanaAlertRules, toPrometheus } from "@/lib/monitoring/prometheus";
import { alertTime, collectMetrics, detailLabel } from "@/lib/monitoring/metrics";
import { buildMessage } from "@/lib/telegram/format";

vi.mock("server-only", () => ({}));

const snap = {
  orders_by_status: { confirmed: 3, out_for_delivery: 1 }, revenue_today_etb: "1850.00", payments_pending: 2,
  deliveries: { waiting_courier: 1, on_the_way: 1 }, deliveries_late: { not_picked_up: 1 },
  security_events_24h: { admin_login_failed: 4 }, cron_last_run_age_seconds: { "expire-orders": 3600, notifications: 100000 }, documents_expired: 1,
  refunds_due_etb: "6800.00", security_high_risk_emails: 1, admin_changes_15m: 2, couriers_online: 0, wrong_pins_today: 5,
  alert_ids: { signin_customer: ["459631"], sold_out: ["SMP-HC-001"], low_stock: ["SKU-2"], documents_expired: ["AA-1234"], waiting_courier: ["ET-10001"],
    late: Array.from({ length: 12 }, (_, i) => `ET-100${i + 10}`), admin_changes: ["100200"] },
  alert_details: { sold_out: [{ at: "2026-12-09T13:03:00Z", what: "sold out", ref: "SMP-HC-001", reason: "stock 0" }] },
};

describe("monitoring numbers (New Relic)", () => {
  const metrics = collectMetrics(snap);
  const value = (name: string, label?: Record<string, string>) =>
    metrics.find((m) => m.name === name)?.values.find(([l]) => JSON.stringify(l) === JSON.stringify(label ?? null))?.[1];
  it("totals with labels and every order status", () => {
    expect(value("abiye_orders", { status: "confirmed" })).toBe(3);
    expect(value("abiye_orders", { status: "expired" })).toBe(0);
    expect(value("abiye_revenue_today_etb")).toBe(1850);
    expect(value("abiye_deliveries", { stage: "locked" })).toBe(0);
    expect(value("abiye_refunds_due_etb")).toBe(6800);
  });
  it("labels are short words only — nothing personal", () => {
    for (const m of metrics) for (const [l] of m.values) for (const v of Object.values(l ?? {})) expect(v).toMatch(/^[A-Za-z0-9_-]+$/);
  });
});

describe("monitoring alerts", () => {
  const alerts = activeAlerts(snap);
  const keys = alerts.map((a) => a.key);
  it("stock, documents, late deliveries, no courier online, wrong PINs and late jobs are alerts", () => {
    for (const k of ["sold_out", "low_stock", "documents_expired", "late", "no_courier_online", "wrong_pins", "jobs_late"]) expect(keys).toContain(k);
    expect(alerts.find((a) => a.key === "jobs_late")?.ids).toEqual(["notifications"]);
    expect(alerts.find((a) => a.key === "late")?.count).toBe(12);
  });
  it("sign-ins and admin changes are not monitoring alerts (they have their own place)", () => {
    for (const k of ["signin_customer", "signin_staff", "admin_changes", "waiting_courier"]) expect(keys).not.toContain(k);
  });
  it("every alert has words and an admin page", () => {
    for (const a of alerts) expect(ALERTS[a.key]?.page).toMatch(/^\/admin/);
  });
  it("Telegram: started / still active / resolved, with details and the admin link", () => {
    const row = (payload: Record<string, unknown>) => ({ id: 1, event_type: "monitoring_alert", attachment_bucket: null, attachment_path: null, payload });
    const fire = buildMessage(row({ alert: "sold_out", state: "firing", count: 1, ids: ["SMP-HC-001"], since: "2026-12-09T13:03:00Z", at: "2026-12-09T13:04:00Z",
      items: [{ at: "2026-12-09T13:03:00Z", what: "sold out", ref: "SMP-HC-001", reason: "stock 0" }] }), "https://ops.example").text;
    for (const t of ["🚨 <b>PRODUCTS SOLD OUT</b>", "1 product(s) sold out — SKU: SMP-HC-001", "09.12.2026 14:03 · SMP-HC-001 · sold out · stock 0",
      "Admin → Inventory (restock).", "https://ops.example/admin/inventory?filter=low"]) expect(fire).toContain(t);
    const again = buildMessage(row({ alert: "late", state: "repeat", count: 2, ids: ["ET-1", "ET-2"], since: "2026-12-09T13:03:00Z" }), "https://x").text;
    expect(again).toContain("🔁 <b>STILL ACTIVE: LATE DELIVERIES</b>");
    const fixed = buildMessage(row({ alert: "late", state: "resolved", count: 0, since: "2026-12-09T13:03:00Z", at: "2026-12-09T15:00:00Z" }), "https://x").text;
    expect(fixed).toContain("✅ <b>RESOLVED: LATE DELIVERIES</b>");
    expect(fixed).toContain("Nothing to do — it is fixed.");
  });
});

describe("alert details", () => {
  it("Warsaw time, item, user, who (role) and reason", () => {
    expect(alertTime("2026-12-09T13:03:00Z")).toBe("09.12.2026 14:03");
    expect(detailLabel("signin_staff", [{ at: "2026-12-09T13:03:00Z", what: "failed staff sign-in", ref: "network ab12cd", user: "361237", role: "Operations", reason: "wrong two-step code" }], 1))
      .toBe("09.12.2026 14:03 · network ab12cd · failed staff sign-in · user 361237 · (Operations) · wrong two-step code");
    expect(detailLabel("admin_changes", [{ at: "2026-12-09T13:05:00Z", what: "update:bank_accounts", user: "bank account", by: "100200", role: "Super Admin", reason: "changed: account_number" }], 1))
      .toBe("09.12.2026 14:05 · Changed — Bank account · user bank account · by 100200 (Super Admin) · changed: account_number");
    expect(detailLabel("late", [{ at: "2026-12-09T12:00:00Z", what: "Addis Ababa", ref: "ET-10013", user: "459631", by: "700800", role: "courier", reason: "delivery is late" }], 2))
      .toBe("09.12.2026 13:00 · ET-10013 · Addis Ababa · user 459631 · by 700800 (courier) · delivery is late\n… and 1 more");
  });
  it("details are short and cannot carry markup or quotes", () => {
    const items = Array.from({ length: 9 }, () => ({ at: "2026-12-09T13:03:00Z", what: '<b>"x"</b>\n&', reason: "r".repeat(500) }));
    const d = detailLabel("late", items, 9);
    expect(d.split("\n")).toHaveLength(6);
    expect(d).toMatch(/… and 4 more$/);
    expect(d).not.toMatch(/[<>&"]/);
    expect(d.length).toBeLessThanOrEqual(1000);
  });
});

describe("the same dashboard in New Relic and Grafana", () => {
  it("uses only metrics the website sends, with the account ID in every New Relic query", () => {
    const sent = new Set([...collectMetrics(snap).map((m) => m.name), "abiye_alert", "abiye_up", "abiye_alerts_active"]);
    for (const m of dashboardMetrics()) expect(sent, m).toContain(m);
    const d = newRelicDashboard(1234567);
    const queries = d.pages.flatMap((p) => p.widgets.flatMap((w) => w.rawConfiguration.nrqlQueries));
    expect(queries.length).toBeGreaterThan(20);
    for (const q of queries) { expect(q.accountIds).toEqual([1234567]); expect(q.query).toContain("app = 'abiye'"); }
    for (const p of d.pages) for (const w of p.widgets) expect(w.layout.column + w.layout.width).toBeLessThanOrEqual(13);
  });
  it("Grafana has the same pages and panels, in the same order, on the 24-column grid", () => {
    const nr = newRelicDashboard(1);
    const g = grafanaDashboard();
    const rows = g.panels.filter((p) => p.type === "row").map((p) => p.title);
    expect(rows).toEqual(nr.pages.map((p) => p.name));
    expect(g.panels.filter((p) => p.type !== "row").map((p) => p.title)).toEqual(nr.pages.flatMap((p) => p.widgets.map((w) => w.title)));
    for (const p of g.panels) {
      const pos = p.gridPos as { x: number; w: number };
      expect(pos.x + pos.w).toBeLessThanOrEqual(24);
    }
    const sent = new Set(toPrometheus(snap).split("\n").filter((l) => l.startsWith("# TYPE ")).map((l) => l.split(" ")[2]));
    for (const m of JSON.stringify(g).match(/abiye_[a-z0-9_]+/g) ?? []) expect(sent, m).toContain(m);
  });
});

describe("Grafana metrics link (Prometheus text)", () => {
  const text = toPrometheus(snap, "https://operations.abiye.site");
  it("the same numbers as New Relic, one line per value", () => {
    for (const line of ["# TYPE abiye_orders gauge", 'abiye_orders{status="confirmed"} 3', 'abiye_orders{status="expired"} 0',
      "abiye_revenue_today_etb 1850", "abiye_payments_pending 2", 'abiye_deliveries_late{kind="not_picked_up"} 1', "abiye_up 1"]) expect(text).toContain(line);
    for (const l of text.split("\n").filter((x) => x && !x.startsWith("#") && !x.startsWith("abiye_alert{"))) expect(l).toMatch(/^abiye_[a-z0-9_]+(\{[a-z_]+="[A-Za-z0-9_-]+"\})? -?\d+(\.\d+)?$/);
  });
  it("one alert series per alert type: active ones with count, IDs, summary and link; others 0", () => {
    const lines = text.split("\n").filter((l) => l.startsWith("abiye_alert{"));
    expect(lines).toHaveLength(Object.keys(ALERTS).length);
    const sold = lines.find((l) => l.includes('alert="sold_out"'))!;
    expect(sold).toContain('title="Products sold out"');
    expect(sold).toContain('ids="SMP-HC-001"');
    expect(sold).toContain('summary="1 product(s) sold out — SKU: SMP-HC-001"');
    expect(sold).toContain('link="https://operations.abiye.site/admin/inventory?filter=low"');
    expect(sold).toMatch(/ 1$/);
    expect(lines.find((l) => l.includes('alert="payments_waiting_1h"'))).toMatch(/ids="",.* 0$/);
    expect(lines.find((l) => l.includes('alert="no_courier_online"'))).toMatch(/ 1$/);
    expect(text).not.toContain("signin_customer");
    expect(text).not.toContain("@");
  });
  it("an active alert always has details (never [no value] in Telegram); stuck notifications list their kind", () => {
    const busy = { ...snap, notifications_backlog: 2 };
    const line = (t: string, k: string) => t.split("\n").find((l) => l.startsWith("abiye_alert{") && l.includes(`alert="${k}"`))!;
    expect(line(toPrometheus(busy), "notifications_backlog")).toMatch(/details="–".* 2$/);
    expect(line(toPrometheus(busy, "", { notifications_backlog: "Telegram: admin action ×2" }), "notifications_backlog")).toContain('details="Telegram: admin action ×2"');
    expect(line(toPrometheus(busy), "payments_waiting_1h")).toContain('details=""');
  });
  it("the alert rules file has one rule per alert type plus website down, matching the message template", () => {
    const y = grafanaAlertRules();
    expect(y.match(/^ {6}- alert:/gm)).toHaveLength(Object.keys(ALERTS).length + 1);
    expect(y).toContain("expr: 'max(abiye_up) < 1 or absent(abiye_up)'");
    expect(y).toContain(`expr: 'abiye_alert{alert="sold_out"} > 0'`);
    expect(y).toContain("summary: '{{ $labels.summary }}'");
    for (const m of y.match(/abiye_[a-z0-9_]+/g) ?? []) expect(text).toContain(`# TYPE ${m} `);
  });
});

describe("New Relic payload", async () => {
  const { toNewRelic } = await import("@/lib/monitoring/newrelic");
  it("gauges named abiye.*, labels as attributes, alerts with IDs, up = 1", () => {
    const [batch] = toNewRelic(snap, activeAlerts(snap), 1_700_000_000_000);
    expect(batch.common.attributes).toEqual({ app: "abiye" });
    expect(batch.metrics).toContainEqual({ name: "abiye.payments_pending", type: "gauge", value: 2 });
    expect(batch.metrics).toContainEqual({ name: "abiye.orders", type: "gauge", value: 3, attributes: { status: "confirmed" } });
    expect(batch.metrics).toContainEqual({ name: "abiye.alert", type: "gauge", value: 1, attributes: { alert: "sold_out", ids: "SMP-HC-001" } });
    expect(batch.metrics).toContainEqual({ name: "abiye.up", type: "gauge", value: 1 });
    expect(JSON.stringify(batch)).not.toContain("@");
  });
});
