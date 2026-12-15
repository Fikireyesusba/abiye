"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { TICKET_STATUSES } from "@/lib/support/topics";
import { dispatchSoon } from "@/lib/telegram/dispatch";
import type { ChatSendResult, ChatState } from "@/lib/tickets/chat";
import { dbError, fail, ok, type ActionResult } from "./result";

/** Staff: change status / assignee and/or write to the customer (or an internal note). */
export async function updateTicket(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requirePermission("support.manage", "queue.level_one", "queue.level_two", "queue.level_three"); // the database checks the ticket's level
  const parsed = z.object({
    ticketId: z.guid(),
    status: z.enum(TICKET_STATUSES).optional(),
    assignee: z.union([z.guid(), z.literal("none"), z.literal("")]).optional(),
    message: z.string().trim().max(3000).optional(),
    internal: z.boolean(),
  }).safeParse({
    ticketId: fd.get("ticketId"), status: fd.get("status") || undefined, assignee: fd.get("assignee") ?? undefined,
    message: fd.get("message") ?? undefined, internal: fd.get("internal") === "on",
  });
  if (!parsed.success) return fail("Invalid request.");
  const d = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("admin_update_ticket", {
    p_ticket_id: d.ticketId, p_status: d.status, p_assigned_to: d.assignee && d.assignee !== "none" ? d.assignee : undefined,
    p_unassign: d.assignee === "none", p_message: d.message || undefined, p_internal: d.internal,
  });
  if (error) return dbError(error);
  dispatchSoon(); // email + phone notification to the customer
  revalidatePath(`/admin/support/${d.ticketId}`);
  revalidatePath("/admin", "layout");
  return ok(d.message ? (d.internal ? "Internal note saved." : "Reply sent.") : "Ticket updated.");
}

/** Move a ticket to another queue: L1 (first line) → L2 (Engineering) → L3 (Super Admin), or back down. */
export async function moveTicket(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requirePermission("support.manage", "queue.level_one", "queue.level_two", "queue.level_three");
  const v = z.object({ ticketId: z.guid(), level: z.coerce.number().int().min(1).max(3), note: z.string().trim().min(3, "Say why (at least 3 characters).").max(1000) })
    .safeParse({ ticketId: fd.get("ticketId"), level: fd.get("level"), note: fd.get("note") ?? "" });
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Invalid request.");
  const { error } = await (await createSupabaseServerClient()).rpc("admin_ticket_move", { p_ticket_id: v.data.ticketId, p_level: v.data.level, p_note: v.data.note });
  if (error) return error.message === "note_required" ? fail("Say why (at least 3 characters).") : dbError(error);
  dispatchSoon();
  revalidatePath(`/admin/support/${v.data.ticketId}`);
  revalidatePath("/admin", "layout");
  return ok(`Moved to L${v.data.level}.`);
}

/** Delete closed / resolved tickets opened in a date range — only after they were exported (checked by the database). */
export async function clearTickets(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requirePermission("support.manage");
  const day = /^\d{4}-\d{2}-\d{2}$/;
  const from = String(fd.get("from") ?? ""), to = String(fd.get("to") ?? "");
  if (!day.test(from) || !day.test(to) || to < from) return fail("Choose a valid date range.");
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_clear_tickets", { p_from: from, p_to: to });
  if (error) return error.message === "invalid_request"
    ? fail("Download the Support tickets Excel export of these dates first (same or wider dates), then clear within 30 minutes.") : dbError(error);
  revalidatePath("/admin/support");
  revalidatePath("/admin/exports");
  return ok(`Cleared ${data ?? 0} closed ticket(s).`);
}

/** Ticket chat (staff): messages after `after`, internal notes included. */
export async function staffChatPoll(ticketId: string, after: number): Promise<ChatState | null> {
  await requirePermission("support.view", "queue.level_one", "queue.level_two", "queue.level_three");
  if (!z.guid().safeParse(ticketId).success) return null;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_ticket_chat", { p_ticket_id: ticketId, p_after: Math.max(0, Math.floor(after || 0)) });
  if (error || !data) return null;
  return data as unknown as ChatState;
}

/** Ticket chat (staff): a message to the courier / shop, or an internal note. */
export async function staffChatSend(ticketId: string, body: string, internal: boolean): Promise<ChatSendResult> {
  await requirePermission("support.manage", "queue.level_one", "queue.level_two", "queue.level_three"); // the database checks the ticket's level
  const v = z.object({ ticketId: z.guid(), body: z.string().trim().min(1, "Write a message.").max(3000, "At most 3000 characters.") }).safeParse({ ticketId, body });
  if (!v.success) return { ok: false, error: v.error.issues[0]?.message ?? "Write a message." };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("admin_update_ticket", { p_ticket_id: v.data.ticketId, p_message: v.data.body, p_internal: internal === true });
  if (error) {
    const r = dbError(error);
    return { ok: false, error: r.ok ? "Could not send." : r.error };
  }
  dispatchSoon();
  return { ok: true };
}
