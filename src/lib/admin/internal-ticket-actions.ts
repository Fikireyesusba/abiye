"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requirePermission } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { dispatchSoon } from "@/lib/telegram/dispatch";
import { APPROVAL_CATEGORIES, ENGINEERING_CATEGORIES, ENGINEERING_STATUSES, PRIORITIES, TICKET_KINDS } from "./internal-tickets";
import { dbError, fail, ok, type ActionResult } from "./result";

const refresh = (id?: string) => {
  revalidatePath("/admin/internal-tickets");
  if (id) revalidatePath(`/admin/internal-tickets/${id}`);
  revalidatePath("/admin", "layout"); // yellow menu marker
};

/** Any staff member: open an engineering ticket, an access request or an approval request. */
export async function createInternalTicket(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requirePermission("internal_tickets.create");
  const parsed = z.object({
    kind: z.enum(TICKET_KINDS),
    category: z.string().max(20),
    priority: z.enum(PRIORITIES),
    title: z.string().trim().min(3, "Title: at least 3 characters.").max(120),
    body: z.string().trim().min(3, "Please describe your request.").max(4000),
    permission: z.string().max(60),
  }).safeParse({
    kind: fd.get("kind"), category: fd.get("category") ?? "other", priority: fd.get("priority") ?? "normal",
    title: fd.get("title") ?? "", body: fd.get("body") ?? "", permission: fd.get("permission") ?? "",
  });
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the form.");
  const d = parsed.data;
  if (d.kind === "engineering" && !(ENGINEERING_CATEGORIES as readonly string[]).includes(d.category)) return fail("Choose what it is about.");
  if (d.kind === "approval" && !(APPROVAL_CATEGORIES as readonly string[]).includes(d.category)) return fail("Choose what it is about.");
  if (d.kind === "access" && !/^[a-z_]+\.[a-z_]+$/.test(d.permission)) return fail("Choose the access you need.");
  const supabase = await createSupabaseServerClient();
  const { data: id, error } = await supabase.rpc("staff_create_ticket", {
    p: { kind: d.kind, category: d.category, priority: d.priority, title: d.title, body: d.body, permission: d.kind === "access" ? d.permission : null },
  });
  if (error) return error.message === "invalid_request" && d.kind === "access"
    ? fail("You already have that access (or it does not exist).") : dbError(error);
  dispatchSoon(); // Telegram (security & admin group)
  refresh();
  redirect(`/admin/internal-tickets/${id}`);
}

/** Requester or handler writes in the ticket's conversation. */
export async function replyInternalTicket(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requirePermission("internal_tickets.create", "internal_tickets.engineering");
  const parsed = z.object({ ticketId: z.guid(), body: z.string().trim().min(1, "Write a message.").max(4000) })
    .safeParse({ ticketId: fd.get("ticketId"), body: fd.get("body") ?? "" });
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid request.");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("staff_ticket_reply", { p_ticket: parsed.data.ticketId, p_body: parsed.data.body });
  if (error) return error.message === "invalid_transition" ? fail("This request is finished — open a new one if you need more.") : dbError(error);
  refresh(parsed.data.ticketId);
  return ok("Message sent.");
}

/** Engineering: change status / take or assign the ticket (with an optional note). */
export async function updateInternalTicket(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requirePermission("internal_tickets.engineering");
  const parsed = z.object({
    ticketId: z.guid(), status: z.enum(ENGINEERING_STATUSES), assignee: z.union([z.guid(), z.literal("")]), note: z.string().trim().max(1000),
  }).safeParse({ ticketId: fd.get("ticketId"), status: fd.get("status"), assignee: fd.get("assignee") ?? "", note: fd.get("note") ?? "" });
  if (!parsed.success) return fail("Invalid request.");
  const d = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("admin_ticket_update", { p_ticket: d.ticketId, p_status: d.status, p_assignee: d.assignee || undefined, p_note: d.note || undefined });
  if (error) return dbError(error);
  dispatchSoon();
  refresh(d.ticketId);
  return ok("Ticket updated.");
}

/** Super Admin: approve (access requests: the permission is given at once) or reject (reason required). */
export async function decideInternalTicket(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requirePermission("internal_tickets.create");
  if (ctx.role !== "super_admin") return fail("Only the Super Admin decides requests.");
  const parsed = z.object({ ticketId: z.guid(), decision: z.enum(["approve", "reject"]), note: z.string().trim().max(1000) })
    .safeParse({ ticketId: fd.get("ticketId"), decision: fd.get("decision"), note: fd.get("note") ?? "" });
  if (!parsed.success) return fail("Invalid request.");
  const d = parsed.data;
  if (d.decision === "reject" && !d.note) return fail("Please write why it is rejected.");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("admin_decide_ticket", { p_ticket: d.ticketId, p_approve: d.decision === "approve", p_note: d.note || undefined });
  if (error) return error.message === "invalid_transition" ? fail("This request was already decided.") : dbError(error);
  dispatchSoon();
  refresh(d.ticketId);
  revalidatePath("/admin/staff");
  return ok(d.decision === "approve" ? "Approved." : "Rejected.");
}
