"use server";
import { ACTIVE_COOKIE, SESSION_COOKIE } from "@/lib/security/idle";
import { cookies, headers } from "next/headers";
import { roleAllowedOn, surfaceForHost } from "@/lib/security/hosts";
import { redirect } from "next/navigation";
import { z } from "zod";
import { clientIpKey, rateLimitAll } from "@/lib/security/rate-limit";
import { sha256Hex } from "@/lib/security/tokens";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isEmailBlocked, recordSecurityEvent } from "@/lib/security/events";
import { LOCKED_MESSAGE, isLoginLocked, recordLoginFailure, recordLoginSuccess } from "@/lib/security/login-lock";
import { isStaffAccount } from "./mfa";
import { safeAdminRedirect } from "./safe-redirect";

export type LoginState = { error?: string; email?: string };

const loginSchema = z.object({ email: z.email().max(254), password: z.string().min(1).max(200) });
const GENERIC = "Incorrect email or password.";

export async function signIn(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase().slice(0, 254);
  const parsed = loginSchema.safeParse({ email, password: formData.get("password") });
  if (!parsed.success) return { error: GENERIC, email };

  const ip = await clientIpKey();
  const allowed = await rateLimitAll([
    [`login:ip:${ip}`, 20, 900],
    [`login:email:${sha256Hex(email).slice(0, 32)}`, 5, 900],
  ]);
  if (!allowed) {
    await recordSecurityEvent("rate_limited", { email, metadata: { where: "admin_login" } });
    return { error: "Too many sign-in attempts. Please wait 15 minutes and try again.", email };
  }

  // Blocked email: refused quietly, without trying the password (no alert, no event).
  if (await isEmailBlocked(email)) return { error: "You're not allowed to use this website.", email };
  // 3 wrong passwords lock the account (even the right password is refused until it is unlocked).
  if (await isLoginLocked(email)) return { error: LOCKED_MESSAGE, email };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    // Visitors get one generic message; the server log keeps the real reason (never the password).
    console.warn(`[admin-login] failed: ${error.code ?? "unknown"} (status ${error.status ?? "?"})`);
    await recordSecurityEvent("admin_login_failed", { email, metadata: { code: error.code ?? "unknown" } });
    if (await recordLoginFailure(email, "admin_login", error)) return { error: LOCKED_MESSAGE, email };
    return { error: GENERIC, email };
  }
  await recordLoginSuccess(email);

  // Valid Supabase user but not an active staff member: sign straight back out.
  if (!(await isStaffAccount(supabase))) {
    await recordSecurityEvent("admin_login_not_staff", { email });
    console.warn("[admin-login] signed in but no active staff profile (run bootstrap_super_admin / add in /admin/staff)");
    await supabase.auth.signOut();
    return { error: "This account does not have access to the admin dashboard.", email };
  }
  // Each permission set signs in at its own address (when the address split is switched on).
  const { data: status } = await supabase.rpc("my_staff_status");
  const role = (status as { role?: string | null } | null)?.role ?? "";
  const surface = surfaceForHost((await headers()).get("host"));
  if (role && !roleAllowedOn(surface, role)) {
    await recordSecurityEvent("admin_login_not_staff", { email, metadata: { where: "wrong_address", role } });
    await supabase.auth.signOut();
    return { error: "This account signs in at a different address. Please use the sign-in address you were given.", email };
  }
  // Second step: the authenticator code (or setting one up on first sign-in).
  redirect(`/admin/mfa?next=${encodeURIComponent(safeAdminRedirect(formData.get("next")))}`);
}

export async function signOut(): Promise<void> {
  const supabase = await createSupabaseServerClient();
  // Signing out ends your duty: no new orders or tickets are given to you while you are away.
  await supabase.rpc("staff_set_duty", { p_on: false }).then(() => undefined, () => undefined);
  await supabase.auth.signOut();
  const jar = await cookies();
  jar.delete(ACTIVE_COOKIE);
  jar.delete(SESSION_COOKIE);
  redirect("/admin/login");
}

export type PasswordState = { error?: string; ok?: boolean; at?: number };

/** Signed-in staff change their own password: current password + new password (twice). */
export async function changePassword(_prev: PasswordState, formData: FormData): Promise<PasswordState> {
  const current = String(formData.get("current") ?? "");
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");
  if (!current || current.length > 200) return { error: "Enter your current password." };
  if (password.length < 12 || password.length > 200 || !/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password)) {
    return { error: "Use at least 12 characters with upper-case, lower-case letters and a number." };
  }
  if (password !== confirm) return { error: "The new passwords do not match." };
  if (password === current) return { error: "Choose a new password that is different from the current one." };
  const supabase = await createSupabaseServerClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (!userId) redirect("/admin/login");
  const { requireAdmin } = await import("./guards");
  const ctx = await requireAdmin();
  // The Super Admin also confirms with a fresh 6-digit authenticator code (an open, unattended session is not enough).
  const needsCode = ctx.role === "super_admin";
  const code = String(formData.get("code") ?? "").trim();
  if (needsCode && !/^\d{6}$/.test(code)) return { error: "Enter the 6-digit code from your authenticator app." };
  if (!(await rateLimitAll([[`pwchange:me:${userId}`, 5, 900]]))) return { error: "Too many attempts. Please wait 15 minutes and try again." };
  // The current password is checked in the database (no new sign-in: this session keeps its two-step login).
  const { getSupabaseAdmin } = await import("@/lib/supabase/admin");
  const { data: right } = await getSupabaseAdmin().rpc("verify_password", { p_user_id: userId, p_password: current });
  if (right !== true) {
    await recordSecurityEvent("admin_login_failed", { userId, metadata: { where: "account_password_change" } });
    return { error: "Your current password is not correct." };
  }
  if (needsCode) {
    const { data: factors } = await supabase.auth.mfa.listFactors();
    const factorId = factors?.totp.find((f) => f.status === "verified")?.id;
    const { error: mfaError } = factorId ? await supabase.auth.mfa.challengeAndVerify({ factorId, code }) : { error: new Error("no factor") };
    if (mfaError) {
      await recordSecurityEvent("admin_mfa_failed", { userId, metadata: { where: "account_password_change" } });
      return { error: "The authenticator code is not correct." };
    }
  }
  const { error } = await supabase.auth.updateUser({ password });
  if (error) return { error: error.code === "weak_password" ? "That password is too weak or too common. Choose another one." : "Could not change password. Please sign in again and retry." };
  return { ok: true, at: Date.now() };
}
