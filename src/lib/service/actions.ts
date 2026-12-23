"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireAdmin, requireEdit } from "@/lib/auth/guards";
import { dbError, fail, ok, type ActionResult } from "@/lib/admin/result";
import { rateLimitAll } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { dispatchSoon } from "@/lib/telegram/dispatch";
import { CHANGE_CODES, CHANGE_TYPES, IMPACTS, RECORD_TYPES, RESOLUTION_CODES, RISKS, SERVICES, URGENCIES } from "./service";

const refresh = (source: "internal" | "customer", id: string) => {
  revalidatePath(`/service/${source}/${id}`);
  revalidatePath("/service", "layout");
};
const RESOLVE_ERRORS: Record<string, string> = {
  resolution_notes: "Resolution notes: at least 10 characters.",
  resolution_code: "Choose a resolution code.",
  "review first": "A change is closed after Review (or cancelled).",
};
const keys = <T extends object>(o: T) => Object.keys(o) as [string, ...string[]];
const text = (min: number, max: number, what: string) => z.string().trim().min(min, `${what}: at least ${min} characters.`).max(max);

/** Create an incident, a request or a change (staff). */
export async function createRecord(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requireEdit("internal_tickets.create");
  if (!(await rateLimitAll([[`service:create:${ctx.userId}`, 20, 900]]))) return fail("Too many new tickets. Please wait a few minutes.");
  const type = z.enum(RECORD_TYPES).safeParse(fd.get("type"));
  if (!type.success) return fail("Choose incident, request or change.");
  const base = z.object({
    title: text(3, 120, "Short description"), body: text(10, 4000, "Description"),
    group: z.string().regex(/^\d{1,10}$/).optional().or(z.literal("")),
  }).safeParse({ title: fd.get("title"), body: fd.get("body"), group: fd.get("group") ?? "" });
  if (!base.success) return fail(base.error.issues[0]?.message ?? "Check the form.");
  const p: Record<string, unknown> = { type: type.data, title: base.data.title, body: base.data.body, group: base.data.group || null };
  if (type.data !== "request") {
    const f = z.object({
      affected_service: z.enum(keys(SERVICES), { message: "Choose the affected service." }),
      impact: z.enum(keys(IMPACTS), { message: "Choose the impact." }),
      urgency: z.enum(keys(URGENCIES), { message: "Choose the urgency." }),
      category: z.enum(["bug", "feature", "device", "account", "data", "other"]).optional(),
    }).safeParse({ affected_service: fd.get("affected_service"), impact: fd.get("impact"), urgency: fd.get("urgency"), category: fd.get("category") || undefined });
    if (!f.success) return fail(f.error.issues[0]?.message ?? "Check the form.");
    Object.assign(p, f.data);
  } else {
    const kind = z.enum(["engineering", "approval"]).safeParse(fd.get("kind") || "engineering");
    const category = String(fd.get("category") || "other");
    if (!kind.success) return fail("Choose what kind of request.");
    Object.assign(p, { kind: kind.data, category, priority: "normal" });
  }
  if (type.data === "change") {
    const c = z.object({
      change_type: z.enum(keys(CHANGE_TYPES), { message: "Choose the change type." }),
      risk: z.enum(keys(RISKS), { message: "Choose the risk." }),
      planned_start: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Planned start: date and time."),
      planned_end: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Planned end: date and time."),
      implementation_plan: text(10, 4000, "Implementation plan"), backout_plan: text(10, 4000, "Back-out plan"), test_plan: text(10, 4000, "Test plan"),
    }).safeParse(Object.fromEntries(["change_type", "risk", "planned_start", "planned_end", "implementation_plan", "backout_plan", "test_plan"].map((k) => [k, fd.get(k) ?? ""])));
    if (!c.success) return fail(c.error.issues[0]?.message ?? "Check the form.");
    // The form's date-times are Warsaw time.
    const { zonedToIso } = await import("@/lib/datetime");
    const start = zonedToIso(c.data.planned_start), end = zonedToIso(c.data.planned_end);
    if (!start || !end || end <= start) return fail("The planned end must be after the planned start.");
    Object.assign(p, c.data, { planned_start: start, planned_end: end });
  }
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("service_create", { p: p as never });
  if (error) return dbError(error);
  dispatchSoon();
  const id = (data as { id?: string } | null)?.id;
  revalidatePath("/service", "layout");
  redirect(`/service/internal/${id}?created=1`);
}

/** Resolve / close with a resolution code and notes (mandatory). */
export async function resolveRecord(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireAdmin();
  const v = z.object({
    source: z.enum(["internal", "customer"]), id: z.guid(), status: z.enum(["resolved", "closed"]),
    code: z.enum([...keys(RESOLUTION_CODES), ...keys(CHANGE_CODES)], { message: "Choose a resolution code." }),
    notes: text(10, 4000, "Resolution notes"),
  }).safeParse({ source: fd.get("source"), id: fd.get("id"), status: fd.get("status") || "resolved", code: fd.get("code"), notes: fd.get("notes") });
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Check the form.");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("service_resolve", { p_source: v.data.source, p_id: v.data.id, p_status: v.data.status, p_code: v.data.code, p_notes: v.data.notes });
  if (error) return RESOLVE_ERRORS[String(error.details ?? "")] ? fail(RESOLVE_ERRORS[String(error.details)]) : dbError(error);
  dispatchSoon();
  refresh(v.data.source, v.data.id);
  return ok(v.data.status === "closed" ? "Closed." : "Resolved.");
}

/** Assignment group, affected service, impact and urgency of an internal record (priority follows). */
export async function updateRecord(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("internal_tickets.engineering");
  const v = z.object({
    id: z.guid(), group: z.string().regex(/^\d{0,10}$/), affected_service: z.enum(["", ...keys(SERVICES)]),
    impact: z.enum(["", ...keys(IMPACTS)]), urgency: z.enum(["", ...keys(URGENCIES)]),
  }).safeParse({ id: fd.get("id"), group: fd.get("group") ?? "", affected_service: fd.get("affected_service") ?? "", impact: fd.get("impact") ?? "", urgency: fd.get("urgency") ?? "" });
  if (!v.success) return fail("Check the form.");
  const { id, ...rest } = v.data;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("service_update", { p_ticket: id, p: rest });
  if (error) return dbError(error);
  refresh("internal", id);
  return ok("Saved.");
}

/** Change flow: next step, approve (→ scheduled) or reject (→ assess, with a note). */
export async function moveChange(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireAdmin();
  const v = z.object({ id: z.guid(), phase: z.enum(["authorize", "scheduled", "implement", "review", "assess"]), note: z.string().trim().max(1000) })
    .safeParse({ id: fd.get("id"), phase: fd.get("intent") || fd.get("phase"), note: fd.get("note") ?? "" });
  if (!v.success) return fail("Invalid request.");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("service_change_move", { p_ticket: v.data.id, p_phase: v.data.phase, p_note: v.data.note || undefined });
  if (error) return error.details === "note" ? fail("Write why it is not approved.") : dbError(error);
  refresh("internal", v.data.id);
  return ok("Change updated.");
}

/** A customer / courier / shop request points to a problem in a system: raise a linked incident. */
export async function raiseIncident(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("internal_tickets.create");
  const v = z.object({
    id: z.guid(), title: text(3, 120, "Short description"), body: text(10, 4000, "Description"),
    affected_service: z.enum(keys(SERVICES), { message: "Choose the affected service." }),
    impact: z.enum(keys(IMPACTS), { message: "Choose the impact." }), urgency: z.enum(keys(URGENCIES), { message: "Choose the urgency." }),
  }).safeParse({ id: fd.get("id"), title: fd.get("title"), body: fd.get("body"), affected_service: fd.get("affected_service"), impact: fd.get("impact"), urgency: fd.get("urgency") });
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Check the form.");
  const { id, ...p } = v.data;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("service_raise_incident", { p_ticket: id, p });
  if (error) return dbError(error);
  dispatchSoon();
  refresh("customer", id);
  return ok(`Incident ${(data as { number?: string } | null)?.number ?? ""} raised.`);
}
