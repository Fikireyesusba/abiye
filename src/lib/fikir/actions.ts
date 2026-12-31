"use server";
import { getLocale } from "next-intl/server";
import { z } from "zod";
import { getCustomerUser } from "@/lib/account/session";
import { getAdminContext } from "@/lib/auth/guards";
import { getAppLang } from "@/lib/i18n/app-lang";
import { clientIpKey, rateLimit, rateLimitAll } from "@/lib/security/rate-limit";
import { isEmailBlocked } from "@/lib/security/events";
import { normalizeEthiopianPhone } from "@/lib/validation/phone";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { dispatchSoon } from "@/lib/telegram/dispatch";
import { FIKIR_APPS, respond, type FikirApp, type FikirReply, type Lang } from "./engine";
import { getFikirRules, getFikirSettings, getKbIndex, kbPlaceholders } from "./load";
import { helpUrl, kbHref, ticketHref } from "./links";
import { ORDER_REQUIRED, TICKET_TOPICS, type TicketTopic } from "@/lib/support/topics";
import { COURIER_TOPICS, SHOP_TOPICS } from "@/lib/requests/topics";
import { IMPACTS, type Impact } from "@/lib/tickets/priority";
import { toAppError } from "@/lib/errors";

/**
 * Fiki chat (server side). Every call: signed-in user of that app → Fiki on → input checked → rate limits →
 * only then the privileged client (reads the knowledge base and writes the chat log).
 */

export type FikirError = "login" | "off" | "rate" | "daily" | "invalid";
/** How much of the help center was searched (shown under the answer). */
export type FikirSearched = { articles: number; sections: number };
export type FikirSendResult =
  | { ok: true; conversationId: string; reply: FikirReply & { messageId: number }; hrefs: Record<string, string>; searched: FikirSearched }
  | { ok: false; error: FikirError };

const appSchema = z.enum(FIKIR_APPS);
// Control characters out; the text is only ever shown as plain text.
const clean = (s: string) => s.replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, "").trim();

async function whoIs(app: FikirApp): Promise<{ userId: string; lang: Lang } | null> {
  if (app === "customer") {
    const u = await getCustomerUser();
    if (!u) return null;
    return { userId: u.id, lang: (await getLocale()) === "am" ? "am" : "en" };
  }
  const ctx = await getAdminContext();
  if (!ctx) return null;
  if (app === "courier" ? !ctx.permissions.has("deliveries.own") : !ctx.permissions.has("partner.own")) return null;
  return { userId: ctx.userId, lang: await getAppLang() };
}

/** The user's own conversation in this app (null when unknown, someone else's, or deleted by the retention rule). */
async function ownConversation(id: string | null | undefined, userId: string, app: FikirApp) {
  if (!id || !z.guid().safeParse(id).success) return null;
  const { data } = await getSupabaseAdmin().from("fikir_conversations").select("id, user_id, app, ticket_id, ticket_number, message_count").eq("id", id).maybeSingle();
  return data && data.user_id === userId && data.app === app ? data : null;
}

function storedText(r: FikirReply): string {
  const parts = [r.text];
  if (r.answer) parts.push(`[${r.answer.title}${r.answer.heading ? ` › ${r.answer.heading}` : ""}]\n${r.answer.excerpt}`);
  if (r.options?.length) parts.push(r.options.map((o) => `• ${o.title}`).join("\n"));
  if (r.related?.length) parts.push(r.related.map((o) => `→ ${o.title}`).join("\n"));
  return parts.join("\n").slice(0, 4000);
}

export async function fikirSend(input: { app: string; conversationId?: string | null; message?: string; choose?: string }): Promise<FikirSendResult> {
  const app = appSchema.safeParse(input.app);
  if (!app.success) return { ok: false, error: "invalid" };
  const me = await whoIs(app.data);
  if (!me) return { ok: false, error: "login" };
  const message = clean(String(input.message ?? "")).slice(0, 500);
  const choose = input.choose && z.guid().safeParse(input.choose).success ? input.choose : undefined;
  if (!message && !choose) return { ok: false, error: "invalid" };
  const settings = await getFikirSettings();
  if (!settings?.enabled) return { ok: false, error: "off" };
  if (!(await rateLimit(`fikir:${me.userId}`, 20, 60))) return { ok: false, error: "rate" };
  if (!(await rateLimit(`fikir-day:${me.userId}`, settings.daily_limit, 86400))) return { ok: false, error: "daily" };

  const db = getSupabaseAdmin();
  let conv = await ownConversation(input.conversationId, me.userId, app.data);
  let prevQuery: string | undefined;
  let prevArticleIds: string[] | undefined;
  if (conv) {
    const { data: last } = await db.from("fikir_messages").select("role, body, article_ids").eq("conversation_id", conv.id).order("id", { ascending: false }).limit(4);
    prevQuery = last?.find((m) => m.role === "user")?.body;
    prevArticleIds = last?.find((m) => m.role === "bot")?.article_ids ?? undefined;
  } else {
    const { data, error } = await db.from("fikir_conversations").insert({ user_id: me.userId, app: app.data, lang: me.lang })
      .select("id, user_id, app, ticket_id, ticket_number, message_count").single();
    if (error || !data) return { ok: false, error: "invalid" };
    conv = data;
  }

  const [index, rules, ph] = await Promise.all([getKbIndex(app.data), getFikirRules(app.data), kbPlaceholders(me.lang)]);
  let userText = message;
  if (choose && !message) {
    const a = index.articles.get(choose);
    userText = a ? ((me.lang === "am" && a.title_am) || a.title_en) : "…";
  }
  const reply = respond({ query: message || userText, choose, lang: me.lang, context: { prevQuery, prevArticleIds } }, index, settings, rules.synonyms, rules.intents, ph);

  await db.from("fikir_messages").insert({ conversation_id: conv.id, role: "user", body: userText.slice(0, 4000) });
  const { data: bot } = await db.from("fikir_messages").insert({
    conversation_id: conv.id, role: "bot", body: storedText(reply), outcome: reply.outcome,
    confidence: Math.round(reply.confidence * 1000) / 1000, article_ids: reply.articleIds,
  }).select("id").single();
  await db.from("fikir_conversations").update({ last_message_at: new Date().toISOString(), message_count: conv.message_count + 2, lang: me.lang }).eq("id", conv.id);

  const hrefs: Record<string, string> = {};
  for (const id of reply.articleIds) { const a = index.articles.get(id); if (a) hrefs[id] = helpUrl(app.data, a.slug); }
  return { ok: true, conversationId: conv.id, reply: { ...reply, messageId: Number(bot?.id ?? 0) }, hrefs, searched: { articles: index.articleCount, sections: index.sectionCount } };
}

export type FikirVisitorResult = { ok: true; reply: FikirReply & { messageId: number }; hrefs: Record<string, string>; searched: FikirSearched } | { ok: false; error: FikirError };

/**
 * Fiki for visitors who are not signed in (Help centre, Contact, About us): answers only from the PUBLIC customer
 * help articles (the same ones anyone can read at /kb). Nothing is stored and no ticket can be made — for that,
 * they sign in. The previous question / answer come back from the browser only to understand follow-ups
 * ("and the price?"); they are checked and never change what can be read.
 */
export async function fikirVisitorSend(input: { message?: string; choose?: string; prevQuery?: string; prevArticleIds?: string[] }): Promise<FikirVisitorResult> {
  const message = clean(String(input.message ?? "")).slice(0, 500);
  const choose = input.choose && z.guid().safeParse(input.choose).success ? input.choose : undefined;
  if (!message && !choose) return { ok: false, error: "invalid" };
  const prevQuery = clean(String(input.prevQuery ?? "")).slice(0, 500) || undefined;
  const prevIds = z.array(z.guid()).max(5).safeParse(input.prevArticleIds ?? []);
  const settings = await getFikirSettings();
  if (!settings?.enabled) return { ok: false, error: "off" };
  const ip = await clientIpKey();
  if (!(await rateLimit(`fikir-visitor:${ip}`, 10, 60))) return { ok: false, error: "rate" };
  if (!(await rateLimit(`fikir-visitor-day:${ip}`, Math.min(settings.daily_limit, 40), 86400))) return { ok: false, error: "daily" };

  const lang: Lang = (await getLocale()) === "am" ? "am" : "en";
  const [index, rules, ph] = await Promise.all([getKbIndex("customer"), getFikirRules("customer"), kbPlaceholders(lang)]);
  let query = message;
  if (choose && !message) {
    const a = index.articles.get(choose);
    query = a ? ((lang === "am" && a.title_am) || a.title_en) : "…";
  }
  const reply = respond({ query, choose, lang, context: { prevQuery, prevArticleIds: prevIds.success ? prevIds.data : undefined } },
    index, settings, rules.synonyms, rules.intents, ph);
  const hrefs: Record<string, string> = {};
  for (const id of reply.articleIds) { const a = index.articles.get(id); if (a) hrefs[id] = kbHref("customer", a.slug); }
  return { ok: true, reply: { ...reply, messageId: 0 }, hrefs, searched: { articles: index.articleCount, sections: index.sectionCount } };
}

/** 👍 / 👎 on one of Fiki's answers (only the person who asked). */
export async function fikirFeedback(input: { app: string; messageId: number; value: number }): Promise<{ ok: boolean }> {
  const app = appSchema.safeParse(input.app);
  const v = input.value === 1 || input.value === -1 ? input.value : null;
  if (!app.success || !v || !Number.isSafeInteger(input.messageId) || input.messageId <= 0) return { ok: false };
  const me = await whoIs(app.data);
  if (!me || !(await rateLimit(`fikir-fb:${me.userId}`, 60, 3600))) return { ok: false };
  const db = getSupabaseAdmin();
  const { data: msg } = await db.from("fikir_messages").select("id, role, conversation_id").eq("id", input.messageId).maybeSingle();
  if (!msg || msg.role !== "bot" || !(await ownConversation(msg.conversation_id, me.userId, app.data))) return { ok: false };
  const { error } = await db.from("fikir_messages").update({ feedback: v }).eq("id", msg.id);
  return { ok: !error };
}

export type FikirTicketResult = { ok: true; ticketNumber: string; href: string; duplicate?: boolean } | { ok: false; error: FikirError | "ticket" | "order" };

/**
 * "Send to our team": a support ticket from the chat (the user reviewed and edited the text). One per chat.
 * Help & support (customers) / Help & requests (couriers, shops): Fiki asked for the topic, how bad it is and,
 * on the customer website, the order when the topic needs one.
 */
export async function fikirTicket(input: {
  app: string; conversationId: string | null; subject: string; details: string; topic?: string; orderNumber?: string; impact?: string;
}): Promise<FikirTicketResult> {
  const app = appSchema.safeParse(input.app);
  if (!app.success) return { ok: false, error: "invalid" };
  const me = await whoIs(app.data);
  if (!me) return { ok: false, error: "login" };
  const subject = clean(String(input.subject ?? "")).slice(0, 120);
  const details = clean(String(input.details ?? "")).slice(0, 3000);
  if (subject.length < 3 || details.length < 10) return { ok: false, error: "invalid" };
  // Topic and how bad (all apps), order (customers): checked here and again by the database.
  const customer = app.data === "customer";
  const appTopics: readonly string[] = customer ? TICKET_TOPICS : app.data === "courier" ? COURIER_TOPICS : SHOP_TOPICS;
  const topic = appTopics.includes(String(input.topic)) ? String(input.topic) : "other";
  const orderNumber = customer ? clean(String(input.orderNumber ?? "")).toUpperCase().slice(0, 20) : "";
  if (customer && ORDER_REQUIRED.includes(topic as TicketTopic) && !orderNumber) return { ok: false, error: "order" };
  const impact = IMPACTS.includes(input.impact as Impact) ? (input.impact as Impact) : "other";
  // A ticket can be opened before asking anything (no conversation yet).
  const conv = input.conversationId ? await ownConversation(input.conversationId, me.userId, app.data) : null;
  if (!conv && input.conversationId != null) return { ok: false, error: "invalid" };
  if (conv?.ticket_id && conv.ticket_number) return { ok: true, ticketNumber: conv.ticket_number, href: ticketHref(app.data, conv.ticket_id), duplicate: true };
  // Double clicks and repeats: one ticket per chat, at most a few per hour.
  if (!(await rateLimit(`fikir-ticket-chat:${conv?.id ?? me.userId}`, 1, 120))) return { ok: false, error: "rate" };
  if (!(await rateLimit(`fikir-ticket:${me.userId}`, 5, 3600))) return { ok: false, error: "rate" };

  // The ticket is created as the user (the database checks it like any ticket they open themselves).
  const supabase = await createSupabaseServerClient();
  const res = customer
    ? await supabase.rpc("customer_create_ticket", { p_category: topic, p_order_number: orderNumber, p_subject: subject, p_details: details })
    : await supabase.rpc("partner_ticket_create", { p_category: topic, p_subject: subject, p_details: details });
  if (res.error || !res.data) return { ok: false, error: res.error && toAppError(res.error).code === "order_not_found" ? "order" : "ticket" };
  const t = res.data as unknown as { ticket_id: string; ticket_number: string };
  // How bad it is → priority (as on the ticket form). "Something else" keeps the topic's default.
  if (impact !== "other") await supabase.rpc("ticket_set_impact", { p_ticket_id: t.ticket_id, p_impact: impact });
  if (conv) {
    const db = getSupabaseAdmin();
    await db.from("fikir_conversations").update({ ticket_id: t.ticket_id, ticket_number: t.ticket_number }).eq("id", conv.id).is("ticket_id", null);
    await db.from("fikir_messages").insert({ conversation_id: conv.id, role: "bot", body: `Ticket ${t.ticket_number}`, outcome: "ticket" });
  }
  dispatchSoon();
  return { ok: true, ticketNumber: t.ticket_number, href: ticketHref(app.data, t.ticket_id) };
}

export type VisitorTicketError = "name" | "contact" | "details" | "rate" | "blocked" | "ticket";
export type VisitorTicketResult = { ok: true; ticketNumber: string } | { ok: false; error: VisitorTicketError };

/**
 * Visitors who are not signed in can report ONE kind of problem from Fiki: a technical issue (the website does not
 * work). Name, email or phone and what happened; staff see the contact on the ticket only (never in Telegram) and
 * get back to them. Checked here (and again by the database), rate limited per address and per contact, then the
 * privileged client creates it.
 */
export async function visitorTechnicalTicket(input: { name?: string; contact?: string; details?: string; page?: string }): Promise<VisitorTicketResult> {
  const name = clean(String(input.name ?? "")).replace(/\s+/g, " ").slice(0, 80);
  if (name.length < 2) return { ok: false, error: "name" };
  const typed = clean(String(input.contact ?? "")).slice(0, 254);
  const email = typed.includes("@") ? z.email().safeParse(typed.toLowerCase()) : null;
  const contact = email ? (email.success ? email.data : null) : normalizeEthiopianPhone(typed);
  if (!contact) return { ok: false, error: "contact" };
  const details = clean(String(input.details ?? "")).slice(0, 3000);
  if (details.length < 10) return { ok: false, error: "details" };
  const page = clean(String(input.page ?? "")).slice(0, 200);
  const safePage = page.startsWith("/") && !page.startsWith("//") ? page : "";
  const ip = await clientIpKey();
  if (!(await rateLimitAll([[`visitor-ticket:${ip}`, 3, 3600], [`visitor-ticket-day:${ip}`, 6, 86400], [`visitor-ticket-contact:${contact}`, 3, 86400]]))) {
    return { ok: false, error: "rate" };
  }
  if (email && (await isEmailBlocked(contact))) return { ok: false, error: "blocked" };
  const { data, error } = await getSupabaseAdmin().rpc("visitor_create_ticket", { p_name: name, p_contact: contact, p_details: details, p_page: safePage || undefined });
  if (error || !data) {
    const code = error ? toAppError(error).code : "unexpected";
    return { ok: false, error: code === "rate_limited" ? "rate" : code === "email_blocked" ? "blocked" : code === "invalid_name" ? "name" : "ticket" };
  }
  dispatchSoon();
  return { ok: true, ticketNumber: (data as { ticket_number: string }).ticket_number };
}
