"use server";
import { createWithActivation, resendActivation } from "@/lib/account/activation";
import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireEdit } from "@/lib/auth/guards";
import { rateLimit } from "@/lib/security/rate-limit";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { dbError, fail, formObject, ok, type ActionResult } from "./result";

/**
 * App users (permission app_users.manage): customers, couriers and shop users.
 * Every action: (1) requires app_users.manage, (2) is rate limited per staff member,
 * (3) goes through permission-checked SQL that refuses internal staff and records it in the
 * activity log as the staff member, and only THEN (4) touches Supabase Auth with the secret key.
 */
const BAN_DURATION = "876000h";
const tempPassword = () => `${randomBytes(12).toString("base64url")}-Aa9`;
const userId = z.object({ userId: z.guid() });

async function guard(kind: string, max = 60) {
  const ctx = await requireEdit("app_users.manage");
  const allowed = await rateLimit(`admin:app-users:${kind}:${ctx.userId}`, max, 3600);
  return { ctx, allowed };
}

function done(id: string) {
  revalidatePath(`/admin/app-users/${id}`);
  revalidatePath("/admin/app-users");
}

/** Courier / shop user: a new temporary password (shown once; tell it to them by phone). */
export async function appUserTempPassword(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const { allowed } = await guard("password", 30);
  if (!allowed) return fail("Too many requests. Try again later.");
  const parsed = userId.safeParse(formObject(fd));
  if (!parsed.success) return fail("Invalid request.");
  const supabase = await createSupabaseServerClient();
  const { data: kind, error } = await supabase.rpc("admin_app_user_guard", { p_user_id: parsed.data.userId, p_action: "app_user_password_reset" });
  if (error) return dbError(error);
  if (kind === "customer") return fail("For customers use “Give a temporary password” under Customer account.");
  const password = tempPassword();
  const { error: authError } = await getSupabaseAdmin().auth.admin.updateUserById(parsed.data.userId, { password });
  if (authError) return fail("Could not reset the password.");
  done(parsed.data.userId);
  return ok(`New temporary password (shown once): ${password}`);
}

/** 0192: courier / shop user — a new activation email (confirm the email, choose a password; old link expired or never used). */
export async function appUserSendActivation(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const { allowed } = await guard("activation", 20);
  if (!allowed) return fail("Too many requests. Try again later.");
  const parsed = userId.safeParse(formObject(fd));
  if (!parsed.success) return fail("Invalid request.");
  const supabase = await createSupabaseServerClient();
  const { data: kind, error } = await supabase.rpc("admin_app_user_guard", { p_user_id: parsed.data.userId, p_action: "app_user_password_email" });
  if (error) return dbError(error);
  if (kind === "customer") return fail("For customers use “Send invitation again” or a password reset.");
  const { data: u } = await getSupabaseAdmin().auth.admin.getUserById(parsed.data.userId);
  const email = u?.user?.email;
  if (!email || email.endsWith("@phone.abiye.invalid")) return fail("This account has no email address.");
  const sent = await resendActivation(kind === "courier" ? "courier" : "business", email, (u?.user?.user_metadata?.full_name as string | undefined) ?? null);
  return sent ? ok(`Activation email sent to ${email}.`) : fail("The email could not be sent. Try again.");
}

/**
 * Courier / shop user lost their phone: forget their phones and fingerprint keys — they sign in with their password.
 */
export async function appUserResetTwoStep(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const { allowed } = await guard("two-step", 30);
  if (!allowed) return fail("Too many requests. Try again later.");
  const parsed = userId.safeParse(formObject(fd));
  if (!parsed.success) return fail("Invalid request.");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("admin_app_user_guard", { p_user_id: parsed.data.userId, p_action: "app_user_two_step_reset" });
  if (error) return dbError(error);
  const admin = getSupabaseAdmin();
  const { data: factors, error: listError } = await admin.auth.admin.mfa.listFactors({ userId: parsed.data.userId });
  if (listError) return fail("Could not read their two-step login.");
  for (const f of factors?.factors ?? []) {
    const { error: delError } = await admin.auth.admin.mfa.deleteFactor({ id: f.id, userId: parsed.data.userId });
    if (delError) return fail("Could not reset their two-step login.");
  }
  const { error: devError } = await admin.from("customer_trusted_devices").delete().eq("user_id", parsed.data.userId);
  if (devError) return fail("Could not forget their phones.");
  done(parsed.data.userId);
  return ok("Their phones are forgotten. They sign in with their password.");
}

/** Courier / shop user: switch access off (with a reason) or on again. Off also blocks their sign-in. */
export async function appUserSetActive(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const { allowed } = await guard("active", 30);
  if (!allowed) return fail("Too many requests. Try again later.");
  const parsed = z.object({ userId: z.guid(), active: z.enum(["true", "false"]), reason: z.string().trim().max(500).optional() }).safeParse(formObject(fd));
  if (!parsed.success) return fail("Invalid request.");
  const active = parsed.data.active === "true";
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("admin_app_user_set_active", { p_user_id: parsed.data.userId, p_active: active, p_reason: parsed.data.reason ?? "" });
  if (error) return dbError(error);
  const { error: banError } = await getSupabaseAdmin().auth.admin.updateUserById(parsed.data.userId, { ban_duration: active ? "none" : BAN_DURATION });
  if (banError) console.error("[app-users] sign-in block change failed:", banError.message);
  if (!active) await supabase.rpc("admin_sign_out_user", { p_user_id: parsed.data.userId });
  done(parsed.data.userId);
  return ok(active ? "Reactivated: they can sign in to their app again." : "Deactivated and signed out: they cannot use their app.");
}

/** Courier: the cities they deliver to. */
export async function appUserSetCities(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const { allowed } = await guard("cities");
  if (!allowed) return fail("Too many requests. Try again later.");
  const parsed = userId.safeParse(formObject(fd));
  const zones = fd.getAll("zone").map(String).filter((z) => /^[0-9a-f-]{36}$/i.test(z)).slice(0, 100);
  if (!parsed.success) return fail("Invalid request.");
  const { error } = await (await createSupabaseServerClient()).rpc("admin_app_user_set_cities", { p_user_id: parsed.data.userId, p_zone_ids: zones });
  if (error) return dbError(error);
  done(parsed.data.userId);
  return ok("Cities saved.");
}

/** Remove one phone-alert device (or all of them). */
export async function appUserRemoveDevice(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const { allowed } = await guard("device");
  if (!allowed) return fail("Too many requests. Try again later.");
  const parsed = z.object({ userId: z.guid(), deviceId: z.union([z.literal(""), z.guid()]).optional() }).safeParse(formObject(fd));
  if (!parsed.success) return fail("Invalid request.");
  const { data, error } = await (await createSupabaseServerClient()).rpc("admin_app_user_remove_device", {
    p_user_id: parsed.data.userId, p_device_id: (parsed.data.deviceId || null) as unknown as string,
  });
  if (error) return dbError(error);
  done(parsed.data.userId);
  return ok(Number(data ?? 0) > 0 ? "Device removed: no more phone alerts there." : "No device to remove.");
}

/** Courier: mark all notifications as read. */
export async function appUserMarkRead(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const { allowed } = await guard("read");
  if (!allowed) return fail("Too many requests. Try again later.");
  const parsed = userId.safeParse(formObject(fd));
  if (!parsed.success) return fail("Invalid request.");
  const { data, error } = await (await createSupabaseServerClient()).rpc("admin_app_user_mark_read", { p_user_id: parsed.data.userId });
  if (error) return dbError(error);
  done(parsed.data.userId);
  return ok(`${Number(data ?? 0)} notification(s) marked as read.`);
}

/** Courier / shop user: bonus (+) or deduction (−) on their earnings, with a reason they see in their app. */
export async function appUserAdjustEarning(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const { allowed } = await guard("money", 30);
  if (!allowed) return fail("Too many requests. Try again later.");
  const parsed = z.object({
    userId: z.guid(),
    amount: z.coerce.number().refine((n) => n !== 0 && Math.abs(n) <= 100000 && Math.round(n * 100) === n * 100),
    reason: z.string().trim().min(3).max(300),
  }).safeParse(formObject(fd));
  if (!parsed.success) return fail("Enter an amount (e.g. 50 or -50) and a reason (3–300 characters).");
  const { error } = await (await createSupabaseServerClient()).rpc("admin_app_user_adjust_earning", {
    p_user_id: parsed.data.userId, p_amount: parsed.data.amount, p_reason: parsed.data.reason,
  });
  if (error) {
    if (error.message === "forbidden") return fail("Money changes need your two-step login: sign out and in again with your authenticator code.");
    if (error.message.startsWith("invalid_request")) return fail("Link this shop user to a shop first.");
    return dbError(error);
  }
  done(parsed.data.userId);
  return ok(parsed.data.amount > 0 ? "Bonus added." : "Deduction recorded.");
}

/** Courier / shop user: delete (only without deliveries; the name stays in the history), then block the sign-in. */
export async function appUserDelete(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const { allowed } = await guard("delete", 20);
  if (!allowed) return fail("Too many requests. Try again later.");
  const parsed = userId.safeParse(formObject(fd));
  if (!parsed.success) return fail("Invalid request.");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("admin_app_user_delete", { p_user_id: parsed.data.userId });
  if (error) return dbError(error);
  await supabase.rpc("admin_sign_out_user", { p_user_id: parsed.data.userId });
  const { error: banError } = await getSupabaseAdmin().auth.admin.updateUserById(parsed.data.userId, { ban_duration: BAN_DURATION });
  if (banError) console.error("[app-users] sign-in block failed:", banError.message);
  revalidatePath("/admin/app-users", "layout");
  redirect("/admin/app-users?deleted=1");
}

/** New courier or shop user (they sign in to the courier / Business app with this email and a temporary password). */
export async function addAppUser(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const { allowed } = await guard("add", 30);
  if (!allowed) return fail("Too many requests. Try again later.");
  const parsed = z.object({ email: z.email().max(254), fullName: z.string().trim().min(1).max(120), kind: z.enum(["courier", "shop"]) })
    .safeParse({ ...formObject(fd), email: String(fd.get("email") ?? "").trim().toLowerCase() });
  if (!parsed.success) return fail("Enter a name, a valid email and the kind of account.");
  const { email, fullName, kind } = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { data: emailOk } = await supabase.rpc("signup_email_allowed", { p_email: email });
  if (emailOk === false) return fail("Only Gmail addresses (@gmail.com) can be used for new accounts.");
  // 0192: no temporary password — an activation email: confirm the address and choose a password.
  const created = await createWithActivation(kind === "courier" ? "courier" : "business", email, fullName);
  if (!created.ok) return fail(created.error === "exists" ? "An account with that email already exists." : created.error === "limit" ? "Email limit reached. Try again in a few minutes." : "Could not create the account.");
  // The profile (what they may do) is granted under the staff member's own session: checked + recorded.
  const { error } = await supabase.rpc("admin_create_staff_profile", { p_user_id: created.userId, p_full_name: fullName, p_role_key: kind === "courier" ? "courier" : "partner" });
  if (error) {
    await getSupabaseAdmin().auth.admin.deleteUser(created.userId);
    return dbError(error);
  }
  revalidatePath("/admin/app-users", "layout");
  const who = kind === "courier" ? "Courier" : "Shop user";
  return created.sent
    ? ok(`${who} created. An activation email is on its way to ${email}: they confirm the address and choose their own password.`)
    : fail(`${who} created, but the activation email could not be sent. Use “Send activation email” on their page.`);
}
