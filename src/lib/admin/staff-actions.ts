"use server";
import { createWithActivation, resendActivation } from "@/lib/account/activation";
import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireEdit } from "@/lib/auth/guards";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { maxBirthDate } from "@/lib/age";
import { ethiopianPhoneSchema } from "@/lib/validation/checkout";
import { rateLimitAll } from "@/lib/security/rate-limit";
import { dbError, fail, formObject, ok, type ActionResult } from "./result";

/** Any permission set key (checked by the database). */
const role = z.string().regex(/^[a-z_]{2,40}$/);
const tempPassword = () => `${randomBytes(12).toString("base64url")}-Aa9`;

/**
 * Create a staff account. The auth user is created with the secret key ONLY
 * after the caller is verified to hold staff.manage; the admin profile itself
 * is granted through the caller's own session (permission-checked + audited).
 */
export async function inviteStaff(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("staff.manage");
  const parsed = z
    .object({ email: z.email().max(254), fullName: z.string().trim().min(1).max(120), role })
    .safeParse({ ...formObject(fd), email: String(fd.get("email") ?? "").trim().toLowerCase() });
  if (!parsed.success) return fail("Enter a valid work email, name and role.");
  const { email, fullName, role: roleKey } = parsed.data;
  // Staff sign in with their work email (any domain): a one-time pass from the database (staff.manage, email free).
  const { error: passError } = await (await createSupabaseServerClient()).rpc("admin_staff_email_pass", { p_email: email });
  if (passError) return dbError(passError);

  // 0192: no temporary password — an activation email: confirm the address and choose a password.
  const created = await createWithActivation("staff", email, fullName);
  if (!created.ok) return fail(created.error === "exists" ? "An account with that email already exists." : created.error === "limit" ? "Email limit reached. Try again in a few minutes." : "Could not create the account.");
  const admin = getSupabaseAdmin();
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("admin_create_staff_profile", { p_user_id: created.userId, p_full_name: fullName, p_role_key: roleKey });
  if (error) {
    await admin.auth.admin.deleteUser(created.userId);
    return dbError(error);
  }
  const managerId = String(fd.get("managerId") ?? "");
  if (/^[0-9a-f-]{36}$/i.test(managerId)) {
    const { error: mError } = await supabase.rpc("admin_set_staff_manager", { p_user_id: created.userId, p_manager_id: managerId });
    if (mError) console.warn("[staff] manager not set:", mError.message);
  }
  revalidatePath("/admin/staff");
  revalidatePath("/hr", "layout");
  return created.sent
    ? ok(`Account created for ${email} (their sign-in email). An activation email is on its way: they confirm the address and choose their own password.`)
    : fail(`Account created for ${email}, but the activation email could not be sent. Use “Send activation email” on their page.`);
}

export async function updateStaff(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("staff.manage");
  const parsed = z.object({ userId: z.guid(), role, active: z.enum(["true", "false"]) }).safeParse(formObject(fd));
  if (!parsed.success) return fail("Invalid request.");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("admin_set_staff_role", {
    p_user_id: parsed.data.userId,
    p_role_key: parsed.data.role,
    p_is_active: parsed.data.active === "true",
  });
  if (error) return dbError(error);
  // No session revocation needed: every page/action and every RLS policy checks
  // profiles.is_active on each request, so access ends immediately.
  revalidatePath("/admin/permissions");
  revalidatePath("/admin/staff");
  return ok(parsed.data.active === "true" ? "Staff member updated." : "Access removed.");
}

export async function resetStaffPassword(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requireEdit("staff.manage");
  const userId = z.guid().safeParse(fd.get("userId"));
  if (!userId.success) return fail("Invalid request.");
  if (userId.data === ctx.userId) return fail("Change your own password under “My account”.");
  const supabase = await createSupabaseServerClient();
  const { data: profile } = await supabase.from("profiles").select("id").eq("id", userId.data).maybeSingle();
  if (!profile) return fail("Staff member not found.");
  const password = tempPassword();
  const { error } = await getSupabaseAdmin().auth.admin.updateUserById(userId.data, { password });
  if (error) return fail("Could not reset the password.");
  return ok(`New temporary password (shown once): ${password}`);
}

/** 0192: a new activation email (not activated yet, or the link expired): confirm the email + choose a password. */
export async function sendStaffActivation(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requireEdit("staff.manage");
  const userId = z.guid().safeParse(fd.get("userId"));
  if (!userId.success) return fail("Invalid request.");
  if (userId.data === ctx.userId) return fail("This is your own account.");
  if (!(await rateLimitAll([[`staff-activation:${ctx.userId}`, 20, 3600], [`staff-activation:to:${userId.data}`, 3, 3600]]))) return fail("Too many emails. Try again later.");
  const supabase = await createSupabaseServerClient();
  const { data: profile } = await supabase.from("profiles").select("id, full_name").eq("id", userId.data).maybeSingle();
  if (!profile) return fail("Staff member not found.");
  const { data: u } = await getSupabaseAdmin().auth.admin.getUserById(userId.data);
  if (!u?.user?.email) return fail("This account has no sign-in email.");
  return (await resendActivation("staff", u.user.email, profile.full_name)) ? ok(`Activation email sent to ${u.user.email}.`) : fail("The email could not be sent. Try again.");
}

/** Lost phone: remove a staff member's authenticator; they set up a new one at the next sign-in. */
export async function resetStaffMfa(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requireEdit("staff.manage");
  const userId = z.guid().safeParse(fd.get("userId"));
  if (!userId.success) return fail("Invalid request.");
  if (userId.data === ctx.userId) return fail("You cannot reset your own two-step login.");
  const supabase = await createSupabaseServerClient();
  const { data: profile } = await supabase.from("profiles").select("id").eq("id", userId.data).maybeSingle();
  if (!profile) return fail("Staff member not found.");
  const admin = getSupabaseAdmin();
  const { data: factors, error } = await admin.auth.admin.mfa.listFactors({ userId: userId.data });
  if (error) return fail("Could not read their two-step login.");
  for (const f of factors?.factors ?? []) {
    const { error: delError } = await admin.auth.admin.mfa.deleteFactor({ id: f.id, userId: userId.data });
    if (delError) return fail("Could not reset their two-step login.");
  }
  const { error: logError } = await supabase.rpc("admin_log_mfa_reset", { p_user_id: userId.data });
  if (logError) console.error("[staff] mfa reset audit failed:", logError.message);
  revalidatePath("/admin/staff");
  return ok("Two-step login reset. They will set it up again at their next sign-in.");
}

/**
 * Delete a staff member for good (Super Admin). The database marks them removed
 * (no access, cannot be switched back on, open work unassigned) and keeps their
 * name for the history; then their sign-in is blocked with the secret key.
 */
export async function removeStaff(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requireEdit("staff.manage");
  const userId = z.guid().safeParse(fd.get("userId"));
  if (!userId.success) return fail("Invalid request.");
  if (userId.data === ctx.userId) return fail("You cannot delete your own account.");
  const supabase = await createSupabaseServerClient();
  const { data: name, error } = await supabase.rpc("admin_remove_staff", { p_user_id: userId.data });
  if (error) return dbError(error);
  // Only after the permission-checked database step above succeeded.
  const { error: banError } = await getSupabaseAdmin().auth.admin.updateUserById(userId.data, { ban_duration: "876000h" });
  revalidatePath("/admin/staff");
  if (banError) {
    console.error("[staff] sign-in block failed:", banError.message);
    return ok(`${name} was removed and has no dashboard access. (Their sign-in could not be blocked right now — they still cannot open the dashboard.)`);
  }
  return ok(`${name} was deleted. They can no longer sign in, and their open orders are unassigned.`);
}

/** Super Admin: a staff member's personal details (name, phone, date of birth, sex). */
export async function updateStaffDetails(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  // App users holders: couriers / shop users only (the database refuses internal staff).
  await requireEdit("staff.manage", "app_users.manage");
  const parsed = z.object({
    userId: z.guid(),
    fullName: z.string().trim().min(1).max(120),
    phone: z.string().trim().max(20),
    dateOfBirth: z.union([z.literal(""), z.iso.date().refine((d) => d >= "1900-01-01" && d <= maxBirthDate(14))]),
    sex: z.enum(["", "female", "male"]),
  }).safeParse(formObject(fd));
  if (!parsed.success) return fail("Enter a name and a real date of birth (14+ years).");
  const phone = parsed.data.phone ? ethiopianPhoneSchema.safeParse(parsed.data.phone) : null;
  if (phone && !phone.success) return fail("Enter an Ethiopian mobile number, e.g. 0911 234 567.");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("admin_update_staff_details", {
    p_user_id: parsed.data.userId, p_full_name: parsed.data.fullName,
    p_phone: phone?.success ? phone.data : (null as unknown as string),
    p_date_of_birth: (parsed.data.dateOfBirth || null) as unknown as string,
    p_sex: (parsed.data.sex || null) as unknown as string,
  });
  if (error) return dbError(error);
  revalidatePath("/admin/staff");
  revalidatePath("/admin/app-users", "layout");
  return ok("Personal details saved.");
}

const keyList = (fd: FormData, name: string) => fd.getAll(name).map(String).filter((p) => /^[a-z_]+\.[a-z_]+$/.test(p)).slice(0, 100);
/** "perm" boxes = Edit, "view" boxes = View only (Edit wins when both are ticked; 0142). */
const permList = (fd: FormData) => keyList(fd, "perm");
const viewList = (fd: FormData) => { const edit = new Set(permList(fd)); return keyList(fd, "view").filter((k) => !edit.has(k)); };

/** Super Admin: create or edit a permission set (role). Super Admin's own set always has everything. */
export async function saveRole(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("staff.manage");
  const parsed = z.object({ roleId: z.union([z.literal(""), z.coerce.number().int().min(1).max(32767)]), name: z.string().trim().min(2).max(60), description: z.string().trim().max(300) })
    .safeParse({ roleId: String(fd.get("roleId") ?? ""), name: fd.get("name"), description: String(fd.get("description") ?? "") });
  if (!parsed.success) return fail("Enter a name (2–60 characters).");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("admin_save_role", {
    p_role_id: (parsed.data.roleId === "" ? null : parsed.data.roleId) as unknown as number,
    p_name: parsed.data.name, p_description: parsed.data.description, p_permissions: permList(fd), p_view: viewList(fd),
  });
  if (error) return dbError(error);
  revalidatePath("/admin", "layout");
  return ok(parsed.data.roleId === "" ? `Permission set “${parsed.data.name}” created. Assign it under Team.` : "Permission set saved — applies to its members immediately.");
}

export async function deleteRole(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("staff.manage");
  const id = z.coerce.number().int().min(1).safeParse(fd.get("roleId"));
  if (!id.success) return fail("Invalid request.");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("admin_delete_role", { p_role_id: id.data });
  if (error) return error.message === "invalid_request" ? fail("Only an unused, custom permission set can be deleted (move its members to another set first).") : dbError(error);
  revalidatePath("/admin/permissions");
  revalidatePath("/admin/permissions");
  revalidatePath("/admin/staff");
  return ok("Permission set deleted.");
}

/** Super Admin: extra permissions for one staff member / manager, on top of their set. */
export async function setMemberPermissions(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("staff.manage");
  const userId = z.guid().safeParse(fd.get("userId"));
  if (!userId.success) return fail("Invalid request.");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("admin_set_member_permissions", { p_user_id: userId.data, p_permissions: permList(fd), p_view: viewList(fd) });
  if (error) return dbError(error);
  revalidatePath("/admin/permissions");
  revalidatePath("/admin/staff");
  return ok("Personal permissions saved — they apply on the person's next page.");
}

/** Teams (departments): add or rename. */
export async function saveTeam(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("staff.manage");
  const parsed = z.object({
    id: z.union([z.literal(""), z.coerce.number().int().positive()]),
    name: z.string().trim().min(2, "Team name: 2–60 characters.").max(60),
    description: z.string().trim().max(300),
  }).safeParse({ id: fd.get("id") ?? "", name: fd.get("name") ?? "", description: fd.get("description") ?? "" });
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the form.");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("admin_save_team", {
    p_id: parsed.data.id === "" ? null : parsed.data.id, p_name: parsed.data.name, p_description: parsed.data.description || null,
  } as never);
  if (error) return /name taken/.test(error.details ?? error.message) ? fail("Another team already has that name.") : dbError(error);
  revalidatePath("/admin/staff");
  return ok(parsed.data.id === "" ? "Team added." : "Team saved.");
}

/** Remove a team you added (its people keep their access, without a team). */
export async function deleteTeam(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("staff.manage");
  const id = z.coerce.number().int().positive().safeParse(fd.get("id"));
  if (!id.success) return fail("Invalid request.");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("admin_delete_team", { p_id: id.data });
  if (error) return /built-in/.test(error.details ?? error.message) ? fail("Built-in teams can be renamed but not removed.") : dbError(error);
  revalidatePath("/admin/staff");
  return ok("Team removed.");
}

/** Move a staff member to another team. */
export async function setStaffTeam(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("staff.manage");
  const parsed = z.object({ userId: z.guid(), teamId: z.union([z.literal(""), z.coerce.number().int().positive()]) })
    .safeParse({ userId: fd.get("userId"), teamId: fd.get("teamId") ?? "" });
  if (!parsed.success) return fail("Invalid request.");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("admin_set_staff_team", { p_user_id: parsed.data.userId, p_team_id: parsed.data.teamId === "" ? null : parsed.data.teamId } as never);
  if (error) return dbError(error);
  revalidatePath("/admin/staff");
  return ok("Team updated.");
}

/** Set (or clear) a staff member's manager — someone with the Manager or Super Admin permission set. */
export async function setStaffManager(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("staff.manage");
  const parsed = z.object({ userId: z.guid(), managerId: z.union([z.literal(""), z.guid()]) })
    .safeParse({ userId: fd.get("userId"), managerId: fd.get("managerId") ?? "" });
  if (!parsed.success) return fail("Invalid request.");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("admin_set_staff_manager", { p_user_id: parsed.data.userId, p_manager_id: parsed.data.managerId || null } as never);
  if (error) return dbError(error);
  revalidatePath("/admin/staff");
  return ok("Manager saved.");
}

/**
 * Super Admin: change the sign-in (work) email of an employee. The database checks who may, which account
 * and that the email is free BEFORE the secret-key client changes it; the HR work email follows by itself.
 */
export async function changeStaffEmail(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requireEdit("staff.manage");
  if (ctx.role !== "super_admin") return fail("Only a Super Admin can change sign-in emails.");
  const parsed = z.object({ userId: z.guid(), email: z.email().max(200) })
    .safeParse({ userId: fd.get("userId"), email: String(fd.get("email") ?? "").trim().toLowerCase() });
  if (!parsed.success) return fail("Enter a valid work email.");
  if (!(await rateLimitAll([[`staff-email:${ctx.userId}`, 30, 3600]]))) return fail("Too many changes. Please wait a while.");
  const supabase = await createSupabaseServerClient();
  const { data: old, error } = await supabase.rpc("admin_staff_email_check", { p_user: parsed.data.userId, p_email: parsed.data.email });
  if (error) return dbError(error);
  const { error: authError } = await getSupabaseAdmin().auth.admin.updateUserById(parsed.data.userId, { email: parsed.data.email, email_confirm: true });
  if (authError) {
    console.error("[staff] email change failed:", authError.message);
    return fail(/already|registered|exists/i.test(authError.message) ? "Another account already uses this email." : "Could not change the email. Try again.");
  }
  const { error: logError } = await supabase.rpc("admin_staff_email_changed", { p_user: parsed.data.userId, p_old: old as string });
  if (logError) console.error("[staff] email change not recorded:", logError.message);
  revalidatePath("/admin/staff", "layout");
  revalidatePath("/hr", "layout");
  return ok(`Sign-in email changed to ${parsed.data.email}. They sign in with it from now on (password unchanged).`);
}

/** Lock (signed out everywhere, cannot sign in) or unlock an employee's sign-in. */
export async function lockStaff(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("staff.manage");
  const parsed = z.object({ userId: z.guid(), lock: z.enum(["true", "false"]) }).safeParse(formObject(fd));
  if (!parsed.success) return fail("Invalid request.");
  const { error } = await (await createSupabaseServerClient()).rpc("admin_lock_staff", { p_user: parsed.data.userId, p_lock: parsed.data.lock === "true" });
  if (error) return dbError(error);
  revalidatePath("/admin/staff", "layout");
  return ok(parsed.data.lock === "true" ? "Sign-in locked. They were signed out everywhere." : "Unlocked. They can sign in again.");
}
