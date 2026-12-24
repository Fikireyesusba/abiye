"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { dbError, fail, ok, type ActionResult } from "@/lib/admin/result";
import { requireEdit } from "@/lib/auth/guards";
import { rateLimitAll } from "@/lib/security/rate-limit";
import { scanCustomerUpload } from "@/lib/security/upload-scan";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { detectFileType } from "@/lib/validation/upload";
import { EMPLOYMENT_TYPES, HR_TEMPLATE_KEYS, LEAVE_KINDS, LEVELS, TERMINATION_KINDS } from "./hr";

const day = z.union([z.literal(""), z.iso.date("Use a valid date.")]).default("");
const text = (max: number) => z.string().trim().max(max).default("");
const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === "string")) as Record<string, string>;

/** Clear messages for what the database refused (details of invalid_request). */
const DETAIL: Record<string, string> = {
  name: "Write the full name.", "job title": "Write the job title.", "start date": "Choose the start date.",
  "end date": "Temporary and contract employment need an end date after the start date.", department: "Choose a department from the list.",
  manager: "Choose another manager (not the employee, and not someone who left).", "account already linked": "That sign-in account is already linked to another employee.",
  status: "This change is not possible in the current status.", leave: "Choose the type of leave and its first day.", termination: "Choose the reason and the last day.",
  photo: "Invalid photo.", "emergency contact": "Emergency contact: a name up to 120 characters and a phone like +251911234567.",
};
function hrError(error: { code?: string; message?: string; details?: string | null }): ActionResult {
  if (error.message === "invalid_request" && error.details && DETAIL[error.details]) return fail(DETAIL[error.details]);
  if (error.message === "user_not_found") return fail("No staff account with that User ID (couriers and shop users cannot be linked).");
  return dbError(error);
}

const employeeSchema = z.object({
  id: z.union([z.literal(""), z.guid()]).default(""),
  existing: z.string().optional(),
  full_name: z.string().trim().min(2, "Write the full name.").max(120),
  job_title: z.string().trim().min(2, "Write the job title.").max(120),
  level: z.union([z.literal(""), z.enum(LEVELS)]).default(""),
  team_id: z.union([z.literal(""), z.string().regex(/^\d{1,9}$/)]).default(""),
  manager_id: z.union([z.literal(""), z.guid()]).default(""),
  employment_type: z.enum(EMPLOYMENT_TYPES, { message: "Choose the type of employment." }),
  start_date: z.iso.date("Choose the start date."),
  end_date: day,
  work_email: z.union([z.literal(""), z.email("Check the work email.").max(200)]).default(""),
  personal_email: z.union([z.literal(""), z.email("Check the personal email.").max(200)]).default(""),
  phone: z.union([z.literal(""), z.string().trim().regex(/^\+[0-9]{8,15}$/, "Phone in international form, e.g. +251911234567.")]).default(""),
  work_schedule: text(120),
  weekly_hours: z.union([z.literal(""), z.coerce.number().min(0).max(80)]).default(""),
  location: text(120),
  linkedin_url: z.union([z.literal(""), z.string().trim().max(300).regex(/^https:\/\/([a-z]{2,3}\.)?linkedin\.com\/[A-Za-z0-9/_%.-]+$/, "Paste the full LinkedIn link (https://www.linkedin.com/in/…).")]).default(""),
  about: text(2000),
  emergency_name: text(120),
  emergency_phone: z.union([z.literal(""), z.string().trim().regex(/^\+[0-9]{8,15}$/, "Emergency contact phone in international form, e.g. +251911234567.")]).default(""),
  member_id: z.union([z.literal(""), z.string().trim().regex(/^\d{6}$/, "A User ID has 6 digits.")]).default(""),
});

/** The profile behind a 6-digit User ID (staff accounts only; checked again in the database). */
async function profileOf(memberId: string): Promise<string | null | false> {
  if (!memberId) return null;
  const { data } = await getSupabaseAdmin().from("customer_accounts").select("id").eq("member_id", memberId).maybeSingle();
  return data?.id ?? false;
}

/** Onboard a new employee (or add someone already working here), or save changes. */
export async function saveEmployee(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requireEdit("hr.manage");
  const v = employeeSchema.safeParse(form(fd));
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Check the details.");
  const d = v.data;
  if (!(await rateLimitAll([[`hr-save:${ctx.userId}`, 120, 3600]]))) return fail("Too many changes. Please wait a while.");
  const profile = d.id ? null : await profileOf(d.member_id);
  if (profile === false) return fail("No account with that User ID.");
  const supabase = await createSupabaseServerClient();
  const { data: id, error } = await supabase.rpc("hr_save_employee", {
    p: { ...d, existing: d.existing === "on", profile_id: profile, weekly_hours: d.weekly_hours === "" ? "" : String(d.weekly_hours) },
  });
  if (error) return hrError(error);
  const { error: eError } = await supabase.rpc("hr_set_emergency", { p_employee: id as string, p_name: d.emergency_name, p_phone: d.emergency_phone });
  if (eError) return hrError(eError);
  revalidatePath("/hr", "layout");
  if (!d.id) redirect(`/hr/employees/${id}?added=1`);
  return ok("Saved.");
}

/** Link (or unlink) the sign-in account by its 6-digit User ID. */
export async function linkAccount(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requireEdit("hr.manage");
  const v = z.object({ id: z.guid(), member_id: z.union([z.literal(""), z.string().trim().regex(/^\d{6}$/, "A User ID has 6 digits.")]) }).safeParse(form(fd));
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Check the User ID.");
  if (!(await rateLimitAll([[`hr-save:${ctx.userId}`, 120, 3600]]))) return fail("Too many changes. Please wait a while.");
  const profile = await profileOf(v.data.member_id);
  if (profile === false) return fail("No account with that User ID.");
  const { error } = await (await createSupabaseServerClient()).rpc("hr_link_account", { p_employee: v.data.id, p_profile: profile as string });
  if (error) return hrError(error);
  revalidatePath("/hr", "layout");
  return ok(profile ? "Sign-in account linked." : "Sign-in account unlinked.");
}

/** Leave / return / termination / cancel a termination. Each creates the Engineering ticket from the Super Admin's template. */
export async function changeStatus(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requireEdit("hr.manage");
  const v = z.object({
    id: z.guid(),
    action: z.enum(["leave", "return", "terminate", "cancel_termination"]),
    kind: z.union([z.literal(""), z.enum(LEAVE_KINDS), z.enum(TERMINATION_KINDS)]).default(""),
    from: day, until: day,
    note: text(1000),
  }).safeParse(form(fd));
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Check the details.");
  const d = v.data;
  if (d.action === "leave" && (!(LEAVE_KINDS as readonly string[]).includes(d.kind) || !d.from)) return fail("Choose the type of leave and its first day.");
  if (d.action === "terminate" && (!(TERMINATION_KINDS as readonly string[]).includes(d.kind) || !d.from)) return fail("Choose the reason and the last day.");
  if (!(await rateLimitAll([[`hr-save:${ctx.userId}`, 120, 3600]]))) return fail("Too many changes. Please wait a while.");
  const { data: ticket, error } = await (await createSupabaseServerClient()).rpc("hr_change_status", {
    p_employee: d.id, p: { action: d.action, kind: d.kind, from: d.from, until: d.until, note: d.note },
  });
  if (error) return hrError(error);
  revalidatePath("/hr", "layout");
  const msg = { leave: "Leave saved.", return: "Welcome back saved.", terminate: "Termination saved.", cancel_termination: "Termination cancelled." }[d.action];
  return ok(ticket ? `${msg} An Engineering ticket was created.` : msg);
}

const PHOTO_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

/** Profile picture: checked (type, size, virus scan), stored privately, shown through short signed links. */
export async function setEmployeePhoto(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requireEdit("hr.manage");
  const id = z.guid().safeParse(fd.get("id"));
  if (!id.success) return fail("Invalid request.");
  const supabase = await createSupabaseServerClient();
  const { data: emp } = await supabase.from("employees").select("photo_path").eq("id", id.data).maybeSingle();
  if (!emp) return fail("Employee not found.");
  const store = () => getSupabaseAdmin().storage.from("employee-photos");
  if (fd.get("intent") === "remove") {
    const { error } = await supabase.rpc("hr_set_photo", { p_employee: id.data, p_path: null as unknown as string });
    if (error) return hrError(error);
    if (emp.photo_path) await store().remove([emp.photo_path]);
    revalidatePath("/hr", "layout");
    return ok("Photo removed.");
  }
  if (!(await rateLimitAll([[`hr-photo:${ctx.userId}`, 60, 3600]]))) return fail("Too many uploads. Please wait a while.");
  const file = fd.get("photo");
  if (!(file instanceof File) || file.size === 0) return fail("Choose a photo.");
  if (file.size > 5 * 1024 * 1024) return fail("The photo is too large (maximum 5 MB).");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = detectFileType(bytes);
  if (!type || !(type in PHOTO_TYPES)) return fail("Only JPG, PNG or WEBP photos.");
  const scan = await scanCustomerUpload(bytes, { where: "employee_photo", userId: ctx.userId, mime: type, ref: id.data });
  if (scan === "upload_rejected") return fail("This file was blocked by the virus scan and was not stored.");
  if (scan === "scan_too_large") return fail("The file is too large for the virus scan. Please upload a smaller file.");
  if (scan === "scan_unavailable") return fail("The virus scan is not available right now. Please try again later.");
  const path = `employees/${id.data}/${crypto.randomUUID()}.${PHOTO_TYPES[type]}`;
  // Stored with the secret key only after the permission, rate-limit, content and virus checks above.
  const { error: upErr } = await store().upload(path, new Blob([bytes], { type }), { contentType: type });
  if (upErr) return fail("Could not store the photo. Please try again.");
  const { error } = await supabase.rpc("hr_set_photo", { p_employee: id.data, p_path: path });
  if (error) {
    await store().remove([path]);
    return hrError(error);
  }
  if (emp.photo_path) await store().remove([emp.photo_path]);
  revalidatePath("/hr", "layout");
  return ok("Photo saved.");
}

/** Super Admin (admin portal): the onboarding / offboarding / leave / return ticket templates. */
export async function saveHrTemplate(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requireEdit("settings.manage");
  if (ctx.role !== "super_admin") return fail("Only the Super Admin edits the HR ticket templates.");
  const v = z.object({
    key: z.enum(HR_TEMPLATE_KEYS),
    title: z.string().trim().min(3, "Write a title.").max(120),
    body: z.string().trim().min(3, "Write the ticket text.").max(3500),
    priority: z.enum(["low", "normal", "high", "urgent"]),
    is_active: z.string().optional(),
  }).safeParse(form(fd));
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Check the template.");
  const d = v.data;
  const { error } = await (await createSupabaseServerClient()).rpc("admin_save_hr_ticket_template", {
    p_key: d.key, p_title: d.title, p_body: d.body, p_priority: d.priority, p_active: d.is_active === "on",
  });
  if (error) return dbError(error);
  revalidatePath("/admin/hr-portal");
  return ok("Template saved.");
}

/** Date of birth and sex of a linked employee (moved here from the admin Staff page). */
export async function setPersonalDetails(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requireEdit("hr.manage");
  const v = z.object({
    id: z.guid(),
    date_of_birth: z.union([z.literal(""), z.iso.date()]).default(""),
    sex: z.enum(["", "female", "male"]).default(""),
  }).safeParse(form(fd));
  if (!v.success) return fail("Check the date of birth.");
  if (!(await rateLimitAll([[`hr-save:${ctx.userId}`, 120, 3600]]))) return fail("Too many changes. Please wait a while.");
  const { error } = await (await createSupabaseServerClient()).rpc("hr_set_personal", {
    p_employee: v.data.id, p_date_of_birth: (v.data.date_of_birth || null) as unknown as string, p_sex: (v.data.sex || null) as unknown as string,
  });
  if (error) return error.details === "date of birth" ? fail("Enter a real date of birth (14+ years).") : hrError(error);
  revalidatePath("/hr", "layout");
  return ok("Personal details saved.");
}

/** Departments (staff teams): add, rename, remove — moved here from the admin Staff page. */
export async function saveDepartment(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requireEdit("hr.manage");
  const v = z.object({
    id: z.union([z.literal(""), z.coerce.number().int().positive()]).default(""),
    name: z.string().trim().min(2, "Department name: 2–60 characters.").max(60, "Department name: 2–60 characters."),
    description: z.string().trim().max(300).default(""),
  }).safeParse(form(fd));
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Check the form.");
  if (!(await rateLimitAll([[`hr-save:${ctx.userId}`, 120, 3600]]))) return fail("Too many changes. Please wait a while.");
  const { error } = await (await createSupabaseServerClient()).rpc("admin_save_team", {
    p_id: v.data.id === "" ? null : v.data.id, p_name: v.data.name, p_description: v.data.description || null,
  } as never);
  if (error) return /name taken/.test(error.details ?? "") ? fail("Another department already has that name.") : dbError(error);
  revalidatePath("/hr", "layout");
  return ok(v.data.id === "" ? "Department added." : "Department saved.");
}

export async function deleteDepartment(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("hr.manage");
  const id = z.coerce.number().int().positive().safeParse(fd.get("id"));
  if (!id.success) return fail("Invalid request.");
  const { error } = await (await createSupabaseServerClient()).rpc("admin_delete_team", { p_id: id.data });
  if (error) return /built-in/.test(error.details ?? "") ? fail("Built-in departments can be renamed but not removed.") : dbError(error);
  revalidatePath("/hr", "layout");
  return ok("Department removed.");
}
