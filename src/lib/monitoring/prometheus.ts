/**
 * Grafana (0145): the numbers in Prometheus text format for Grafana Cloud's "Metrics Endpoint" scrape job (/api/metrics),
 * and the alert rules file. The numbers are the same ones the heartbeat sends to New Relic (collectMetrics), and the
 * alerts are the same list (activeAlerts): one series abiye_alert{alert="<key>"} per alert type — the count of items when
 * active, else 0 — with the title, severity, summary, IDs, details, what to do and the admin link as labels, so Grafana's
 * Telegram message reads as before. Totals and IDs only — never names, phones, emails or order contents.
 */
import { ALERTS, activeAlerts } from "./alerts";
import { collectMetrics, detailLabel, idLabel, type Metric, alertLink } from "./metrics";

const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n");

/** An active alert always has details (an empty label shows as "[no value]" in the Telegram message). */
const NO_DETAILS = "–";

export function toPrometheus(snapshot: Record<string, unknown>, adminBase = "", extraDetails: Record<string, string> = {}): string {
  const metrics: Metric[] = collectMetrics(snapshot);
  const active = new Map(activeAlerts(snapshot).map((a) => [a.key, a]));
  const base = adminBase.replace(/\/$/, "");
  metrics.push({
    name: "abiye_alert",
    help: "Monitoring alerts: items each alert is about (0 = fine), with IDs, details of the latest items and the admin link",
    values: Object.entries(ALERTS).map(([key, def]) => {
      const a = active.get(key);
      const ids = a ? idLabel(a.ids) : "";
      return [{
        alert: key, title: def.title, severity: def.severity,
        summary: a ? def.summary(a.count, ids) : "", ids, details: a ? (extraDetails[key] || detailLabel(key, a.items, a.ids.length) || a.ids.join(", ") || NO_DETAILS) : "",
        action: def.action, link: alertLink(def.page, base),
      }, a?.count ?? 0];
    }),
  });
  metrics.push({ name: "abiye_alerts_active", help: "How many alerts are active", values: [[null, active.size]] });
  const out: string[] = [];
  for (const m of metrics) {
    out.push(`# HELP ${m.name} ${m.help}`, `# TYPE ${m.name} ${m.type ?? "gauge"}`);
    for (const [labels, v] of m.values) {
      const l = labels ? `{${Object.entries(labels).map(([k, val]) => `${k}="${esc(val)}"`).join(",")}}` : "";
      out.push(`${m.name}${l} ${Number.isFinite(v) ? v : 0}`);
    }
  }
  out.push("# HELP abiye_up 1 when the website could read the database", "# TYPE abiye_up gauge", "abiye_up 1");
  return out.join("\n") + "\n";
}

/** How long an alert must last before Grafana sends it (avoids messages for a minute-long blip). */
const WAIT: Record<string, string> = { late: "5m", no_courier_online: "15m", notifications_backlog: "15m" };
const q = (s: string) => `'${s.replace(/'/g, "''")}'`;

/**
 * Grafana alert rules (Prometheus rule format, "Alerting → Alert rules → Import"): one rule per alert type plus
 * "Website or database down". The names, labels and annotations match the Telegram message template in docs/GRAFANA.md.
 */
export function grafanaAlertRules(): string {
  const lines = [
    "# Abiye alert rules for Grafana Cloud (made by the website from the same alert list New Relic shows).",
    "# Grafana → Alerting → Alert rules → More → Import (Import to Grafana-managed rules) → this file → your Prometheus",
    "# data source (grafanacloud-…-prom) → folder Abiye → Import. Importing again replaces the \"abiye\" group. See docs/GRAFANA.md.",
    "groups:",
    "  - name: abiye",
    "    interval: 1m",
    "    rules:",
    "      - alert: Website or database down",
    "        expr: 'max(abiye_up) < 1 or absent(abiye_up)'",
    "        for: 5m",
    "        labels:",
    "          severity: critical",
    "          app: abiye",
    "        annotations:",
    "          summary: 'The website cannot be reached or cannot read the database.'",
    "          action: 'Check Vercel (deployments) and Supabase (project status).'",
  ];
  for (const [key, def] of Object.entries(ALERTS)) {
    lines.push(
      `      - alert: ${q(def.title)}`,
      `        expr: ${q(`abiye_alert{alert="${key}"} > 0`)}`,
      `        for: ${WAIT[key] ?? "0m"}`,
      "        labels:",
      `          severity: ${def.severity}`,
      "          app: abiye",
      "        annotations:",
      "          summary: '{{ $labels.summary }}'",
      "          details: '{{ $labels.details }}'",
      "          action: '{{ $labels.action }}'",
      "          link: '{{ $labels.link }}'",
    );
  }
  return lines.join("\n") + "\n";
}
