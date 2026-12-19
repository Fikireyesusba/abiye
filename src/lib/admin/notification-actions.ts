"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireEdit } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { dispatchReceiptArchive } from "@/lib/email/archive";
import { dispatchCustomerEmails } from "@/lib/email/dispatch";
import { dispatchCustomerPush } from "@/lib/push/dispatch";
import { dispatchGroup, dispatchNotifications, GROUP_ENV, groupConfig, TELEGRAM_GROUPS, type TelegramGroup } from "@/lib/telegram/dispatch";
import { ensureShopsWebhook, shopsBotToken } from "@/lib/telegram/shops";
import { rateLimitAll } from "@/lib/security/rate-limit";
import { getServerEnv } from "@/lib/env";
import { dbError, fail, ok, type ActionResult } from "./result";

export async function retryNotification(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("settings.manage");
  const id = z.coerce.number().int().positive().safeParse(fd.get("id"));
  if (!id.success) return fail("Invalid request.");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("admin_retry_notification", { p_id: id.data });
  if (error) return dbError(error);
  // Re-send through whichever channel the message belongs to.
  const results = await Promise.allSettled([dispatchNotifications(20), dispatchCustomerEmails(20), dispatchCustomerPush(20), dispatchReceiptArchive(10)]);
  const failed = results.reduce((n, r) => n + (r.status === "fulfilled" ? r.value.failed : 1), 0);
  revalidatePath("/admin/notifications");
  return failed ? fail("Still failing — see the error below.") : ok("Message re-sent.");
}

/** Retry every failed message at once (customer messages and both Telegram groups). */
export async function retryAllFailed(): Promise<ActionResult> {
  await requireEdit("settings.manage");
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_notifications", { p_limit: 1000 });
  if (error) return dbError(error);
  const ids = (data ?? []).filter((r) => r.status === "failed" || (r.status === "dead" && !r.last_error?.startsWith("skipped"))).map((r) => r.id).slice(0, 200);
  if (!ids.length) return ok("Nothing to retry.");
  let queued = 0;
  for (const id of ids) {
    const { error: e } = await supabase.rpc("admin_retry_notification", { p_id: id });
    if (!e) queued++;
  }
  const results = await Promise.allSettled([dispatchNotifications(50), dispatchCustomerEmails(50), dispatchCustomerPush(50), dispatchReceiptArchive(20)]);
  const failed = results.reduce((n, r) => n + (r.status === "fulfilled" ? r.value.failed : 0), 0);
  revalidatePath("/admin/notifications");
  revalidatePath("/admin", "layout");
  return failed ? fail(`${queued} message(s) retried — ${failed} still failing. See the error next to each.`) : ok(`${queued} message(s) retried and sent.`);
}

/**
 * Monitoring (Super Admin, 0143): Supabase calls this website every minute (heartbeat) — timers, New Relic numbers and the
 * Monitoring group's alerts. The address is this site's main address (APP_URL); the database makes its own token.
 */
export async function startMonitoring(): Promise<ActionResult> {
  const ctx = await requireEdit("settings.manage");
  if (ctx.role !== "super_admin") return fail("Only the Super Admin can do this.");
  // The address Supabase will call: the site's main address after any redirect (abiye.site → www.abiye.site), because the
  // database's web client does not follow redirects.
  let url = getServerEnv().APP_URL.replace(/\/$/, "");
  try {
    const res = await fetch(`${url}/api/monitoring/heartbeat`, { method: "POST", redirect: "follow", signal: AbortSignal.timeout(8000) });
    if (res.url) url = new URL(res.url).origin;
  } catch { /* keep APP_URL */ }
  const { error } = await (await createSupabaseServerClient()).rpc("admin_monitoring_start", { p_url: url });
  if (error) return error.message === "invalid_request" ? fail(`The site address (${url}) must be https.`) : dbError(error);
  revalidatePath("/admin/notifications");
  return ok("Monitoring started — the first check arrives within a minute.");
}

export async function stopMonitoring(): Promise<ActionResult> {
  const ctx = await requireEdit("settings.manage");
  if (ctx.role !== "super_admin") return fail("Only the Super Admin can do this.");
  const { error } = await (await createSupabaseServerClient()).rpc("admin_monitoring_stop");
  if (error) return dbError(error);
  revalidatePath("/admin/notifications");
  return ok("Monitoring stopped.");
}

/**
 * Grafana metrics link token (Super Admin, 0145): made by the database, shown once (only its fingerprint is stored).
 * Grafana's Metrics Endpoint scrape job uses it as the Basic-auth password.
 */
export async function createMetricsToken(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requireEdit("settings.manage");
  if (ctx.role !== "super_admin") return fail("Only the Super Admin can do this.");
  const supabase = await createSupabaseServerClient();
  if (fd.get("remove") === "1") {
    const { error } = await supabase.rpc("admin_remove_metrics_token");
    if (error) return dbError(error);
    revalidatePath("/admin/notifications");
    return ok("Grafana token removed — the metrics link no longer answers.");
  }
  const { data, error } = await supabase.rpc("admin_create_metrics_token");
  if (error || !data) return error ? dbError(error) : fail("Could not create the token.");
  revalidatePath("/admin/notifications");
  return ok(`Your Grafana token (copy it now — it is shown only once):\n${data}\n\nIn Grafana → Connections → your "abiye" Metrics Endpoint scrape job: Basic authentication, user name grafana, password = this token → Test connection → Save.`);
}

/** Test message for any staff group. */
export async function sendGroupTest(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("settings.manage");
  const raw = String(fd.get("group") ?? "");
  const group = (TELEGRAM_GROUPS as readonly string[]).includes(raw) ? (raw as TelegramGroup) : null;
  if (!group) return fail("Invalid request.");
  if (!groupConfig(group)) {
    const e = GROUP_ENV[group];
    return fail(`The ${group} group is not configured (${e.token} / ${e.chat}).`);
  }
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("admin_queue_group_test", { p_group: group });
  if (error) return dbError(error);
  const r = await dispatchGroup(group, 20);
  revalidatePath("/admin/notifications");
  return r.failed ? fail("Test message could not be delivered — see the error below.") : ok(`Test message sent to the ${group} group.`);
}

/** Shop bot: connect it to this site again (sets the Telegram webhook). */
export async function reconnectShopsBot(): Promise<ActionResult> {
  const ctx = await requireEdit("settings.manage");
  if (!(await rateLimitAll([[`shops-bot-hook:${ctx.userId}`, 10, 3600]]))) return fail("Too many tries. Please wait a while.");
  if (!shopsBotToken()) return fail("No shop bot — set TELEGRAM_SHOPS_BOT_TOKEN in Vercel and redeploy.");
  if (!(await ensureShopsWebhook(true))) return fail("Telegram refused or could not be reached. Check the token in Vercel (no spaces), redeploy, then try again.");
  revalidatePath("/admin/notifications");
  return ok("Shop bot connected — people who tap Start now get an answer.");
}

/**
 * Remove sent / failed notifications of a date range (Warsaw days, inclusive) — only after this admin
 * downloaded their Excel export in the last 30 minutes (checked by the database). Waiting messages are kept.
 */
export async function clearNotifications(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("settings.manage");
  const from = String(fd.get("from") ?? "");
  const to = String(fd.get("to") ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || to < from) return fail("Choose the dates (from ≤ to).");
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_clear_notifications", { p_from: from, p_to: to });
  if (error) {
    if (error.message === "invalid_request") return fail("Download the Excel export of these dates first (same or wider dates), then clear within 30 minutes.");
    return dbError(error);
  }
  revalidatePath("/admin/notifications");
  return ok(`Cleared ${data} notification${data === 1 ? "" : "s"} from ${from} to ${to}. Messages still waiting were kept.`);
}
