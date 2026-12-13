import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { rateLimit } from "@/lib/security/rate-limit";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { shopLinkedText } from "@/lib/telegram/shop-message";
import { botIdOf, sendToShopChat, shopsBotToken, shopsWebhookSecret } from "@/lib/telegram/shops";

export const dynamic = "force-dynamic";

const START = /^\/start(?:@[A-Za-z0-9_]{5,32})?\s+([0-9a-f]{64})\s*$/;

function secretOk(given: string | null, expected: string): boolean {
  if (!given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Shop bot webhook (Telegram → Abiye). Only accepts requests carrying the secret derived from the bot token.
 * Its only job: a shop owner's one-time "/start <code>" connects that chat (private chat or group) to the shop.
 * Always answers 200 to Telegram (otherwise it retries); nothing else in the message is used or stored.
 */
export async function POST(request: Request) {
  const token = shopsBotToken();
  if (!token) return new NextResponse("Not found", { status: 404 });
  if (!secretOk(request.headers.get("x-telegram-bot-api-secret-token"), shopsWebhookSecret(token))) {
    return new NextResponse("Forbidden", { status: 403 });
  }
  let update: { message?: { text?: unknown; chat?: { id?: unknown; type?: unknown; title?: unknown; first_name?: unknown; last_name?: unknown } } };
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
    if (/^\/start\b/.test(text) && msg?.chat?.type === "private" && (await rateLimit(`shop-tg-help:${chatId}`, 5, 3600))) {
      await sendToShopChat(chatId, "Hi! To get your shop's orders here, open <b>My shop → Telegram</b> in the Abiye Business app and tap <b>Connect</b>.");
    }
    return NextResponse.json({ ok: true });
  }
  if (!(await rateLimit(`shop-tg-link:${chatId}`, 10, 3600))) return NextResponse.json({ ok: true });
  const chat = msg!.chat!;
  const title = typeof chat.title === "string" ? chat.title
    : [chat.first_name, chat.last_name].filter((x): x is string => typeof x === "string").join(" ") || "Telegram chat";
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
