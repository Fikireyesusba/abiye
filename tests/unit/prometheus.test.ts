import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { alertTime, detailLabel, toPrometheus } from "@/lib/monitoring/prometheus";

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
    for (const l of text.split("\n").filter((x) => x && !x.startsWith("#") && !x.startsWith("abiye_alert{"))) expect(l).toMatch(/^abiye_[a-z0-9_]+(\{[a-z_]+="[A-Za-z0-9_-]+"\})? -?\d+(\.\d+)?$/);
  });
  it("alerts carry IDs and a link — never an email", () => {
    const t = toPrometheus({ alert_ids: { signin_customer: ["459631", "no account"], sold_out: ["SMP-HC-001"], late: Array.from({ length: 12 }, (_, i) => `ET-100${i + 10}`),
      suspicious_emails: ["evil@example.com"] } }, "https://operations.abiye.site");
    expect(t).toContain('abiye_alert{alert="signin_customer",ids="459631, no account",details="",link="https://operations.abiye.site/admin/security"} 2');
    expect(t).toContain('abiye_alert{alert="sold_out",ids="SMP-HC-001",details="",link="https://operations.abiye.site/admin/inventory?filter=low"} 1');
    expect(t).toContain("+2 more\"");
    expect(t).not.toContain("@");
    for (const l of t.split("\n").filter((x) => x.startsWith("abiye_alert{"))) expect(l).toMatch(/^abiye_alert\{alert="[a-z0-9_]+",ids="[A-Za-z0-9 ,_.+-]*",details="[^"]*",link="[^"]+"\} \d+$/);
  });
  it("alerts carry details: Warsaw time, item, user, who (role) and reason", () => {
    expect(alertTime("2026-12-09T13:03:00Z")).toBe("09 Dec 14:03");
    const t = toPrometheus({
      alert_ids: { signin_staff: ["361237"], admin_changes: ["361237"], late: ["ET-10012", "ET-10013"] },
      alert_details: {
        signin_staff: [{ at: "2026-12-09T13:03:00Z", what: "failed staff sign-in", ref: "network ab12cd", user: "361237", role: "Operations", reason: "wrong two-step code" }],
        admin_changes: [{ at: "2026-12-09T13:05:00Z", what: "update:bank_accounts", user: "bank account", by: "100200", role: "Super Admin", reason: "changed: account_number" }],
        late: [{ at: "2026-12-09T12:00:00Z", what: "Addis Ababa", ref: "ET-10013", user: "459631", by: "700800", role: "courier", reason: "delivery is late" }],
      },
    });
    expect(t).toContain('details="09 Dec 14:03 · network ab12cd · failed staff sign-in · user 361237 · (Operations) · wrong two-step code"');
    expect(t).toContain('details="09 Dec 14:05 · Changed — Bank account · user bank account · by 100200 (Super Admin) · changed: account_number"');
    expect(t).toContain('details="09 Dec 13:00 · ET-10013 · Addis Ababa · user 459631 · by 700800 (courier) · delivery is late\\n… and 1 more"');
  });
  it("details are short and cannot carry markup or quotes", () => {
    const items = Array.from({ length: 9 }, () => ({ at: "2026-12-09T13:03:00Z", what: '<b>"x"</b>\n&', reason: "r".repeat(500) }));
    const d = detailLabel("late", items, 9);
    expect(d.split("\n")).toHaveLength(6);
    expect(d).toMatch(/… and 4 more$/);
    expect(d).not.toMatch(/[<>&"]/);
    expect(d.length).toBeLessThanOrEqual(1000);
  });
  it("every Grafana panel and alert rule uses a metric the website sends", () => {
    const known = new Set(text.split("\n").filter((l) => l.startsWith("# TYPE ")).map((l) => l.split(" ")[2]));
    const files = [readFileSync("docs/grafana/abiye-dashboard.json", "utf8"), readFileSync("docs/grafana/abiye-alert-rules.yaml", "utf8")];
    const used = new Set(files.flatMap((f) => f.match(/abiye_[a-z0-9_]+/g) ?? []));
    for (const m of used) expect(known, m).toContain(m);
    expect(files[1].match(/- alert:/g)?.length).toBe(25);
  });
});
