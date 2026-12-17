"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireEdit } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { dispatchSoon } from "@/lib/telegram/dispatch";
import { APPROVAL_CATEGORIES, ENGINEERING_CATEGORIES, ENGINEERING_STATUSES, PRIORITIES, TICKET_KINDS } from "./internal-tickets";
import { dbError, fail, ok, type ActionResult } from "./result";
import { normalizeEthiopianPhone } from "@/lib/validation/phone";

/** Engineering ticket for someone who phoned Operations (0142): kind + at least one of User ID, phone, order number. */
function callerFrom(fd: FormData): { caller: Record<string, string> | null } | { error: string } {
  if (fd.get("hasCaller") !== "on") return { caller: null };
  const kind = String(fd.get("callerKind") ?? "");
  if (!["customer", "courier", "shop"].includes(kind)) return { error: "Choose who called." };
  const userId = String(fd.get("callerUserId") ?? "").replace(/\s/g, "");
  const phoneRaw = String(fd.get("callerPhone") ?? "").trim();
  const order = String(fd.get("callerOrder") ?? "").replace(/\s/g, "").toUpperCase().slice(0, 30);
  if (userId && !/^\d{6}$/.test(userId)) return { error: "User ID: 6 digits." };
  const phone = phoneRaw ? normalizeEthiopianPhone(phoneRaw) : null;
  if (phoneRaw && !phone) return { error: "Phone: enter an Ethiopian number (09… or +2519…)." };
  if (order && !/^[A-Z0-9-]{3,30}$/.test(order)) return { error: "Order number: check it." };
  if (!userId && !phone && !order) return { error: "Who called: give their User ID, phone or order number." };
  const caller: Record<string, string> = { kind };
  if (userId) caller.user_id = userId;
  if (phone) caller.phone = phone;
  if (order) caller.order_number = order;
  return { caller };
}

const CALLER_ERRORS: Record<string, string> = {
  user_not_found: "Who called: no account matches that User ID or phone.",
  order_not_found: "Who called: no order with that number.",
  invalid_phone: "Phone: enter an Ethiopian number (09… or +2519…).",
};

const refresh = (id?: string) => {
  revalidatePath("/admin/internal-tickets");
  if (id) revalidatePath(`/admin/internal-tickets/${id}`);
  revalidatePath("/admin", "layout"); // yellow menu marker
};

/** Any staff member: open an engineering ticket, an access request or an approval request. */
export async function createInternalTicket(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("internal_tickets.create");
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
  if (d.kind === "access" && !/^[a-z_]+\.[a-z_]+$/.test(d.permission)) return fail("Choose the access they need.");
  // For whom (a team member) — access requests always for someone else; the template's labels and their answers.
  const forRaw = String(fd.get("for") ?? "");
  const forId = /^[0-9a-f-]{36}$/i.test(forRaw) ? forRaw : null;
  if (d.kind === "access" && !forId) return fail("Choose the team member the access is for.");
  const tpl = Number(fd.get("templateId") ?? "");
  const fields: Record<string, string> = {};
  for (let i = 0; i < 12; i++) {
    const label = String(fd.get(`label_${i}`) ?? "").trim().slice(0, 60);
    const value = String(fd.get(`value_${i}`) ?? "").trim().slice(0, 500);
    if (label && value) fields[label] = value;
  }
  const c = d.kind === "engineering" ? callerFrom(fd) : { caller: null };
  if ("error" in c) return fail(c.error);
  const supabase = await createSupabaseServerClient();
  const { data: id, error } = await supabase.rpc("staff_create_ticket", {
    p: { kind: d.kind, category: d.category, priority: d.priority, title: d.title, body: d.body, permission: d.kind === "access" ? d.permission : null,
         for: forId, template_id: Number.isInteger(tpl) && tpl > 0 ? tpl : null, fields, ...(c.caller ? { caller: c.caller } : {}) },
  });
  if (error) {
    if (c.caller && CALLER_ERRORS[error.message]) return fail(CALLER_ERRORS[error.message]);
    if (c.caller && error.message === "invalid_request") return fail("Who called: that account is not a " + c.caller.kind + " (check the type, User ID or phone).");
    return error.message === "invalid_request" && d.kind === "access"
      ? fail("They already have that access (or it does not exist).") : dbError(error);
  }
  dispatchSoon(); // Telegram (security & admin group)
  refresh();
  redirect(`/admin/internal-tickets/${id}`);
}

/** Requester or handler writes in the ticket's conversation. */
export async function replyInternalTicket(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("internal_tickets.create", "internal_tickets.engineering");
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
  await requireEdit("internal_tickets.engineering");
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
  const ctx = await requireEdit("internal_tickets.create");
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

/** Engineering: add or change a request template (its labels are the fields people fill in). */
export async function saveTicketTemplate(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("internal_tickets.engineering");
  const labels = String(fd.get("labels") ?? "").split(/\r?\n|,/).map((x) => x.trim()).filter(Boolean).slice(0, 12);
  const parsed = z.object({
    id: z.union([z.literal(""), z.coerce.number().int().positive()]),
    kind: z.enum(TICKET_KINDS), name: z.string().trim().min(2, "Name: 2–80 characters.").max(80), category: z.string().max(20),
    body_hint: z.string().trim().max(1000), is_active: z.boolean(),
  }).safeParse({ id: fd.get("id") ?? "", kind: fd.get("kind"), name: fd.get("name") ?? "", category: fd.get("category") ?? "other",
    body_hint: fd.get("body_hint") ?? "", is_active: fd.get("is_active") === "on" });
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the form.");
  if (labels.some((l) => l.length > 60)) return fail("Each label: up to 60 characters.");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("admin_save_ticket_template", { p: { ...parsed.data, id: parsed.data.id === "" ? null : parsed.data.id, labels } });
  if (error) return dbError(error);
  revalidatePath("/admin/internal-tickets");
  return ok(parsed.data.id === "" ? "Template added." : "Template saved.");
}

/** Engineering (engineering tickets) or Super Admin (all): change the priority P1–P4. */
export async function setInternalTicketPriority(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("internal_tickets.create", "internal_tickets.engineering");
  const parsed = z.object({ ticketId: z.guid(), priority: z.coerce.number().int().min(1).max(4) }).safeParse({ ticketId: fd.get("ticketId"), priority: fd.get("priority") });
  if (!parsed.success) return fail("Choose P1–P4.");
  const { error } = await (await createSupabaseServerClient()).rpc("admin_internal_ticket_set_priority", { p_ticket_id: parsed.data.ticketId, p_priority: parsed.data.priority });
  if (error) return dbError(error);
  refresh(parsed.data.ticketId);
  return ok(`Priority set to P${parsed.data.priority}.`);
}
