import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { toPrometheus } from "@/lib/monitoring/prometheus";

describe("Grafana metrics (Prometheus text)", () => {
  const text = toPrometheus({
    orders_by_status: { confirmed: 3, out_for_delivery: 1 }, revenue_today_etb: "1850.00", payments_pending: 2,
    deliveries: { waiting_courier: 1, on_the_way: 1 }, deliveries_late: { not_picked_up: 1 },
    security_events_24h: { admin_login_failed: 4 }, cron_last_run_age_seconds: { "expire-orders": 3600 }, documents_expired: 1,
    refunds_due_etb: "6800.00", security_high_risk_emails: 1, admin_changes_15m: 2,
  });
  it("one line per value, with HELP / TYPE, labels and every order status", () => {
    for (const line of [
      "# TYPE abiye_orders gauge", 'abiye_orders{status="confirmed"} 3', 'abiye_orders{status="expired"} 0',
      "abiye_revenue_today_etb 1850", "abiye_payments_pending 2", 'abiye_deliveries{stage="waiting_courier"} 1', 'abiye_deliveries{stage="locked"} 0',
      'abiye_deliveries_late{kind="not_picked_up"} 1', 'abiye_deliveries_late{kind="delivery_late"} 0',
      'abiye_security_events_24h{kind="admin_login_failed"} 4', 'abiye_job_last_run_age_seconds{job="expire-orders"} 3600',
      "abiye_documents_expired 1", "abiye_up 1", "abiye_refunds_due_etb 6800", "abiye_security_high_risk_emails 1", "abiye_admin_changes_15m 2",
    ]) expect(text).toContain(line);
  });
  it("only numbers — nothing personal can appear", () => {
    for (const l of text.split("\n").filter((x) => x && !x.startsWith("#"))) expect(l).toMatch(/^abiye_[a-z0-9_]+(\{[a-z_]+="[A-Za-z0-9_-]+"\})? -?\d+(\.\d+)?$/);
  });
  it("every Grafana panel and alert rule uses a metric the website sends", () => {
    const known = new Set(text.split("\n").filter((l) => l.startsWith("# TYPE ")).map((l) => l.split(" ")[2]));
    const files = [readFileSync("docs/grafana/abiye-dashboard.json", "utf8"), readFileSync("docs/grafana/abiye-alert-rules.yaml", "utf8")];
    const used = new Set(files.flatMap((f) => f.match(/abiye_[a-z0-9_]+/g) ?? []));
    for (const m of used) expect(known, m).toContain(m);
    expect(files[1].match(/- alert:/g)?.length).toBe(23);
  });
});
