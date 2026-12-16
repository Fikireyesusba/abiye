"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { rateLimit } from "@/lib/security/rate-limit";
import { removeChatImage, removeOrphanChatImages, signChatImages, uploadChatImage } from "@/lib/tickets/images";
import { requirePermission } from "@/lib/auth/guards";
import { isEscalation, QUEUE_SHORT } from "@/lib/tickets/queues";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { TICKET_STATUSES } from "@/lib/support/topics";
import { dispatchSoon } from "@/lib/telegram/dispatch";
import type { ChatSendResult, ChatState } from "@/lib/tickets/chat";
import { dbError, fail, ok, type ActionResult } from "./result";

/** Staff: change status / assignee and/or write to the customer (or an internal note). */
export async function updateTicket(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requirePermission("support.manage", "queue.level_one", "queue.level_two", "queue.level_three", "queue.hr", "queue.finance"); // the database checks the ticket's level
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
  await requirePermission("support.manage", "queue.level_one", "queue.level_two", "queue.level_three", "queue.hr", "queue.finance");
  const v = z.object({
    ticketId: z.guid(), level: z.coerce.number().int().min(1).max(5), from: z.coerce.number().int().min(1).max(5).optional().catch(undefined),
    note: z.string().trim().max(1000).optional(),
    done: z.string().trim().max(400).optional(), expected: z.string().trim().max(400).optional(), steps: z.string().trim().max(150).optional(),
  }).safeParse({ ticketId: fd.get("ticketId"), level: fd.get("level"), from: fd.get("from") ?? undefined, note: fd.get("note") ?? undefined,
    done: fd.get("done") ?? undefined, expected: fd.get("expected") ?? undefined, steps: fd.get("steps") ?? undefined });
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Invalid request.");
  const d = v.data;
  let note = d.note ?? "";
  // Escalating (to a higher level): the escalation template — what was done, and what is expected (why escalate).
  if (d.from !== undefined && isEscalation(d.from, d.level)) {
    if ((d.done ?? "").length < 10) return fail("Troubleshooting already done: at least 10 characters.");
    if ((d.expected ?? "").length < 10) return fail("What is expected / why escalate: at least 10 characters.");
    note = `ESCALATION\nTroubleshooting already done: ${d.done}\nExpected from L${d.level} (why escalate): ${d.expected}` + (d.steps ? `\nSteps / who is affected: ${d.steps}` : "");
  }
  if (note.length < 3) return fail("Say why (at least 3 characters).");
  const { error } = await (await createSupabaseServerClient()).rpc("admin_ticket_move", { p_ticket_id: d.ticketId, p_level: d.level, p_note: note });
  if (error) return error.message === "note_required" ? fail("Say why (at least 3 characters).") : dbError(error);
  dispatchSoon();
  revalidatePath(`/admin/support/${d.ticketId}`);
  revalidatePath("/admin", "layout");
  return ok(`Moved to ${QUEUE_SHORT[d.level]}.`);
}

/** Change a ticket's priority (P1–P4). */
export async function setTicketPriority(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requirePermission("support.manage", "queue.level_one", "queue.level_two", "queue.level_three", "queue.hr", "queue.finance");
  const v = z.object({ ticketId: z.guid(), priority: z.coerce.number().int().min(1).max(4) }).safeParse({ ticketId: fd.get("ticketId"), priority: fd.get("priority") });
  if (!v.success) return fail("Choose P1–P4.");
  const { error } = await (await createSupabaseServerClient()).rpc("admin_ticket_set_priority", { p_ticket_id: v.data.ticketId, p_priority: v.data.priority });
  if (error) return dbError(error);
  revalidatePath(`/admin/support/${v.data.ticketId}`);
  revalidatePath("/admin/queues");
  return ok(`Priority set to P${v.data.priority}.`);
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
  await removeOrphanChatImages().catch(() => {});
  revalidatePath("/admin/support");
  revalidatePath("/admin/exports");
  return ok(`Cleared ${data ?? 0} closed ticket(s).`);
}

/** Ticket chat (staff): messages after `after`, internal notes included. */
export async function staffChatPoll(ticketId: string, after: number): Promise<ChatState | null> {
  await requirePermission("support.view", "queue.level_one", "queue.level_two", "queue.level_three", "queue.hr", "queue.finance");
  if (!z.guid().safeParse(ticketId).success) return null;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_ticket_chat", { p_ticket_id: ticketId, p_after: Math.max(0, Math.floor(after || 0)) });
  if (error || !data) return null;
  return signChatImages(data as unknown as ChatState);
}

/** Ticket chat (staff): a message to the courier / shop, or an internal note. */
export async function staffChatSend(ticketId: string, body: string, internal: boolean, image?: FormData): Promise<ChatSendResult> {
  const ctx = await requirePermission("support.manage", "queue.level_one", "queue.level_two", "queue.level_three", "queue.hr", "queue.finance"); // the database checks the ticket's level
  const file = image?.get("image") ?? null;
  const v = z.object({ ticketId: z.guid(), body: z.string().trim().max(3000, "At most 3000 characters.") }).safeParse({ ticketId, body });
  if (!v.success) return { ok: false, error: v.error.issues[0]?.message ?? "Write a message." };
  if (!v.data.body && !file) return { ok: false, error: "Write a message or add a screenshot." };
  const supabase = await createSupabaseServerClient();
  let path: string | undefined;
  if (file) {
    if (!(await rateLimit(`ticket-image:${ctx.userId}`, 60, 3600))) return { ok: false, error: "Too many screenshots. Please wait a while." };
    const { data: can } = await supabase.rpc("admin_ticket_chat", { p_ticket_id: v.data.ticketId, p_after: 2147483647 });
    if (!can || (can as { can_write?: boolean }).can_write === false) return { ok: false, error: "You cannot write in this ticket." };
    const up = await uploadChatImage(v.data.ticketId, file);
    if ("error" in up) return { ok: false, error: up.error };
    path = up.path;
  }
  const { error } = await supabase.rpc("admin_update_ticket", { p_ticket_id: v.data.ticketId, p_message: v.data.body || undefined, p_internal: internal === true, p_image: path });
  if (error) {
    if (path) await removeChatImage(path);
    const r = dbError(error);
    return { ok: false, error: r.ok ? "Could not send." : r.error };
  }
  dispatchSoon();
  return { ok: true };
}
