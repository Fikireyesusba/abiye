import "server-only";
import { loadOrderBreakdown } from "@/lib/orders/breakdown";
import { surfaceUrl } from "@/lib/security/hosts";
import { after } from "next/server";
import { getServerEnv } from "@/lib/env";
import { dispatchCustomerEmails } from "@/lib/email/dispatch";
import { dispatchReceiptArchive } from "@/lib/email/archive";
import { dispatchCustomerPush } from "@/lib/push/dispatch";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { sendMedia, sendMessage, type SendResult, type TelegramConfig } from "./client";
import { buildMessage, CAPTION_LIMIT, esc, MESSAGE_LIMIT, truncate, type OutboxRow } from "./format";
import { dispatchShops, shopsBotToken } from "./shops";

const ATTACHMENT_BUCKETS = new Set(["payment-receipts"]);
const FEED_EVENTS = new Set(["notification_copy", "security_test", "receipts_test", "payments_test", "exports_test"]);

/** Orders & payments group (first bot). */
export function telegramConfig(): TelegramConfig | null {
  const env = getServerEnv();
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_ADMIN_CHAT_ID) return null;
  return { token: env.TELEGRAM_BOT_TOKEN, chatId: env.TELEGRAM_ADMIN_CHAT_ID, apiBase: env.TELEGRAM_API_BASE ?? "https://api.telegram.org" };
}

/**
 * Staff Telegram groups (0141, 0145): A support, B orders (paid orders), C payments (Finance), D exports (Excel files),
 * E monitoring (security, locked accounts, critical changes), F delivery (operations alerts: shop late / cancelled, no
 * courier). Monitoring problem alerts come from Grafana, not from here (0145). Which message goes where:
 * private.telegram_group in the database.
 */
export type TelegramGroup = "support" | "orders" | "payments" | "exports" | "monitoring" | "delivery";
export const TELEGRAM_GROUPS = ["support", "orders", "payments", "exports", "monitoring", "delivery"] as const;

/** Where each group's bot and chat come from in Vercel (older names still work, so nothing has to be renamed). */
export const GROUP_ENV: Record<TelegramGroup, { token: string; chat: string; fallback?: string }> = {
  support: { token: "TELEGRAM_SUPPORT_BOT_TOKEN", chat: "TELEGRAM_SUPPORT_CHAT_ID" },
  orders: { token: "TELEGRAM_BOT_TOKEN", chat: "TELEGRAM_ADMIN_CHAT_ID" },
  payments: { token: "TELEGRAM_PAYMENTS_BOT_TOKEN", chat: "TELEGRAM_PAYMENTS_CHAT_ID", fallback: "the receipts bot (TELEGRAM_RECEIPTS_…), else the orders group" },
  exports: { token: "TELEGRAM_EXPORTS_BOT_TOKEN", chat: "TELEGRAM_EXPORTS_CHAT_ID", fallback: "the receipts bot (TELEGRAM_RECEIPTS_…)" },
  monitoring: { token: "TELEGRAM_MONITORING_BOT_TOKEN", chat: "TELEGRAM_MONITORING_CHAT_ID", fallback: "the security bot (TELEGRAM_SECURITY_…)" },
  delivery: { token: "TELEGRAM_DELIVERY_BOT_TOKEN", chat: "TELEGRAM_DELIVERY_CHAT_ID", fallback: "TELEGRAM_OPERATIONS_…, else the orders group" },
};

function configFrom(token: string | undefined, chatId: string | undefined): TelegramConfig | null {
  if (!token || !chatId) return null;
  return { token, chatId, apiBase: getServerEnv().TELEGRAM_API_BASE ?? "https://api.telegram.org" };
}

/** The group's own bot + chat (null = not set up). */
export function ownGroupConfig(group: TelegramGroup): TelegramConfig | null {
  const env = getServerEnv();
  switch (group) {
    case "support": return configFrom(env.TELEGRAM_SUPPORT_BOT_TOKEN, env.TELEGRAM_SUPPORT_CHAT_ID);
    case "orders": return configFrom(env.TELEGRAM_BOT_TOKEN, env.TELEGRAM_ADMIN_CHAT_ID);
    case "payments": return configFrom(env.TELEGRAM_PAYMENTS_BOT_TOKEN, env.TELEGRAM_PAYMENTS_CHAT_ID);
    case "exports": return configFrom(env.TELEGRAM_EXPORTS_BOT_TOKEN, env.TELEGRAM_EXPORTS_CHAT_ID);
    case "monitoring": return configFrom(env.TELEGRAM_MONITORING_BOT_TOKEN, env.TELEGRAM_MONITORING_CHAT_ID);
    case "delivery": return configFrom(env.TELEGRAM_DELIVERY_BOT_TOKEN, env.TELEGRAM_DELIVERY_CHAT_ID)
      ?? configFrom(env.TELEGRAM_OPERATIONS_BOT_TOKEN, env.TELEGRAM_OPERATIONS_CHAT_ID);
  }
}

/**
 * Bot + chat a group's messages are sent with: its own, else the older group it replaces
 * (payments and exports: the receipts bot; monitoring: the security bot). Payments falls back to the orders
 * group last, so Finance never misses a payment. Excel files never go to the orders group.
 */
export function groupConfig(group: TelegramGroup): TelegramConfig | null {
  const env = getServerEnv();
  const receipts = configFrom(env.TELEGRAM_RECEIPTS_BOT_TOKEN, env.TELEGRAM_RECEIPTS_CHAT_ID);
  switch (group) {
    case "payments": return ownGroupConfig("payments") ?? receipts ?? ownGroupConfig("orders");
    case "exports": return ownGroupConfig("exports") ?? receipts;
    case "monitoring": return ownGroupConfig("monitoring") ?? configFrom(env.TELEGRAM_SECURITY_BOT_TOKEN, env.TELEGRAM_SECURITY_CHAT_ID);
    case "delivery": return ownGroupConfig("delivery") ?? ownGroupConfig("orders"); // operations alerts are never lost
    default: return ownGroupConfig(group);
  }
}

/** Monitoring group (security events, locked accounts, critical changes). */
export function securityTelegramConfig(): TelegramConfig | null {
  return groupConfig("monitoring");
}

/** "Open in admin" links: Super Admin address for monitoring, payments and exports, staff address otherwise. */
function adminBase(group: TelegramGroup): string {
  return surfaceUrl(group === "monitoring" || group === "payments" || group === "exports" ? "super" : "staff") ?? getServerEnv().APP_URL;
}

/** Payment alerts: what was bought, read fresh from the order (every line, delivery fee and discounts). */
const BREAKDOWN_EVENTS = new Set(["new_order", "payment_resubmitted", "payment_verified", "wallet_order_paid"]);

async function deliver(cfg: TelegramConfig, row: OutboxRow, group: TelegramGroup = "orders"): Promise<SendResult> {
  if (BREAKDOWN_EVENTS.has(row.event_type) && typeof row.payload.order_id === "string") {
    const breakdown = await loadOrderBreakdown(getSupabaseAdmin(), row.payload.order_id).catch(() => null);
    if (breakdown) row = { ...row, payload: { ...row.payload, breakdown } };
  }
  const msg = buildMessage(row, adminBase(group));
  // Excel exports: the file itself, then it is removed from storage (Telegram keeps the copy).
  if (row.event_type === "excel_export" && msg.attachment?.bucket === "excel-exports") {
    const store = getSupabaseAdmin().storage.from("excel-exports");
    const { data: blob } = await store.download(msg.attachment.path);
    if (!blob) return { ok: false, kind: "permanent", error: "Excel file no longer in storage" };
    const name = String(row.payload.file_name ?? "export.xlsx").replace(/[\\/\r\n]/g, "_").slice(0, 120);
    const res = await sendMedia(cfg, "document", blob, name, truncate(msg.text, CAPTION_LIMIT));
    if (res.ok) await store.remove([msg.attachment.path]);
    return res;
  }
  if (msg.attachment && ATTACHMENT_BUCKETS.has(msg.attachment.bucket) && msg.text.length > CAPTION_LIMIT) {
    // Too long for a photo caption (many products): the receipt with a short caption, then the full message.
    const { data: blob } = await getSupabaseAdmin().storage.from(msg.attachment.bucket).download(msg.attachment.path);
    if (blob) {
      const ext = msg.attachment.path.split(".").pop() ?? "bin";
      const name = `receipt-${row.payload.order_number ?? row.payload.number ?? row.id}.${ext}`;
      const caption = `🧾 Receipt for order ${esc(row.payload.order_number ?? "")} — details in the next message`;
      const first = await sendMedia(cfg, "document", blob, name, caption);
      if (!first.ok) return first;
    }
    return sendMessage(cfg, truncate(msg.text, MESSAGE_LIMIT));
  }
  if (msg.attachment && ATTACHMENT_BUCKETS.has(msg.attachment.bucket) && msg.text.length <= CAPTION_LIMIT) {
    const { data: blob } = await getSupabaseAdmin().storage.from(msg.attachment.bucket).download(msg.attachment.path);
    if (blob) {
      const ext = msg.attachment.path.split(".").pop() ?? "bin";
      const isImage = ext === "jpg" || ext === "png";
      // Photos are previewed inline in the chat; Telegram rejects photos > 10 MB, so send those as documents.
      const kind = isImage && blob.size <= 10 * 1024 * 1024 ? "photo" : "document";
      const res = await sendMedia(cfg, kind, blob, `receipt-${row.payload.order_number ?? row.payload.number ?? row.id}.${ext}`, msg.text);
      // A photo Telegram cannot process (e.g. odd dimensions) is retried once as a document.
      if (!res.ok && res.kind === "permanent" && kind === "photo") {
        return sendMedia(cfg, "document", blob, `receipt-${row.payload.order_number ?? row.payload.number ?? row.id}.${ext}`, msg.text);
      }
      return res;
    }
    // Receipt missing from storage: still notify (the admin link shows the order).
  }
  return sendMessage(cfg, truncate(msg.text, MESSAGE_LIMIT));
}

export interface DispatchSummary {
  configured: boolean;
  sent: number;
  failed: number;
}

/**
 * Claim due outbox rows (SKIP LOCKED — safe to run concurrently), send them,
 * record the outcome. Failures back off exponentially in the database and turn
 * "dead" after max attempts; nothing about the order itself is affected.
 */
export async function dispatchNotifications(limit = 20): Promise<DispatchSummary> {
  const results = await Promise.all([...TELEGRAM_GROUPS.map((g) => dispatchGroup(g, limit)), dispatchShops(limit)]);
  return results.reduce((a, r) => ({ configured: a.configured || r.configured, sent: a.sent + r.sent, failed: a.failed + r.failed }), { configured: false, sent: 0, failed: 0 });
}

/**
 * One group: claim its due rows (SKIP LOCKED), send, record the outcome. A group that is not set up
 * leaves its rows waiting (they expire).
 */
export async function dispatchGroup(group: TelegramGroup | boolean, limit = 20): Promise<DispatchSummary> {
  const g: TelegramGroup = group === true ? "monitoring" : group === false ? "orders" : group;
  const cfg = groupConfig(g);
  const groups = [g];
  if (!cfg) return { configured: false, sent: 0, failed: 0 };
  const db = getSupabaseAdmin();
  const { data: rows, error } = await db.rpc("claim_telegram_groups", { p_groups: groups, p_limit: limit });
  if (error) {
    console.error("[telegram] claim failed:", error.message);
    return { configured: true, sent: 0, failed: 0 };
  }
  const summary: DispatchSummary = { configured: true, sent: 0, failed: 0 };
  let rateLimited: string | null = null;
  for (const row of (rows ?? []) as OutboxRow[]) {
    // Activity-feed messages older than a day (e.g. queued before Telegram was set up) are dropped, not sent late.
    if (FEED_EVENTS.has(row.event_type) && Date.now() - Date.parse((row as OutboxRow & { created_at: string }).created_at) > 24 * 3600 * 1000) {
      await db.from("notifications_outbox").update({ status: "dead", last_error: "skipped: older than 24 h", locked_until: null }).eq("id", row.id).eq("status", "processing");
      continue;
    }
    const res: SendResult = rateLimited ? { ok: false, kind: "retry", error: rateLimited } : await deliver(cfg, row, g);
    if (!res.ok && res.kind === "rate_limited") rateLimited = `rate limited by Telegram (retry after ${res.retryAfter}s)`;
    if (!res.ok && res.kind === "permanent") console.error(`[telegram] permanent failure for outbox #${row.id}: ${res.error}`);
    await db.rpc("complete_notification", { p_id: row.id, p_success: res.ok, p_error: res.ok ? undefined : res.error });
    if (res.ok) summary.sent++;
    else summary.failed++;
  }
  return summary;
}

/** Send queued staff Telegram messages right after the current response (security events, admin actions). */
export function telegramSoon() {
  if (!TELEGRAM_GROUPS.some((g) => groupConfig(g)) && !shopsBotToken()) return;
  after(async () => {
    try {
      await dispatchNotifications(20);
    } catch (e) {
      console.error("[telegram] dispatch failed:", (e as Error).message);
    }
  });
}

/**
 * Delivery monitor + order timers: while staff, courier or shop apps are open, check for late deliveries (at most
 * every 5 minutes), ended courier rings (next courier) and shops that did not accept in time (at most every 15 s),
 * then send what was queued (Telegram + courier phone alerts). After the response; never delays the page.
 */
export async function deliveryMonitorSoon() {
  // The signed-in client is made now (cookies cannot be read inside after()); the check itself runs after the response.
  const { createSupabaseServerClient } = await import("@/lib/supabase/server");
  const supabase = await createSupabaseServerClient().catch(() => null);
  if (!supabase) return;
  after(async () => {
    try {
      const [monitor, flow] = await Promise.all([supabase.rpc("delivery_monitor_tick"), supabase.rpc("order_flow_tick")]);
      if (Number(monitor.data ?? 0) > 0 || Number(flow.data ?? 0) > 0) {
        await Promise.allSettled([dispatchNotifications(20), dispatchCustomerPush()]);
      }
    } catch (e) {
      console.error("[monitor] tick failed:", (e as Error).message);
    }
  });
}

/** Send queued notifications (staff Telegram + customer emails + phone notifications + receipt archive) right after the current response (does not delay the user). */
export function dispatchSoon() {
  after(async () => {
    const [tg, mail, push, archive] = await Promise.allSettled([dispatchNotifications(), dispatchCustomerEmails(), dispatchCustomerPush(), dispatchReceiptArchive()]);
    if (tg.status === "rejected") console.error("[telegram] dispatch failed:", (tg.reason as Error).message);
    if (mail.status === "rejected") console.error("[email] dispatch failed:", (mail.reason as Error).message);
    if (push.status === "rejected") console.error("[push] dispatch failed:", (push.reason as Error).message);
    if (archive.status === "rejected") console.error("[archive] dispatch failed:", (archive.reason as Error).message);
    // Copies of the customer messages just sent go to Telegram too.
    await dispatchNotifications().catch((e: Error) => console.error("[telegram] dispatch failed:", e.message));
  });
}
