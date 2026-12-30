"use server";
import { createWithActivation, resendActivation } from "@/lib/account/activation";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireEdit } from "@/lib/auth/guards";
import { rateLimit } from "@/lib/security/rate-limit";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ethiopianPhoneSchema } from "@/lib/validation/checkout";
import { dbError, fail, formObject, ok, type ActionResult } from "./result";
import { maxBirthDate } from "@/lib/age";

/** Effectively permanent; reactivation lifts it. */
const BAN_DURATION = "876000h";

/**
 * Every action here: (1) requires customers.manage, (2) is rate limited per
 * admin, (3) validates the target through permission-checked SQL (refuses
 * staff accounts) BEFORE the secret-key client touches Supabase Auth, and
 * (4) is recorded in the audit log.
 */
async function guard(kind: string) {
  // App users → Customers (the database limits app_users.manage to customer accounts).
  const ctx = await requireEdit("customers.manage", "app_users.manage");
  if (!(await rateLimit(`admin:customers:${kind}:${ctx.userId}`, 30, 3600))) return { ctx, limited: true as const };
  return { ctx, limited: false as const };
}

async function loadAccount(userId: string) {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_customer_accounts", { p_user_id: userId, p_limit: 1 });
  return { supabase, account: data?.[0] ?? null, error };
}

const userIdSchema = z.object({ userId: z.guid() });

/** New accounts: Gmail addresses only (the database refuses others as well). */
async function emailDomainAllowed(email: string): Promise<boolean> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.rpc("signup_email_allowed", { p_email: email });
  return data !== false;
}

export async function sendCustomerPasswordReset(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const { limited } = await guard("reset");
  if (limited) return fail("Too many requests. Try again later.");
  const parsed = userIdSchema.safeParse(formObject(fd));
  if (!parsed.success) return fail("Invalid request.");
  const { supabase, account } = await loadAccount(parsed.data.userId);
  if (!account) return fail("Customer not found.");
  if (account.is_staff) return fail("Staff accounts are managed under Staff.");
  if (account.deactivated_at) return fail("Reactivate the account first.");
  if (!account.email_confirmed_at) return fail("This account is not confirmed yet — resend the invitation instead.");

  const { error } = await getSupabaseAdmin().auth.resetPasswordForEmail(account.email);
  if (error) {
    console.warn(`[admin-customers] reset email failed: ${error.code ?? error.status ?? "unknown"}`);
    return fail(error.status === 429 ? "Email limit reached. Try again in a few minutes." : "Could not send the email.");
  }
  await supabase.rpc("admin_log_customer_action", { p_user_id: account.id, p_action: "password_reset_sent", p_metadata: {} });
  revalidatePath(`/admin/customers/${account.id}`);
  revalidatePath("/admin/app-users", "layout");
  return ok(`Password reset email sent to ${account.email}.`);
}

/**
 * Temporary password (mainly for phone accounts, which have no email): shown once to the staff member, who tells the
 * customer by phone; the customer must choose a new one at the next sign-in. Checked and recorded by the database first.
 */
export async function setTemporaryPassword(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const { limited } = await guard("temp-password");
  if (limited) return fail("Too many requests. Try again later.");
  const parsed = userIdSchema.safeParse(formObject(fd));
  if (!parsed.success) return fail("Invalid request.");
  const { supabase, account } = await loadAccount(parsed.data.userId);
  if (!account) return fail("Customer not found.");
  if (account.is_staff) return fail("Staff accounts are managed under Staff.");
  if (account.deactivated_at) return fail("Reactivate the account first.");
  const { error: logError } = await supabase.rpc("admin_temporary_password", { p_user_id: account.id });
  if (logError) return dbError(logError);
  // Easy to read out by phone: 3 groups of letters / digits, e.g. "kq7m-4tzp-9rd2" (letters and digits, 12 characters).
  const abc = "abcdefghjkmnpqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  const raw = Array.from(bytes, (b) => abc[b % abc.length]).join("");
  const temp = `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`.replace(/^([a-z]{4})/, (m) => m.slice(0, 3) + "7");
  const { error } = await getSupabaseAdmin().auth.admin.updateUserById(account.id, { password: temp, user_metadata: { must_change_password: true } });
  if (error) {
    console.warn(`[admin-customers] temporary password failed: ${error.code ?? error.status ?? "unknown"}`);
    return fail("Could not set the password. Try again.");
  }
  revalidatePath(`/admin/customers/${account.id}`);
  revalidatePath("/admin/app-users", "layout");
  return ok(`Temporary password (tell the customer by phone — shown only now):\n${temp}\n\nThey sign in with their phone number and this password, then choose their own.`);
}

const inviteSchema = z.object({
  email: z.email().max(254),
  fullName: z.string().trim().max(120).optional().transform((v) => v || undefined),
});

export async function inviteCustomer(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const { limited } = await guard("invite");
  if (limited) return fail("Too many invitations. Try again later.");
  const parsed = inviteSchema.safeParse({ ...formObject(fd), email: String(fd.get("email") ?? "").trim().toLowerCase() });
  if (!parsed.success) return fail("Enter a valid email address.");
  const { email, fullName } = parsed.data;
  if (!(await emailDomainAllowed(email))) return fail("Only Gmail addresses (@gmail.com) can be used for new accounts.");
  return sendInvite(email, fullName);
}

/** Resend the invitation to an account that has not been confirmed yet. */
export async function resendCustomerInvite(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const { limited } = await guard("invite");
  if (limited) return fail("Too many invitations. Try again later.");
  const parsed = userIdSchema.safeParse(formObject(fd));
  if (!parsed.success) return fail("Invalid request.");
  const { account } = await loadAccount(parsed.data.userId);
  if (!account) return fail("Customer not found.");
  if (account.is_staff) return fail("Staff accounts are managed under Staff.");
  if (account.email_confirmed_at) return fail("This account is already confirmed — send a password reset instead.");
  if (account.deactivated_at) return fail("Reactivate the account first.");
  return sendInvite(account.email, account.full_name ?? undefined, parsed.data.userId);
}

async function sendInvite(email: string, fullName: string | undefined, existingId?: string): Promise<ActionResult> {
  // 0192: our own activation email (confirm the address + choose a password); a resend gets a fresh one-time link.
  let userId = existingId;
  if (existingId) {
    if (!(await resendActivation("customer", email, fullName ?? null))) return fail("Could not send the invitation.");
  } else {
    const created = await createWithActivation("customer", email, fullName ?? null);
    if (!created.ok) {
      if (created.error === "exists") return fail("An account with that email already exists and is confirmed. Send a password reset instead.");
      return fail(created.error === "limit" ? "Email limit reached. Try again in a few minutes." : "Could not send the invitation.");
    }
    if (!created.sent) console.warn("[admin-customers] activation email not sent");
    userId = created.userId;
  }
  const data = { user: { id: userId! } };
  // Invited by the shop: approved straight away (no "Under verification").
  await getSupabaseAdmin().rpc("approve_invited_customer", { p_user_id: data.user.id });
  const supabase = await createSupabaseServerClient();
  const { error: logError } = await supabase.rpc("admin_log_customer_action", { p_user_id: data.user.id, p_action: "invite_sent", p_metadata: { email } });
  if (logError?.message === "cannot_manage_staff") return fail("That email belongs to a staff account.");
  revalidatePath("/admin/customers");
  revalidatePath(`/admin/customers/${data.user.id}`);
  revalidatePath("/admin/app-users", "layout");
  return ok(`Invitation sent to ${email}. They set their password from the email link.`);
}

const activeSchema = z.object({
  userId: z.guid(),
  active: z.enum(["true", "false"]),
  reason: z.string().trim().max(500).optional(),
});

export async function setCustomerActive(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const { limited } = await guard("active");
  if (limited) return fail("Too many requests. Try again later.");
  const parsed = activeSchema.safeParse(formObject(fd));
  if (!parsed.success) return fail("Invalid request.");
  const active = parsed.data.active === "true";
  if (!active && !parsed.data.reason) return fail("Please enter a reason.");

  // Database first: it checks permission, refuses staff and records who/why.
  // From this moment ordering and access to the account's data are blocked.
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("admin_set_customer_active", {
    p_user_id: parsed.data.userId,
    p_active: active,
    p_reason: parsed.data.reason ?? undefined,
  });
  if (error) return dbError(error);

  // Then Supabase Auth: block (or allow again) signing in.
  const { error: banError } = await getSupabaseAdmin().auth.admin.updateUserById(parsed.data.userId, {
    ban_duration: active ? "none" : BAN_DURATION,
  });
  revalidatePath(`/admin/customers/${parsed.data.userId}`);
  revalidatePath("/admin/app-users", "layout");
  revalidatePath("/admin/customers");
  if (banError) {
    console.error(`[admin-customers] ban update failed: ${banError.code ?? banError.status ?? "unknown"}`);
    return fail(active
      ? "Reactivated in the shop, but Supabase still blocks sign-in. Click Reactivate again."
      : "Deactivated (ordering is blocked), but the sign-in block failed. Click Deactivate again.");
  }
  return ok(active ? "Account reactivated." : "Account deactivated. The customer can no longer sign in or order.");
}

export async function deleteCustomer(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const { limited } = await guard("delete");
  if (limited) return fail("Too many requests. Try again later.");
  const parsed = userIdSchema.safeParse(formObject(fd));
  if (!parsed.success) return fail("Invalid request.");
  const supabase = await createSupabaseServerClient();
  // Refuses staff and accounts with orders; returns what to keep in the log.
  const { data: snapshot, error } = await supabase.rpc("admin_prepare_customer_delete", { p_user_id: parsed.data.userId });
  if (error) return dbError(error);

  const { error: deleteError } = await getSupabaseAdmin().auth.admin.deleteUser(parsed.data.userId);
  if (deleteError) {
    console.error(`[admin-customers] delete failed: ${deleteError.code ?? deleteError.status ?? "unknown"}`);
    return fail("Could not delete the account.");
  }
  const meta = snapshot && typeof snapshot === "object" && !Array.isArray(snapshot) ? snapshot : {};
  await supabase.rpc("admin_log_customer_action", { p_user_id: parsed.data.userId, p_action: "customer_deleted", p_metadata: meta });
  revalidatePath("/admin/customers");
  revalidatePath("/admin/app-users", "layout");
  redirect("/admin/app-users/customers?deleted=1");
}

/**
 * Staff change a customer's name, phone and sign-in email (customers cannot after they are set).
 * Permission + target checked first (staff accounts refused); the email is changed with the
 * secret-key Auth admin API only after that, then everything is recorded in the activity log.
 */
export async function updateCustomerDetails(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const { limited } = await guard("details");
  if (limited) return fail("Too many changes. Please wait and try again.");
  const parsed = z.object({
    userId: z.guid(),
    fullName: z.string().trim().min(2).max(120),
    phone: z.string().trim().max(20),
    email: z.email().max(254),
    dateOfBirth: z.union([z.literal(""), z.iso.date().refine((d) => d >= "1900-01-01" && d <= maxBirthDate(10), "date of birth")]).optional(),
    sex: z.enum(["", "female", "male"]).optional(),
  }).safeParse({ ...formObject(fd), email: String(fd.get("email") ?? "").trim().toLowerCase() });
  if (!parsed.success) return fail("Enter a name (2–120 characters), a valid email and a real date of birth (10+ years).");
  const phone = parsed.data.phone ? ethiopianPhoneSchema.safeParse(parsed.data.phone) : null;
  if (phone && !phone.success) return fail("Enter an Ethiopian mobile number, e.g. 0911 234 567.");
  const { supabase, account, error: loadError } = await loadAccount(parsed.data.userId);
  if (loadError) return dbError(loadError);
  if (!account || account.is_staff) return fail("Customer not found.");
  let oldEmail: string | undefined;
  if (parsed.data.email !== account.email.toLowerCase()) {
    const { error } = await getSupabaseAdmin().auth.admin.updateUserById(account.id, { email: parsed.data.email, email_confirm: true });
    if (error) return fail(/already|registered|exists/i.test(error.message) ? "Another account already uses that email." : "Could not change the email.");
    oldEmail = account.email;
  }
  const { error } = await supabase.rpc("admin_update_customer_details", {
    p_user_id: account.id, p_full_name: parsed.data.fullName, p_phone: phone?.success ? phone.data : (null as unknown as string), p_old_email: oldEmail,
    p_date_of_birth: parsed.data.dateOfBirth || undefined, p_sex: parsed.data.sex || undefined,
  });
  if (error) return dbError(error);
  revalidatePath(`/admin/customers/${account.id}`);
  revalidatePath(`/admin/app-users/${account.id}`);
  return ok(oldEmail ? "Details saved. The customer now signs in with the new email." : "Details saved.");
}
