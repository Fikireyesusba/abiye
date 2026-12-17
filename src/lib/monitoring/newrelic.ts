import "server-only";
import { getServerEnv } from "@/lib/env";
import { collectMetrics, idLabel, type Metric } from "./metrics";
import type { ActiveAlert } from "./alerts";

/**
 * New Relic Metric API (0143): every minute the numbers go to New Relic as gauges named "abiye.<name>" (e.g.
 * abiye.payments_pending) with the labels as attributes, plus abiye.alert (one per active alert: alert, ids) and abiye.up.
 * EU accounts (licence key starting "eu") use the EU endpoint. Totals and IDs only — never names, phones or emails.
 */
type NrMetric = { name: string; type: "gauge"; value: number; attributes?: Record<string, string> };

export function metricApiUrl(key: string): string {
  return getServerEnv().NEW_RELIC_METRIC_API_URL
    ?? (key.toLowerCase().startsWith("eu") ? "https://metric-api.eu.newrelic.com/metric/v1" : "https://metric-api.newrelic.com/metric/v1");
}

export function toNewRelic(snapshot: Record<string, unknown>, alerts: ActiveAlert[], at = Date.now()) {
  const metrics: NrMetric[] = [];
  const add = (m: Metric) => {
    for (const [labels, v] of m.values) {
      metrics.push({ name: m.name.replace(/^abiye_/, "abiye."), type: "gauge", value: Number.isFinite(v) ? v : 0, ...(labels ? { attributes: labels } : {}) });
    }
  };
  collectMetrics(snapshot).forEach(add);
  for (const a of alerts) metrics.push({ name: "abiye.alert", type: "gauge", value: a.count, attributes: { alert: a.key, ids: idLabel(a.ids) } });
  metrics.push({ name: "abiye.alerts_active", type: "gauge", value: alerts.length });
  metrics.push({ name: "abiye.up", type: "gauge", value: 1 });
  return [{ common: { timestamp: at, "interval.ms": 60_000, attributes: { app: "abiye" } }, metrics }];
}

/** Sends the numbers; returns whether New Relic took them (null = no licence key, nothing sent). */
export async function pushToNewRelic(snapshot: Record<string, unknown>, alerts: ActiveAlert[]): Promise<{ ok: boolean; error?: string } | null> {
  const key = getServerEnv().NEW_RELIC_LICENSE_KEY;
  if (!key) return null;
  try {
    const res = await fetch(metricApiUrl(key), {
      method: "POST",
      headers: { "Content-Type": "application/json", "Api-Key": key },
      body: JSON.stringify(toNewRelic(snapshot, alerts)),
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 202 || res.ok) return { ok: true };
    return { ok: false, error: res.status === 403 || res.status === 401 ? `New Relic refused the licence key (${res.status})` : `New Relic answered ${res.status}` };
  } catch (e) {
    return { ok: false, error: e instanceof Error && e.name === "TimeoutError" ? "New Relic did not answer in 10 s" : "Could not reach New Relic" };
  }
}
