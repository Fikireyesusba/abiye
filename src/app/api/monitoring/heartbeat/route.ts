import { NextResponse } from "next/server";
import { activeAlerts } from "@/lib/monitoring/alerts";
import { pushToNewRelic } from "@/lib/monitoring/newrelic";
import { dispatchCustomerPush } from "@/lib/push/dispatch";
import { clientIpKey, rateLimit } from "@/lib/security/rate-limit";
import { getSupabasePublic } from "@/lib/supabase/public";
import { dispatchNotifications } from "@/lib/telegram/dispatch";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers });

/**
 * Monitoring heartbeat (0143): Supabase (pg_cron + pg_net) calls this every minute with a token only the database knows
 * (made when the Super Admin presses "Start monitoring"). It runs the order / delivery timers, sends the numbers to
 * New Relic and reports the active alerts; the database queues new / repeated / resolved alerts for the Monitoring group.
 */
export async function POST(request: Request) {
  if (!(await rateLimit(`monitoring-ip:${await clientIpKey()}`, 240, 3600))) return json({ error: "rate" }, 429);
  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (token.length < 32 || token.length > 200) return json({ error: "unauthorized" }, 401);
  const db = getSupabasePublic();
  const { data, error } = await db.rpc("monitoring_heartbeat", { p_token: token });
  if (error) return error.message === "forbidden" ? json({ error: "unauthorized" }, 401) : json({ error: "database" }, 503);
  const snapshot = (data ?? {}) as Record<string, unknown>;
  const alerts = activeAlerts(snapshot);
  const pushed = await pushToNewRelic(snapshot, alerts);
  const { data: queued } = await db.rpc("monitoring_report", {
    p_token: token,
    p_alerts: alerts.map((a) => ({ key: a.key, count: a.count, ids: a.ids.slice(0, 200), items: a.items.slice(0, 5) })),
    p_push_ok: pushed ? pushed.ok : undefined,
    p_push_error: pushed?.error ?? undefined,
  });
  // Validated by the database above: now send what is waiting (Telegram, phone notifications), as the order-timers job does.
  await Promise.allSettled([dispatchNotifications(20), dispatchCustomerPush(20)]);
  return json({ ok: true, alerts: alerts.length, queued: Number(queued ?? 0), new_relic: pushed ? (pushed.ok ? "sent" : "failed") : "not set up" });
}
