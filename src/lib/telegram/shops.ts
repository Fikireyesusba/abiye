import "server-only";
import { createHmac } from "node:crypto";
import { getServerEnv } from "@/lib/env";
import { surfaceUrl } from "@/lib/security/hosts";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { sendMessage, type SendResult, type TelegramConfig } from "./client";
import { shopLinkedText, shopOrderPaidText, shopTestText, type ShopOrderMessage } from "./shop-message";

/**
 * Shop bot: one Abiye bot that messages each partner shop in the shop's own Telegram chat (private chat or group).
 * The shop owner connects a chat from the Business app with a one-time link (t.me/<bot>?start=<code>); the bot's
 * webhook (/api/telegram/shops, secret header checked) links that chat. Uses TELEGRAM_SHOPS_BOT_TOKEN, else the orders bot.
 */
export function shopsBotToken(): string | null {
  const env = getServerEnv();
  return env.TELEGRAM_SHOPS_BOT_TOKEN ?? env.TELEGRAM_BOT_TOKEN ?? null;
}

export const botIdOf = (token: string) => Number(token.split(":")[0]);
const apiBase = () => getServerEnv().TELEGRAM_API_BASE ?? "https://api.telegram.org";

/** Webhook secret (Telegram sends it back in X-Telegram-Bot-Api-Secret-Token): derived from the bot token, never stored. */
export function shopsWebhookSecret(token: string): string {
  return createHmac("sha256", token).update("abiye-shops-webhook-v1").digest("hex").slice(0, 64);
}

let cachedUsername: { token: string; username: string } | null = null;

/** The bot's @username (for the t.me link), from getMe; cached per server instance. */
export async function shopsBotUsername(): Promise<string | null> {
  const token = shopsBotToken();
  if (!token) return null;
  if (cachedUsername?.token === token) return cachedUsername.username;
  try {
    const res = await fetch(`${apiBase()}/bot${token}/getMe`, { signal: AbortSignal.timeout(10_000) });
    const data = (await res.json()) as { ok?: boolean; result?: { username?: string } };
    if (!data.ok || !data.result?.username || !/^[A-Za-z0-9_]{5,32}$/.test(data.result.username)) return null;
    cachedUsername = { token, username: data.result.username };
    return data.result.username;
  } catch {
    return null;
  }
}

let webhookSetFor: string | null = null;

/** Point the bot's webhook at this site (idempotent; done when an owner asks for a connect link). */
export async function ensureShopsWebhook(): Promise<boolean> {
  const token = shopsBotToken();
  if (!token) return false;
  const url = `${getServerEnv().APP_URL.replace(/\/$/, "")}/api/telegram/shops`;
  if (webhookSetFor === `${token}|${url}`) return true;
  try {
    const res = await fetch(`${apiBase()}/bot${token}/setWebhook`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url, secret_token: shopsWebhookSecret(token), allowed_updates: ["message"], drop_pending_updates: true }),
      signal: AbortSignal.timeout(10_000),
    });
    const data = (await res.json()) as { ok?: boolean };
    if (!data.ok) return false;
    webhookSetFor = `${token}|${url}`;
    return true;
  } catch {
    return false;
  }
}

/** Send a text to a chat with the shop bot. */
export function sendToShopChat(chatId: number | string, text: string): Promise<SendResult> {
  const token = shopsBotToken();
  if (!token) return Promise.resolve({ ok: false, kind: "retry", error: "shop bot not set up" });
  const cfg: TelegramConfig = { token, chatId: String(chatId), apiBase: apiBase() };
  return sendMessage(cfg, text);
}

type Row = { id: number; event_type: string; payload: Record<string, unknown> };

async function deliverShop(row: Row): Promise<SendResult> {
  const db = getSupabaseAdmin();
  const token = shopsBotToken()!;
  if (row.event_type === "shop_order_paid" && typeof row.payload.part_id === "string") {
    const { data } = await db.rpc("shop_order_message", { p_part: row.payload.part_id });
    const m = data as (ShopOrderMessage & { chat_id: number | null; bot_id: number | null }) | null;
    if (!m) return { ok: false, kind: "permanent", error: "order part not found" };
    if (!m.chat_id) return { ok: false, kind: "permanent", error: "shop not connected to Telegram" };
    if (m.bot_id !== botIdOf(token)) return { ok: false, kind: "permanent", error: "shop connected to another bot — reconnect" };
    return sendToShopChat(m.chat_id, shopOrderPaidText(m, surfaceUrl("business")));
  }
  if ((row.event_type === "shop_telegram_test" || row.event_type === "shop_telegram_linked") && typeof row.payload.shop_id === "string") {
    const { data } = await db.rpc("shop_telegram_chat", { p_shop: row.payload.shop_id });
    const c = data as { shop: string; chat_id: number | null; bot_id: number | null } | null;
    if (!c?.chat_id) return { ok: false, kind: "permanent", error: "shop not connected to Telegram" };
    if (c.bot_id !== botIdOf(token)) return { ok: false, kind: "permanent", error: "shop connected to another bot — reconnect" };
    return sendToShopChat(c.chat_id, row.event_type === "shop_telegram_test" ? shopTestText(c.shop) : shopLinkedText(c.shop));
  }
  return { ok: false, kind: "permanent", error: `unknown shop event ${row.event_type}` };
}

/** Claim queued shop messages (group 'shops'), send each to its shop's chat, record the outcome. */
export async function dispatchShops(limit = 20): Promise<{ configured: boolean; sent: number; failed: number }> {
  if (!shopsBotToken()) return { configured: false, sent: 0, failed: 0 };
  const db = getSupabaseAdmin();
  const { data: rows, error } = await db.rpc("claim_telegram_groups", { p_groups: ["shops"], p_limit: limit });
  if (error) {
    console.error("[telegram:shops] claim failed:", error.message);
    return { configured: true, sent: 0, failed: 0 };
  }
  const summary = { configured: true, sent: 0, failed: 0 };
  let rateLimited: string | null = null;
  for (const row of (rows ?? []) as Row[]) {
    const res: SendResult = rateLimited ? { ok: false, kind: "retry", error: rateLimited } : await deliverShop(row);
    if (!res.ok && res.kind === "rate_limited") rateLimited = `rate limited by Telegram (retry after ${res.retryAfter}s)`;
    if (!res.ok && res.kind === "permanent") console.error(`[telegram:shops] permanent failure for outbox #${row.id}: ${res.error}`);
    await db.rpc("complete_notification", { p_id: row.id, p_success: res.ok, p_error: res.ok ? undefined : res.error });
    if (res.ok) summary.sent++;
    else summary.failed++;
  }
  return summary;
}
