import { timingSafeEqual } from "node:crypto";
import { after, NextResponse } from "next/server";
import { rateLimit } from "@/lib/security/rate-limit";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { shopAlreadyText } from "@/lib/telegram/shop-message";
import { botIdOf, dispatchShops, sendToShopChat, shopsBotToken, shopsWebhookSecret } from "@/lib/telegram/shops";

export const dynamic = "force-dynamic";


function secretOk(given: string | null, expected: string): boolean {
  if (!given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

type Chat = { id?: unknown; type?: unknown };
type From = { username?: unknown; first_name?: unknown; last_name?: unknown; is_bot?: unknown };

const nameOf = (c: { first_name?: unknown; last_name?: unknown }) =>
  [c.first_name, c.last_name].filter((x): x is string => typeof x === "string").join(" ");

/**
 * Shop bot webhook (Telegram → Abiye). Only accepts requests carrying the secret derived from the bot token.
 * Private chats only: the person is remembered by their Telegram username (username → chat), and every shop whose
 * owner chose that username in the Business app starts getting its paid orders there.
 * The bot stays silent to everyone else (no shop chose them, no username, groups) so it reveals nothing.
 * Always answers 200 to Telegram (otherwise it retries); nothing else in the message is used or stored.
 */
export async function POST(request: Request) {
  const token = shopsBotToken();
  if (!token) return new NextResponse("Not found", { status: 404 });
  if (!secretOk(request.headers.get("x-telegram-bot-api-secret-token"), shopsWebhookSecret(token))) {
    return new NextResponse("Forbidden", { status: 403 });
  }
  let update: { message?: { chat?: Chat; from?: From } };
  try {
    update = await request.json();
  } catch {
    return NextResponse.json({ ok: true });
  }
  const msg = update?.message;
  const chatId = msg?.chat?.id;
  if (typeof chatId !== "number" || !Number.isSafeInteger(chatId) || msg?.chat?.type !== "private" || msg.from?.is_bot === true) {
    return NextResponse.json({ ok: true });
  }
  await privateHello(chatId, msg.from ?? {}, botIdOf(token));
  return NextResponse.json({ ok: true });
}

/** Someone wrote to the bot in a private chat: link the shops that chose their @username. Silent to anyone else. */
async function privateHello(chatId: number, from: From, botId: number) {
  if (!(await rateLimit(`shop-tg-hello:${chatId}`, 10, 3600))) return;
  const username = typeof from.username === "string" && /^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(from.username) ? from.username : null;
  if (!username) return;
  const { data, error } = await getSupabaseAdmin().rpc("telegram_shop_user_seen", {
    p_username: username, p_chat_id: chatId, p_name: nameOf(from).slice(0, 120), p_bot_id: botId,
  });
  if (error) {
    console.error("[telegram:shops] user seen failed:", error.message);
    return;
  }
  const r = (data ?? { linked: [], already: [] }) as { linked: string[]; already: string[] };
  // A newly linked shop gets its own "connected" message from the outbox: send it now.
  if (r.linked.length > 0) {
    after(() => dispatchShops().then(() => undefined, (e: Error) => console.error("[telegram:shops] dispatch failed:", e.message)));
    return;
  }
  if (r.already.length > 0) await sendToShopChat(chatId, shopAlreadyText(r.already));
}
