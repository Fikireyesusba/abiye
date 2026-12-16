"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { removeChatImage, signChatImages, uploadChatImage } from "@/lib/tickets/images";
import { getCustomerUser } from "@/lib/account/session";
import { toAppError, type AppErrorCode } from "@/lib/errors";
import { rateLimit } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { dispatchSoon } from "@/lib/telegram/dispatch";
import { ORDER_REQUIRED, TICKET_TOPICS } from "./topics";
import { IMPACTS, type Impact } from "@/lib/tickets/priority";
import type { ChatSendResult, ChatState } from "@/lib/tickets/chat";


export type TicketState = { error?: AppErrorCode; field?: "topic" | "orderNumber" | "subject" | "details"; ticketId?: string; ticketNumber?: string; submitted?: number };

const ticketInput = z.object({
  topic: z.enum(TICKET_TOPICS),
  orderNumber: z.string().trim().max(20).optional().transform((v) => v || undefined),
  subject: z.string().trim().max(120).optional().transform((v) => v || undefined),
  details: z.string().trim().min(10).max(3000),
});

/** Signed-in customer opens a support ticket (checked again by the database). */
export async function createTicket(_prev: TicketState, fd: FormData): Promise<TicketState> {
  const submitted = Date.now();
  const user = await getCustomerUser();
  if (!user) return { error: "login_required", submitted };
  const parsed = ticketInput.safeParse({
    topic: fd.get("topic"), orderNumber: fd.get("orderNumber") ?? undefined, subject: fd.get("subject") ?? undefined, details: fd.get("details"),
  });
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path[0];
    return { error: "invalid_request", field: field === "topic" || field === "details" || field === "subject" ? field : undefined, submitted };
  }
  const d = parsed.data;
  // A short title for every ticket (same as couriers and shops).
  if (!d.subject || d.subject.length < 3) return { error: "invalid_request", field: "subject", submitted };
  if (ORDER_REQUIRED.includes(d.topic) && !d.orderNumber) return { error: "order_not_found", field: "orderNumber", submitted };
  if (!(await rateLimit(`ticket:${user.id}`, 10, 3600))) return { error: "rate_limited", submitted };
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("customer_create_ticket", {
    p_category: d.topic, p_order_number: d.orderNumber ?? "", p_subject: d.subject ?? "", p_details: d.details,
  });
  if (error) {
    const code = toAppError(error).code;
    return { error: code, field: code === "order_not_found" ? "orderNumber" : undefined, submitted };
  }
  const r = data as { ticket_id: string; ticket_number: string };
  // How bad it is → priority P1–P4 (with the topic's rule). Not chosen = "something else".
  const impact = String(fd.get("impact") ?? "");
  if (IMPACTS.includes(impact as Impact) && impact !== "other") await supabase.rpc("ticket_set_impact", { p_ticket_id: r.ticket_id, p_impact: impact });
  dispatchSoon(); // to the support Telegram group
  revalidatePath("/support");
  return { ticketId: r.ticket_id, ticketNumber: r.ticket_number, submitted };
}

export type ReplyState = { error?: AppErrorCode; ok?: boolean; submitted?: number };

export async function replyTicket(_prev: ReplyState, fd: FormData): Promise<ReplyState> {
  const submitted = Date.now();
  const user = await getCustomerUser();
  if (!user) return { error: "login_required", submitted };
  const parsed = z.object({ ticketId: z.guid(), body: z.string().trim().min(1).max(3000) }).safeParse({ ticketId: fd.get("ticketId"), body: fd.get("body") });
  if (!parsed.success) return { error: "invalid_request", submitted };
  if (!(await rateLimit(`ticket-reply:${user.id}`, 30, 3600))) return { error: "rate_limited", submitted };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("customer_reply_ticket", { p_ticket_id: parsed.data.ticketId, p_body: parsed.data.body });
  if (error) return { error: toAppError(error).code, submitted };
  dispatchSoon();
  revalidatePath(`/support/${parsed.data.ticketId}`);
  return { ok: true, submitted };
}

export type RateState = { error?: AppErrorCode; ok?: boolean };

/** 1–5 stars (optional comment) for a resolved / closed ticket. */
export async function rateTicket(_prev: RateState, fd: FormData): Promise<RateState> {
  const user = await getCustomerUser();
  if (!user) return { error: "login_required" };
  const parsed = z.object({ ticketId: z.guid(), rating: z.coerce.number().int().min(1).max(5), comment: z.string().trim().max(500).optional() })
    .safeParse({ ticketId: fd.get("ticketId"), rating: fd.get("rating"), comment: fd.get("comment") ?? undefined });
  if (!parsed.success) return { error: "invalid_request" };
  if (!(await rateLimit(`ticket-rate:${user.id}`, 20, 3600))) return { error: "rate_limited" };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("customer_rate_ticket", { p_ticket_id: parsed.data.ticketId, p_rating: parsed.data.rating, p_comment: parsed.data.comment || undefined });
  if (error) return { error: toAppError(error).code };
  revalidatePath(`/support/${parsed.data.ticketId}`);
  return { ok: true };
}

/** Ticket chat (customer): new messages after `after` + state. Opening it marks the answers read (red dot). */
export async function customerChatPoll(ticketId: string, after: number): Promise<ChatState | null> {
  const user = await getCustomerUser();
  if (!user || !z.guid().safeParse(ticketId).success) return null;
  const { data, error } = await (await createSupabaseServerClient()).rpc("customer_ticket_chat", { p_ticket_id: ticketId, p_after: Math.max(0, Math.floor(after || 0)) });
  if (error || !data) return null;
  return signChatImages(data as unknown as ChatState);
}

/** Ticket chat (customer): write to Abiye. */
export async function customerChatSend(ticketId: string, body: string, image?: FormData): Promise<ChatSendResult> {
  const user = await getCustomerUser();
  if (!user) return { ok: false, error: "login_required" };
  const file = image?.get("image") ?? null;
  const v = z.object({ ticketId: z.guid(), body: z.string().trim().max(3000) }).safeParse({ ticketId, body });
  if (!v.success || (!v.data.body && !file)) return { ok: false, error: "invalid_request" };
  if (!(await rateLimit(`ticket-reply:${user.id}`, 60, 3600))) return { ok: false, error: "rate_limited" };
  const supabase = await createSupabaseServerClient();
  let path: string | undefined;
  if (file) {
    if (!(await rateLimit(`ticket-image:${user.id}`, 20, 3600))) return { ok: false, error: "rate_limited" };
    const { data: can } = await supabase.rpc("customer_ticket_chat", { p_ticket_id: v.data.ticketId, p_after: 2147483647 });
    if (!can || (can as { status?: string }).status === "closed") return { ok: false, error: "invalid_transition" };
    const up = await uploadChatImage(v.data.ticketId, file);
    if ("error" in up) return { ok: false, error: "invalid_files" };
    path = up.path;
  }
  const { error } = await supabase.rpc("customer_reply_ticket", { p_ticket_id: v.data.ticketId, p_body: v.data.body, p_image: path });
  if (error) {
    if (path) await removeChatImage(path);
    return { ok: false, error: toAppError(error).code };
  }
  dispatchSoon();
  revalidatePath("/support");
  return { ok: true };
}
