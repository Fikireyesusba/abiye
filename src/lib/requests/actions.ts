"use server";
import { getAppT } from "@/lib/i18n/app-lang";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { removeChatImage, signChatImages, uploadChatImage } from "@/lib/tickets/images";
import { requirePermission } from "@/lib/auth/guards";
import { dbError, fail, formObject, ok, type ActionResult } from "@/lib/admin/result";
import { rateLimitAll } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { IMPACTS, type Impact } from "@/lib/tickets/priority";
import { normalizeEthiopianPhone } from "@/lib/validation/phone";
import type { ChatSendResult, ChatState } from "@/lib/tickets/chat";
import { COURIER_TOPICS, SHOP_TOPICS } from "./topics";

/**
 * Courier app and Abiye Business app → tickets to Abiye (L1 queue). Any topic, plus tickets that carry a request:
 * bank account change, new shop agent, product rights for an agent. The database checks who may ask what.
 */
const MESSAGES: Record<string, string> = {
  forbidden: "Only the shop owner can send this request.",
  request_open: "You already sent a ticket like this — Abiye will answer it soon (see Help & requests).",
  invalid_name: "Enter the first and last name.",
  invalid_phone: "Enter an Ethiopian phone number, e.g. 0911 234 567.",
  not_found: "That person is not in your team.",
  rate_limited: "Too many messages. Please wait a while.",
};
const DETAIL: Record<string, string> = {
  "email taken": "An account with that email already exists. Use another email.",
  email: "Enter a valid email.",
  "too many agents": "Your shop already has 10 active people. Switch someone off first.",
  reason: "Say why (at least 5 characters).",
  details: "Describe it (at least 10 characters).",
  subject: "Write a short title (at least 3 characters).",
  category: "Choose a topic.",
  bank: "Check the bank details.",
  "too many": "You have 5 tickets waiting. Wait for Abiye to answer them first.",
  closed: "This ticket is closed. Open a new one.",
};
function ticketError(error: { message: string; details?: string | null }): ActionResult {
  const d = error.details ? DETAIL[error.details] : undefined;
  if (d) return fail(d);
  return MESSAGES[error.message] ? fail(MESSAGES[error.message]) : dbError(error);
}

async function send(category: string, subject: string, details: string, kind: string | null, request: Record<string, unknown> | null, impact?: Impact): Promise<ActionResult> {
  const ctx = await requirePermission("deliveries.own", "partner.own");
  if (!(await rateLimitAll([[`partner-ticket:${ctx.userId}`, 10, 3600]]))) return fail("Too many tickets. Please wait a while.");
  const { data, error } = await (await createSupabaseServerClient()).rpc("partner_ticket_create", {
    p_category: category, p_subject: subject, p_details: details, p_request_kind: kind ?? undefined, p_request: (request ?? undefined) as never,
  });
  if (error) return ticketError(error);
  const supabase = await createSupabaseServerClient();
  // How bad it is → priority P1–P4 (with the topic's rule). "Something else" is the default.
  if (impact && impact !== "other") await supabase.rpc("ticket_set_impact", { p_ticket_id: (data as unknown as { ticket_id: string }).ticket_id, p_impact: impact });
  revalidatePath("/courier", "layout");
  revalidatePath("/business", "layout");
  return ok((await getAppT())("Ticket {number} sent to Abiye. You see the answers under Help & requests.", { number: (data as unknown as { ticket_number: string }).ticket_number }));
}

/** A ticket on any topic: title + details. */
export async function createPartnerTicket(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const v = z.object({
    category: z.enum([...new Set([...COURIER_TOPICS, ...SHOP_TOPICS])] as [string, ...string[]], { message: "Choose a topic." }),
    subject: z.string().trim().min(3, "Title: at least 3 characters.").max(120),
    details: z.string().trim().min(10, "Details: at least 10 characters.").max(3000),
    impact: z.enum(IMPACTS).optional().catch(undefined),
  }).safeParse(formObject(fd));
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Check the ticket.");
  return send(v.data.category, v.data.subject, v.data.details, null, null, v.data.impact);
}

/** Add a message to an open ticket. */
export async function replyPartnerTicket(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requirePermission("deliveries.own", "partner.own");
  const v = z.object({ ticketId: z.guid(), body: z.string().trim().min(1, "Write a message.").max(3000) }).safeParse(formObject(fd));
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Write a message.");
  if (!(await rateLimitAll([[`partner-ticket-reply:${ctx.userId}`, 30, 3600]]))) return fail("Too many messages. Please wait a while.");
  const { error } = await (await createSupabaseServerClient()).rpc("partner_ticket_reply", { p_ticket_id: v.data.ticketId, p_body: v.data.body });
  if (error) return ticketError(error);
  revalidatePath("/courier", "layout");
  revalidatePath("/business", "layout");
  return ok("Message sent to Abiye.");
}

const bank = z.object({
  bank_name: z.string().trim().min(2, "Bank: at least 2 characters.").max(80),
  account_holder: z.string().trim().min(2, "Account name: at least 2 characters.").max(120),
  account_number: z.string().trim().regex(/^[0-9][0-9 -]{4,32}[0-9]$/, "Account number: digits only (spaces or dashes allowed)."),
  reason: z.string().trim().min(5, "Say why you change it (at least 5 characters).").max(1000),
});

/** A saved bank account is locked: ask Abiye's finance office to change it. */
export async function requestBankChange(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const v = bank.safeParse(formObject(fd));
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Check the bank details.");
  const { reason, ...details } = v.data;
  return send("bank", "", reason, "bank_change", details);
}

/** Shop owner: a new agent — every detail required; Abiye creates the account after checking. */
export async function requestNewAgent(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const v = z.object({
    first_name: z.string().trim().min(1, "Enter the first name.").max(60),
    last_name: z.string().trim().min(1, "Enter the last name.").max(60),
    phone: z.string().trim().min(1, "Enter the phone number."),
    email: z.email("Enter a valid email.").max(254),
    note: z.string().trim().max(1000).optional(),
  }).safeParse({ ...formObject(fd), email: String(fd.get("email") ?? "").trim().toLowerCase() });
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Check the details.");
  const phone = normalizeEthiopianPhone(v.data.phone);
  if (!phone) return fail(MESSAGES.invalid_phone);
  if (!v.data.email.endsWith("@gmail.com")) return fail("Only Gmail addresses (@gmail.com) can be used for new accounts.");
  return send("team", "", v.data.note ?? "", "new_agent", { first_name: v.data.first_name, last_name: v.data.last_name, phone, email: v.data.email,
    can_manage_products: fd.get("can_manage_products") === "on" });
}

/** Shop owner: ask Abiye to let an agent add and edit products. */
export async function requestProductAccess(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const v = z.object({ profileId: z.guid() }).safeParse(formObject(fd));
  if (!v.success) return fail("Invalid request.");
  return send("team", "", "", "product_access", { profile_id: v.data.profileId });
}

/** Shop owner: take product rights away at once (no request needed to reduce rights). */
export async function removeProductAccess(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requirePermission("partner.own");
  const v = z.object({ profileId: z.guid() }).safeParse(formObject(fd));
  if (!v.success) return fail("Invalid request.");
  const { error } = await (await createSupabaseServerClient()).rpc("merchant_remove_product_access", { p_profile: v.data.profileId });
  if (error) return MESSAGES[error.message] ? fail(MESSAGES[error.message]) : dbError(error);
  revalidatePath("/business", "layout");
  return ok("Product rights removed — they can no longer add or edit products.");
}

/** Chat: messages after `after` (marks the chat read). */
export async function partnerChatPoll(ticketId: string, after: number): Promise<ChatState | null> {
  await requirePermission("deliveries.own", "partner.own");
  if (!z.guid().safeParse(ticketId).success) return null;
  const { data, error } = await (await createSupabaseServerClient()).rpc("partner_ticket_chat", { p_ticket_id: ticketId, p_after: Math.max(0, Math.floor(after || 0)) });
  if (error || !data) return null;
  return signChatImages(data as unknown as ChatState);
}

/** Chat: write to Abiye. */
export async function partnerChatSend(ticketId: string, body: string, _internal?: boolean, image?: FormData): Promise<ChatSendResult> {
  const ctx = await requirePermission("deliveries.own", "partner.own");
  const file = image?.get("image") ?? null;
  const v = z.object({ ticketId: z.guid(), body: z.string().trim().max(3000, "At most 3000 characters.") }).safeParse({ ticketId, body });
  if (!v.success) return { ok: false, error: v.error.issues[0]?.message ?? "Write a message." };
  if (!v.data.body && !file) return { ok: false, error: "Write a message or add a screenshot." };
  if (!(await rateLimitAll([[`partner-ticket-reply:${ctx.userId}`, 60, 3600]]))) return { ok: false, error: "Too many messages. Please wait a while." };
  const supabase = await createSupabaseServerClient();
  let path: string | undefined;
  if (file) {
    if (!(await rateLimitAll([[`ticket-image:${ctx.userId}`, 20, 3600]]))) return { ok: false, error: "Too many screenshots. Please wait a while." };
    const { data: can } = await supabase.rpc("partner_ticket_chat", { p_ticket_id: v.data.ticketId, p_after: 2147483647 });
    if (!can || (can as { status?: string }).status === "closed") return { ok: false, error: "This ticket is closed." };
    const up = await uploadChatImage(v.data.ticketId, file);
    if ("error" in up) return { ok: false, error: up.error };
    path = up.path;
  }
  const { error } = await supabase.rpc("partner_ticket_reply", { p_ticket_id: v.data.ticketId, p_body: v.data.body, p_image: path });
  if (error) {
    if (path) await removeChatImage(path);
    const r = ticketError(error);
    return { ok: false, error: r.ok ? "Could not send." : r.error };
  }
  return { ok: true };
}
