"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin, requireEdit } from "@/lib/auth/guards";
import { dbError, fail, ok, type ActionResult } from "@/lib/admin/result";
import { rateLimitAll } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { zonedToIso } from "@/lib/datetime";

/** HR self-service (0178). Employee actions run as the person (RLS + the RPCs check it is their own record). */
const DETAIL_ERRORS: Record<string, string> = {
  overlap: "You already have a request for some of these days.",
  dates: "Check the dates (holidays and days off cannot start in the past).",
  "no working days": "These dates have no working days (Monday–Friday).",
  reason: "Write a reason.",
  note: "Write a reason (at least 3 characters).",
  confirm: "Tick the box to confirm you completed the training.",
  "answer every question": "Answer every question.",
  "start the training first": "Open the training first (Start training).",
  "too many attempts": "Too many attempts. Ask HR to reset the course.",
  "own request": "You cannot decide on your own request.",
  employee: "This is for employees only.",
};
const err = (e: { code?: string; message?: string; details?: string | null }) => (e.details && DETAIL_ERRORS[e.details] ? fail(DETAIL_ERRORS[e.details]) : dbError(e));
const guid = z.guid();

// ---- Employee ----------------------------------------------------------------------------
export async function ackNews(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireAdmin();
  const id = guid.safeParse(fd.get("id"));
  if (!id.success) return fail("Invalid request.");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("hr_news_ack", { p_id: id.data });
  if (error) return err(error);
  revalidatePath("/hr/me");
  return ok("Thank you.");
}

export async function startCourse(assignment: string): Promise<void> {
  await requireAdmin();
  if (!guid.safeParse(assignment).success) return;
  const supabase = await createSupabaseServerClient();
  await supabase.rpc("my_course_start", { p_assignment: assignment });
  revalidatePath(`/hr/me/learning/${assignment}`);
}

export type QuizResult = (ActionResult & { score?: number; passed?: boolean; right?: number; total?: number }) | null;
export async function completeCourse(_prev: QuizResult, fd: FormData): Promise<QuizResult> {
  const ctx = await requireAdmin();
  const id = guid.safeParse(fd.get("id"));
  if (!id.success) return fail("Invalid request.");
  if (!(await rateLimitAll([[`hr:quiz:${ctx.userId}`, 15, 900]]))) return fail("Too many attempts. Please wait a few minutes.");
  const answers: Record<string, number> = {};
  for (const [k, v] of fd.entries()) {
    const m = /^q_([0-9a-f-]{36})$/.exec(k);
    if (m && /^\d$/.test(String(v))) answers[m[1]] = Number(v);
  }
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("my_course_complete", { p_assignment: id.data, p_answers: answers, p_confirm: fd.get("confirm") === "on" });
  if (error) return err(error);
  const r = data as { passed: boolean; score: number; right: number; total: number; pass_mark: number };
  revalidatePath("/hr/me", "layout");
  return r.passed
    ? { ok: true, message: `Completed — ${r.score}%.`, ...r }
    : { ok: false, error: `${r.right} of ${r.total} right (${r.score}%). You need ${r.pass_mark}%. Check the training and try again.`, ...r };
}

export async function requestLeave(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requireAdmin();
  if (!(await rateLimitAll([[`hr:leave:${ctx.userId}`, 20, 3600]]))) return fail("Too many requests. Please wait a while.");
  const v = z.object({
    kind: z.enum(["holiday", "day_off", "sick", "unpaid", "other"], { message: "Choose the type of leave." }),
    start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose the first day."),
    end_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose the last day."),
    reason: z.string().trim().max(1000),
    half_day: z.boolean(),
  }).safeParse({ kind: fd.get("kind"), start_date: fd.get("start_date"), end_date: fd.get("end_date") || fd.get("start_date"), reason: fd.get("reason") ?? "", half_day: fd.get("half_day") === "on" });
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Check the form.");
  if (v.data.end_date < v.data.start_date) return fail("The last day must be on or after the first day.");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("leave_request", { p: v.data });
  if (error) return err(error);
  revalidatePath("/hr/me/leave");
  return ok("Request sent.");
}

export async function cancelLeave(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireAdmin();
  const id = guid.safeParse(fd.get("id"));
  if (!id.success) return fail("Invalid request.");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("leave_cancel", { p_id: id.data });
  if (error) return err(error);
  revalidatePath("/hr/me/leave");
  return ok("Cancelled.");
}

/** Manager: approve (→ HR) or not approve (reason required). */
export async function managerDecideLeave(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireAdmin();
  const id = guid.safeParse(fd.get("id"));
  if (!id.success) return fail("Invalid request.");
  const approve = fd.get("decision") === "approve";
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("leave_manager_decide", { p_id: id.data, p_approve: approve, p_note: String(fd.get("note") ?? "").slice(0, 1000) });
  if (error) return err(error);
  revalidatePath("/hr/me/leave");
  return ok(approve ? "Approved — sent to HR." : "Not approved.");
}

// ---- HR ----------------------------------------------------------------------------------
export async function hrDecideLeave(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("hr.manage");
  const id = guid.safeParse(fd.get("id"));
  if (!id.success) return fail("Invalid request.");
  const approve = fd.get("decision") === "approve";
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("leave_hr_decide", { p_id: id.data, p_approve: approve, p_note: String(fd.get("note") ?? "").slice(0, 1000) });
  if (error) return err(error);
  revalidatePath("/hr/leave");
  return ok(approve ? "Approved." : "Not approved.");
}

export async function setLeaveAllowance(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("hr.manage");
  const v = z.object({ id: z.guid(), days: z.coerce.number().min(0).max(365) }).safeParse({ id: fd.get("id"), days: fd.get("days") });
  if (!v.success) return fail("Days: 0–365.");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("hr_set_leave_allowance", { p_employee: v.data.id, p_days: v.data.days });
  if (error) return err(error);
  revalidatePath("/hr/leave");
  return ok("Saved.");
}

export async function saveNews(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("hr.manage");
  const v = z.object({
    id: z.union([z.guid(), z.literal("")]), title: z.string().trim().min(3, "Title: at least 3 characters.").max(160),
    body: z.string().trim().min(1, "Write the news.").max(8000), link_url: z.union([z.literal(""), z.url({ protocol: /^https$/, message: "Link: https://… only." }).max(500)]),
    publish_at: z.string(),
  }).safeParse({ id: fd.get("id") ?? "", title: fd.get("title"), body: fd.get("body"), link_url: String(fd.get("link_url") ?? "").trim(), publish_at: fd.get("publish_at") ?? "" });
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Check the form.");
  const published = v.data.publish_at ? zonedToIso(v.data.publish_at) : null;
  if (v.data.publish_at && !published) return fail("Publish time: date and time.");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("hr_news_save", { p: {
    id: v.data.id, title: v.data.title, body: v.data.body, link_url: v.data.link_url, pinned: fd.get("pinned") === "on",
    needs_ack: fd.get("needs_ack") === "on", published_at: published ?? "",
  } });
  if (error) return err(error);
  revalidatePath("/hr/news");
  return ok("News saved.");
}

export async function deleteNews(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("hr.manage");
  const id = guid.safeParse(fd.get("id"));
  if (!id.success) return fail("Invalid request.");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("hr_news_delete", { p_id: id.data });
  if (error) return err(error);
  revalidatePath("/hr/news");
  return ok("Deleted.");
}

/** Course + questions. Questions arrive as q_text_<n>, q_opt_<n> (one option per line), q_ok_<n> (number of the right option, 1-based). */
export async function saveCourse(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("hr.manage");
  const v = z.object({
    id: z.union([z.guid(), z.literal("")]), title: z.string().trim().min(3, "Title: at least 3 characters.").max(160),
    description: z.string().trim().max(4000), url: z.url({ protocol: /^https$/, message: "Training link: https://… only." }).max(500),
    minutes: z.union([z.literal(""), z.coerce.number().int().min(1).max(6000)]), pass_mark: z.coerce.number().int().min(0).max(100),
  }).safeParse({ id: fd.get("id") ?? "", title: fd.get("title"), description: fd.get("description") ?? "", url: String(fd.get("url") ?? "").trim(),
    minutes: fd.get("minutes") ?? "", pass_mark: fd.get("pass_mark") ?? 80 });
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Check the form.");
  const questions: { question: string; options: string[]; correct: number }[] = [];
  for (let n = 1; n <= 30; n++) {
    const q = String(fd.get(`q_text_${n}`) ?? "").trim();
    if (!q) continue;
    const options = String(fd.get(`q_opt_${n}`) ?? "").split("\n").map((s) => s.trim()).filter(Boolean).slice(0, 6);
    const right = Number(fd.get(`q_ok_${n}`));
    if (q.length < 3 || q.length > 500) return fail(`Question ${n}: 3–500 characters.`);
    if (options.length < 2) return fail(`Question ${n}: at least two answers, one per line.`);
    if (!Number.isInteger(right) || right < 1 || right > options.length) return fail(`Question ${n}: choose which answer is right (1–${options.length}).`);
    questions.push({ question: q, options, correct: right - 1 });
  }
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("hr_course_save", { p: { ...v.data, is_active: fd.get("is_active") !== "off", questions } });
  if (error) return err(error);
  revalidatePath("/hr/courses", "layout");
  return ok("Course saved.");
}

export async function assignCourse(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("hr.manage");
  const course = guid.safeParse(fd.get("course"));
  const people = fd.getAll("people").map(String).filter((p) => guid.safeParse(p).success).slice(0, 500);
  const due = String(fd.get("due") ?? "");
  if (!course.success || people.length === 0) return fail("Choose at least one person.");
  if (due && !/^\d{4}-\d{2}-\d{2}$/.test(due)) return fail("Due date: choose a date.");
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("hr_course_assign", { p_course: course.data, p_profiles: people, p_due: due || undefined });
  if (error) return err(error);
  revalidatePath(`/hr/courses/${course.data}`);
  return ok(`Assigned to ${data ?? 0} ${data === 1 ? "person" : "people"}.`);
}

export async function unassignCourse(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("hr.manage");
  const id = guid.safeParse(fd.get("id"));
  if (!id.success) return fail("Invalid request.");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("hr_course_unassign", { p_assignment: id.data });
  if (error) return err(error);
  revalidatePath("/hr/courses", "layout");
  return ok("Removed.");
}
