"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { dispatchReceiptArchive } from "@/lib/email/archive";
import { dispatchCustomerEmails } from "@/lib/email/dispatch";
import { dispatchCustomerPush } from "@/lib/push/dispatch";
import { dispatchGroup, dispatchNotifications, groupConfig, securityTelegramConfig, telegramConfig } from "@/lib/telegram/dispatch";
import { ensureShopsWebhook, shopsBotToken } from "@/lib/telegram/shops";
import { rateLimitAll } from "@/lib/security/rate-limit";
import { dbError, fail, ok, type ActionResult } from "./result";

export async function sendTestNotification(): Promise<ActionResult> {
  await requirePermission("settings.manage");
  if (!telegramConfig()) return fail("The orders & payments group is not configured (TELEGRAM_BOT_TOKEN / TELEGRAM_ADMIN_CHAT_ID).");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("admin_queue_test_notification");
  if (error) return dbError(error);
  const r = await dispatchGroup(false, 20); // send now so the admin sees the result immediately
  revalidatePath("/admin/notifications");
  return r.failed ? fail("Test message could not be delivered — see the error below.") : ok("Test message sent to the orders & payments group.");
}

export async function sendSecurityTest(): Promise<ActionResult> {
  await requirePermission("settings.manage");
  if (!securityTelegramConfig()) return fail("The security group is not configured (TELEGRAM_SECURITY_BOT_TOKEN / TELEGRAM_SECURITY_CHAT_ID).");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("admin_queue_security_test");
  if (error) return dbError(error);
  const r = await dispatchGroup(true, 20);
  revalidatePath("/admin/notifications");
  return r.failed ? fail("Test message could not be delivered — see the error below.") : ok("Test message sent to the security group.");
}

export async function retryNotification(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requirePermission("settings.manage");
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
  await requirePermission("settings.manage");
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

/** Telegram alerts for payments / top-ups waiting for approval (off by default: only approved payments are sent). */
export async function savePendingPaymentAlerts(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requirePermission("settings.manage");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("admin_set_pending_payment_alerts", { p_on: fd.get("pending_payments") === "on" });
  if (error) return dbError(error);
  revalidatePath("/admin/notifications");
  return ok("Saved.");
}

/** Grafana metrics token (Super Admin): a new random token is shown ONCE; only its fingerprint is stored. */
export async function createMetricsToken(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requirePermission("settings.manage");
  if (ctx.role !== "super_admin") return fail("Only the Super Admin can do this.");
  const remove = fd.get("remove") === "1";
  const { randomBytes, createHash } = await import("node:crypto");
  const token = randomBytes(30).toString("base64url"); // 40 characters
  const { error } = await (await createSupabaseServerClient()).rpc("admin_set_metrics_token", {
    p_hash: (remove ? null : createHash("sha256").update(token).digest("hex")) as unknown as string,
  });
  if (error) return dbError(error);
  revalidatePath("/admin/notifications");
  return ok(remove ? "Grafana token removed — the metrics link no longer answers."
    : `Your Grafana token (copy it now — it is shown only once):\n${token}\n\nIn Grafana's Metrics Endpoint: Basic authentication, user name grafana, password = this token.`);
}

/** Test message for the receipts, support or delivery group. */
export async function sendGroupTest(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requirePermission("settings.manage");
  const raw = fd.get("group");
  const group = raw === "delivery" || raw === "receipts" || raw === "support" || raw === "operations" ? raw : null;
  if (!group) return fail("Invalid request.");
  if (!groupConfig(group)) {
    const v = group.toUpperCase();
    return fail(`The ${group} group is not configured (TELEGRAM_${v}_BOT_TOKEN / TELEGRAM_${v}_CHAT_ID).`);
  }
  const supabase = await createSupabaseServerClient();
  const { error } = group === "operations" ? await supabase.rpc("admin_operations_test") : await supabase.rpc("admin_queue_group_test", { p_group: group });
  if (error) return dbError(error);
  const r = await dispatchGroup(group, 20);
  revalidatePath("/admin/notifications");
  return r.failed ? fail("Test message could not be delivered — see the error below.") : ok(`Test message sent to the ${group} group.`);
}

/** Shop bot: connect it to this site again (sets the Telegram webhook). */
export async function reconnectShopsBot(): Promise<ActionResult> {
  const ctx = await requirePermission("settings.manage");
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
  await requirePermission("settings.manage");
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
