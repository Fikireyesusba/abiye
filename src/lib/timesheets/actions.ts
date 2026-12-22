"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { dbError, fail, ok, type ActionResult } from "@/lib/admin/result";
import { requireAdmin } from "@/lib/auth/guards";
import { rateLimitAll } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === "string")) as Record<string, string>;
const day = z.iso.date("Choose a day.");
const LOCKED = "This week is submitted or approved and cannot change.";
const tsError = (e: { message?: string; details?: string | null; code?: string }) =>
  e.message === "invalid_request" && e.details === "locked" ? fail(LOCKED)
    : e.message === "invalid_request" && e.details === "note" ? fail("Write a note for the employee (at least 3 characters).")
    : e.message === "invalid_request" && e.details === "status" ? fail("This week is not waiting for approval.")
    : e.message === "not_their_manager" ? fail("Only the employee's manager can do that.")
    : dbError(e);

async function guard(key: string) {
  const ctx = await requireAdmin();
  if (!(await rateLimitAll([[`timesheet:${key}:${ctx.userId}`, 200, 3600]]))) return null;
  return ctx;
}
const refresh = () => { revalidatePath("/admin/account/timesheet"); revalidatePath("/admin/team", "layout"); revalidatePath("/hr", "layout"); };

/** The employee: + or − time on one day, with a reason. */
export async function addAdjustment(_p: ActionResult | null, fd: FormData): Promise<ActionResult> {
  if (!(await guard("edit"))) return fail("Too many changes. Please wait a while.");
  const v = z.object({
    day, sign: z.enum(["plus", "minus"]),
    hours: z.coerce.number().int().min(0).max(12), minutes: z.coerce.number().int().min(0).max(59),
    reason: z.string().trim().min(3, "Write the reason (at least 3 characters).").max(300),
  }).safeParse(form(fd));
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Check the correction.");
  const m = (v.data.hours * 60 + v.data.minutes) * (v.data.sign === "minus" ? -1 : 1);
  if (m === 0) return fail("Enter the hours or minutes to add or remove.");
  const { error } = await (await createSupabaseServerClient()).rpc("timesheet_adjust", { p_day: v.data.day, p_minutes: m, p_reason: v.data.reason });
  if (error) return tsError(error);
  refresh();
  return ok("Correction added.");
}

export async function removeAdjustment(_p: ActionResult | null, fd: FormData): Promise<ActionResult> {
  if (!(await guard("edit"))) return fail("Too many changes. Please wait a while.");
  const id = z.coerce.number().int().positive().safeParse(fd.get("id"));
  if (!id.success) return fail("Invalid request.");
  const { error } = await (await createSupabaseServerClient()).rpc("timesheet_remove_adjustment", { p_id: id.data });
  if (error) return tsError(error);
  refresh();
  return ok("Correction removed.");
}

export async function submitTimesheet(_p: ActionResult | null, fd: FormData): Promise<ActionResult> {
  if (!(await guard("edit"))) return fail("Too many changes. Please wait a while.");
  const v = z.object({ week: day, note: z.string().trim().max(1000).default("") }).safeParse(form(fd));
  if (!v.success) return fail("Invalid request.");
  const { error } = await (await createSupabaseServerClient()).rpc("timesheet_submit", { p_week: v.data.week, p_note: v.data.note });
  if (error) return tsError(error);
  refresh();
  return ok("Timesheet submitted to your manager.");
}

/** The supervisor: approve, or send back with a note. */
export async function decideTimesheet(_p: ActionResult | null, fd: FormData): Promise<ActionResult> {
  if (!(await guard("decide"))) return fail("Too many changes. Please wait a while.");
  const v = z.object({ profile: z.guid(), week: day, intent: z.enum(["approve", "return"]), note: z.string().trim().max(1000).default("") }).safeParse(form(fd));
  if (!v.success) return fail("Invalid request.");
  const { error } = await (await createSupabaseServerClient()).rpc("timesheet_decide", {
    p_profile: v.data.profile, p_week: v.data.week, p_approve: v.data.intent === "approve", p_note: v.data.note,
  });
  if (error) return tsError(error);
  refresh();
  return ok(v.data.intent === "approve" ? "Timesheet approved." : "Timesheet sent back.");
}

/** The supervisor switches an agent's status. */
export async function setAgentStatus(_p: ActionResult | null, fd: FormData): Promise<ActionResult> {
  if (!(await guard("status"))) return fail("Too many changes. Please wait a while.");
  const v = z.object({ agent: z.guid(), status: z.enum(["off", "available", "break", "meeting", "lunch"]) }).safeParse(form(fd));
  if (!v.success) return fail("Invalid request.");
  const { error } = await (await createSupabaseServerClient()).rpc("team_set_status", { p_agent: v.data.agent, p_status: v.data.status });
  if (error) return tsError(error);
  refresh();
  return ok("Status changed.");
}
