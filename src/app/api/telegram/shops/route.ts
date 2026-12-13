import { timingSafeEqual } from "node:crypto";
import { after, NextResponse } from "next/server";
import { rateLimit } from "@/lib/security/rate-limit";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { shopAlreadyText, shopLinkedText, shopWaitingText } from "@/lib/telegram/shop-message";
import { botIdOf, dispatchShops, sendToShopChat, shopsBotToken, shopsWebhookSecret } from "@/lib/telegram/shops";

export const dynamic = "force-dynamic";

const START = /^\/start(?:@[A-Za-z0-9_]{5,32})?\s+([0-9a-f]{64})\s*$/;

function secretOk(given: string | null, expected: string): boolean {
  if (!given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

type Chat = { id?: unknown; type?: unknown; title?: unknown; first_name?: unknown; last_name?: unknown };
type From = { username?: unknown; first_name?: unknown; last_name?: unknown; is_bot?: unknown };

const nameOf = (c: { first_name?: unknown; last_name?: unknown }) =>
  [c.first_name, c.last_name].filter((x): x is string => typeof x === "string").join(" ");

/**
 * Shop bot webhook (Telegram → Abiye). Only accepts requests carrying the secret derived from the bot token.
 *   * Private chat: the person is remembered by their Telegram username (username → chat), and every shop whose
 *     owner chose that username in the Business app starts getting its paid orders here.
 *   * "/start <code>" (a group, or a private chat): the owner's one-time link connects that chat to the shop.
 * Always answers 200 to Telegram (otherwise it retries); nothing else in the message is used or stored.
 */
export async function POST(request: Request) {
  const token = shopsBotToken();
  if (!token) return new NextResponse("Not found", { status: 404 });
  if (!secretOk(request.headers.get("x-telegram-bot-api-secret-token"), shopsWebhookSecret(token))) {
    return new NextResponse("Forbidden", { status: 403 });
  }
  let update: { message?: { text?: unknown; chat?: Chat; from?: From } };
  try {
    update = await request.json();
  } catch {
    return NextResponse.json({ ok: true });
  }
  const msg = update?.message;
  const chatId = msg?.chat?.id;
  const text = typeof msg?.text === "string" ? msg.text : "";
  if (typeof chatId !== "number" || !Number.isSafeInteger(chatId)) return NextResponse.json({ ok: true });
  const m = START.exec(text);
  if (!m) {
    if (msg?.chat?.type === "private" && msg.from?.is_bot !== true) await privateHello(chatId, msg.from ?? {}, botIdOf(token));
    return NextResponse.json({ ok: true });
  }
  if (!(await rateLimit(`shop-tg-link:${chatId}`, 10, 3600))) return NextResponse.json({ ok: true });
  const chat = msg!.chat!;
  const title = typeof chat.title === "string" ? chat.title : nameOf(chat) || "Telegram chat";
  const { data, error } = await getSupabaseAdmin().rpc("telegram_link_shop", {
    p_code: m[1], p_chat_id: chatId, p_chat_title: title.slice(0, 120), p_bot_id: botIdOf(token),
  });
  if (error) console.error("[telegram:shops] link failed:", error.message);
  const linked = data as { shop: string } | null;
  if (error || !linked) {
    await sendToShopChat(chatId, "This connect link has expired or was already used. Make a new one in the Abiye Business app (My shop → Telegram).");
    return NextResponse.json({ ok: true });
  }
  await sendToShopChat(chatId, shopLinkedText(linked.shop));
  return NextResponse.json({ ok: true });
}

/** Someone wrote to the bot in a private chat: link the shops that chose their @username, or explain what to do. */
async function privateHello(chatId: number, from: From, botId: number) {
  if (!(await rateLimit(`shop-tg-hello:${chatId}`, 10, 3600))) return;
  const username = typeof from.username === "string" && /^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(from.username) ? from.username : null;
  if (!username) {
    await sendToShopChat(chatId, "Hi! To get a shop's Abiye orders here, first set a <b>username</b> in Telegram (Settings → Username). Then give it to the shop owner and send /start here again.");
    return;
  }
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
  if (r.already.length > 0) {
    await sendToShopChat(chatId, shopAlreadyText(r.already));
    return;
  }
  await sendToShopChat(chatId, shopWaitingText(username));
}
