"use server";
import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/guards";
import { dbError, fail, ok, type ActionResult } from "@/lib/admin/result";
import { rateLimitAll } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { dispatchSoon } from "@/lib/telegram/dispatch";
import { ensureShopsWebhook, shopsBotToken, shopsBotUsername } from "@/lib/telegram/shops";

export type TelegramLinks = { ok: true; chat: string; group: string; expiresMinutes: number } | { ok: false; error: string };

/** Shop owner: a one-time link (30 minutes) that connects a Telegram chat or group to the shop. */
export async function createTelegramLink(): Promise<TelegramLinks> {
  const ctx = await requirePermission("partner.own");
  if (!(await rateLimitAll([[`shop-tg-code:${ctx.userId}`, 10, 3600]]))) return { ok: false, error: "Too many tries. Please wait a while." };
  if (!shopsBotToken()) return { ok: false, error: "Telegram is not set up by Abiye yet. Ask the Abiye office." };
  const [hooked, username] = await Promise.all([ensureShopsWebhook(), shopsBotUsername()]);
  if (!hooked || !username) return { ok: false, error: "Telegram is not reachable right now. Try again in a few minutes." };
  const { data, error } = await (await createSupabaseServerClient()).rpc("merchant_telegram_code");
  if (error || typeof data !== "string") return { ok: false, error: error?.message === "forbidden" ? "Only the shop owner can connect Telegram." : "Could not make a link. Try again." };
  return { ok: true, chat: `https://t.me/${username}?start=${data}`, group: `https://t.me/${username}?startgroup=${data}`, expiresMinutes: 30 };
}

export async function sendTelegramTest(): Promise<ActionResult> {
  const ctx = await requirePermission("partner.own");
  if (!(await rateLimitAll([[`shop-tg-test:${ctx.userId}`, 5, 3600]]))) return fail("Too many tries. Please wait a while.");
  const { error } = await (await createSupabaseServerClient()).rpc("merchant_telegram_test");
  if (error) return error.message === "not_found" ? fail("Connect Telegram first.") : dbError(error);
  dispatchSoon();
  return ok("Test message sent — check your Telegram chat.");
}

export async function disconnectTelegram(): Promise<ActionResult> {
  await requirePermission("partner.own");
  const { error } = await (await createSupabaseServerClient()).rpc("merchant_telegram_unlink");
  if (error) return dbError(error);
  revalidatePath("/business", "layout");
  return ok("Telegram disconnected — no more order messages.");
}
