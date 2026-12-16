"use server";
import { getAppT } from "@/lib/i18n/app-lang";
import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/guards";
import { dbError, fail, formObject, ok, type ActionResult } from "@/lib/admin/result";
import { rateLimitAll } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { dispatchSoon } from "@/lib/telegram/dispatch";
import { ensureShopsWebhook, shopsBotToken } from "@/lib/telegram/shops";

/** Shop owner: send paid orders to this Telegram username (that person taps Start in the shop bot once). */
export async function saveTelegramUsername(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requirePermission("partner.own");
  const raw = String(formObject(fd).username ?? "").trim();
  const username = raw.replace(/^(https?:\/\/)?(www\.)?(t\.me|telegram\.me)\//i, "").replace(/^@/, "");
  if (!/^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(username)) return fail("Enter a Telegram username like @abebe_shop (5–32 letters, numbers or _).");
  if (!(await rateLimitAll([[`shop-tg-user:${ctx.userId}`, 10, 3600]]))) return fail("Too many changes. Please wait a while.");
  if (!shopsBotToken()) return fail("Telegram is not set up by Abiye yet. Ask the Abiye office.");
  if (!(await ensureShopsWebhook())) return fail("Telegram is not reachable right now. Try again in a few minutes.");
  const { data, error } = await (await createSupabaseServerClient()).rpc("merchant_telegram_set_username", { p_username: username });
  if (error) {
    if (error.message === "forbidden") return fail("Only the shop owner can choose where orders go.");
    return error.message === "invalid_request" ? fail("Enter a Telegram username like @abebe_shop.") : dbError(error);
  }
  revalidatePath("/business", "layout");
  if ((data as { linked: boolean }).linked) {
    dispatchSoon();
    return ok((await getAppT())("Done — paid orders now go to @{username} on Telegram.", { username }));
  }
  return ok((await getAppT())("Saved. Now @{username} must open the Abiye shop bot (button below) and tap Start once.", { username }));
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
