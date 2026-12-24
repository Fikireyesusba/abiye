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
import { biometricRole, isStaffAccount } from "./mfa";
import { finishAppSecondStep } from "./app-second-step";
import { codeAccountFor } from "@/lib/sms/service";
import { normalizeEthiopianPhone } from "@/lib/validation/phone";
import { startStaffEmailStep } from "./staff-code";
import { safeAdminRedirect } from "./safe-redirect";

export type LoginState = { error?: string; email?: string; locked?: boolean };

const loginSchema = z.object({ email: z.email().max(254), password: z.string().min(1).max(200) });
const GENERIC = "Incorrect email or password.";

export async function signIn(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const typed = String(formData.get("email") ?? "").trim().toLowerCase().slice(0, 254);
  // Courier / Business apps: email or phone number + password (no code). A phone number is looked up below.
  const phone = typed.includes("@") ? null : normalizeEthiopianPhone(typed);
  if (!phone && !z.email().safeParse(typed).success) return { error: GENERIC, email: typed };
  if (typeof formData.get("password") !== "string" || !formData.get("password")) return { error: GENERIC, email: typed };
  let email = typed;

  const ip = await clientIpKey();
  const allowed = await rateLimitAll([
    [`login:ip:${ip}`, 20, 900],
    [`login:email:${sha256Hex(email).slice(0, 32)}`, 5, 900],
  ]);
  if (!allowed) {
    await recordSecurityEvent("rate_limited", { email, metadata: { where: "admin_login" } });
    return { error: "Too many sign-in attempts. Please wait 15 minutes and try again.", email: typed };
  }
  // A phone number signs in only couriers and shop users (secret key only after validation + the rate limit above).
  if (phone) {
    const acc = await codeAccountFor({ phone });
    if (acc?.kind !== "app") return { error: GENERIC, email: typed };
    email = acc.login;
  }
  const parsed = loginSchema.safeParse({ email, password: formData.get("password") });
  if (!parsed.success) return { error: GENERIC, email: typed };

  // Blocked email: refused quietly, without trying the password (no alert, no event).
  if (await isEmailBlocked(email)) return { error: "You're not allowed to use this website.", email: typed };
  // The service and HR portals have their own sign-in (same password, but their own session: portalSignIn below).
  const here = surfaceForHost((await headers()).get("host"));
  if (here === "service" || here === "hr") return { error: "Please reload this page and sign in again.", email: typed };
  // 3 wrong passwords lock the account for a while (even the right password is refused until the lock ends or is opened).
  if (await isLoginLocked(email)) return { error: LOCKED_MESSAGE, email: typed };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    // Visitors get one generic message; the server log keeps the real reason (never the password).
    console.warn(`[admin-login] failed: ${error.code ?? "unknown"} (status ${error.status ?? "?"})`);
    await recordSecurityEvent("admin_login_failed", { email, metadata: { code: error.code ?? "unknown" } });
    if (await recordLoginFailure(email, "admin_login", error)) return { error: LOCKED_MESSAGE, email: typed };
    return { error: GENERIC, email: typed };
  }
  await recordLoginSuccess(email);

  // Valid Supabase user but not an active staff member: sign straight back out.
  if (!(await isStaffAccount(supabase))) {
    await recordSecurityEvent("admin_login_not_staff", { email });
    console.warn("[admin-login] signed in but no active staff profile (run bootstrap_super_admin / add in /admin/staff)");
    await supabase.auth.signOut({ scope: "local" }); // only this new session: never the person's other portals
    return { error: "This account does not have access to the admin dashboard.", email: typed };
  }
  // Each permission set signs in at its own address (when the address split is switched on).
  const { data: status } = await supabase.rpc("my_staff_status");
  const role = (status as { role?: string | null } | null)?.role ?? "";
  const surface = surfaceForHost((await headers()).get("host"));
  if (role && !roleAllowedOn(surface, role)) {
    await recordSecurityEvent("admin_login_not_staff", { email, metadata: { where: "wrong_address", role } });
    await supabase.auth.signOut({ scope: "local" });
    return { error: "This account signs in at a different address. Please use the sign-in address you were given.", email: typed };
  }
  // 0190: the Admin (operations) and OCS (staff) portals each keep their own session, so signing in here does not
  // sign the person out of the HR or Service portal (and the reverse).
  const portal = surface === "super" ? "admin" : surface === "staff" ? "ocs" : null;
  if (portal && !(await markPortalSession(supabase, portal))) {
    await supabase.auth.signOut({ scope: "local" });
    return { error: "Could not sign in right now. Please try again.", email: typed };
  }
  // Couriers and shop users: the password is enough (no code, no authenticator).
  if (biometricRole(role)) await finishAppSecondStep(supabase, "device", safeAdminRedirect(formData.get("next")));
  // Office staff (0186): a 6-digit code to the work email, then the authenticator code (or setting one up on first sign-in).
  await startStaffEmailStep(supabase);
  redirect(`/admin/mfa?next=${encodeURIComponent(safeAdminRedirect(formData.get("next")))}`);
}

/** Session id inside a just-issued access token (read only from Supabase's own response, never from the browser). */
function sessionIdOf(accessToken: string): string | null {
  try {
    const payload = JSON.parse(Buffer.from(accessToken.split(".")[1] ?? "", "base64url").toString("utf8")) as { session_id?: unknown };
    return typeof payload.session_id === "string" && /^[0-9a-f-]{36}$/.test(payload.session_id) ? payload.session_id : null;
  } catch {
    return null;
  }
}

/** Records which portal this just-opened session belongs to (0190), so a sign-in elsewhere does not end it. */
async function markPortalSession(supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>, portal: "hr" | "service" | "admin" | "ocs"): Promise<boolean> {
  const { data: session } = await supabase.auth.getSession();
  const sessionId = session.session ? sessionIdOf(session.session.access_token) : null;
  const userId = session.session?.user.id;
  if (!sessionId || !userId) return false;
  const { getSupabaseAdmin } = await import("@/lib/supabase/admin");
  const { data, error } = await getSupabaseAdmin().rpc("portal_mark_session", { p_session: sessionId, p_user: userId, p_portal: portal });
  if (error) console.error(`[${portal}-login] could not record the session: ${error.code}`);
  return data === true;
}

/**
 * HR portal and Service portal sign-in (0190): the same email and password as every other portal. The session is
 * recorded as an HR or service session, which works only in that portal, and signing in here does not sign anyone out
 * of the Admin / OCS portal (or the other way round). Wrong passwords count towards the normal sign-in lock.
 * The emailed code and the authenticator code follow as usual.
 */
async function portalSignIn(portal: "hr" | "service", formData: FormData): Promise<LoginState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase().slice(0, 254);
  const parsed = loginSchema.safeParse({ email, password: formData.get("password") });
  if (!parsed.success) return { error: GENERIC, email };
  const ip = await clientIpKey();
  const allowed = await rateLimitAll([
    [`${portal}login:ip:${ip}`, 20, 900],
    [`${portal}login:email:${sha256Hex(email).slice(0, 32)}`, 5, 900],
  ]);
  if (!allowed) {
    await recordSecurityEvent("rate_limited", { email, metadata: { where: `${portal}_login` } });
    return { error: "Too many sign-in attempts. Please wait 15 minutes and try again.", email };
  }
  if (await isEmailBlocked(email)) return { error: "You're not allowed to use this website.", email };
  if (await isLoginLocked(email)) return { error: LOCKED_MESSAGE, email, locked: true };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    console.warn(`[${portal}-login] failed: ${error.code ?? "unknown"} (status ${error.status ?? "?"})`);
    await recordSecurityEvent("admin_login_failed", { email, metadata: { where: `${portal}_login`, code: error.code ?? "unknown" } });
    if (await recordLoginFailure(email, `${portal}_login`, error)) return { error: LOCKED_MESSAGE, email, locked: true };
    return { error: GENERIC, email };
  }
  await recordLoginSuccess(email);
  if (!(await markPortalSession(supabase, portal))) {
    await supabase.auth.signOut({ scope: "local" });
    return { error: "Could not sign in right now. Please try again.", email };
  }
  const { data: status } = await supabase.rpc("my_staff_status");
  const role = (status as { staff?: boolean; role?: string | null } | null)?.role ?? "";
  if (!(status as { staff?: boolean } | null)?.staff || role === "courier" || role === "partner" || (portal === "hr" && !roleAllowedOn("hr", role))) {
    await recordSecurityEvent("admin_login_not_staff", { email, metadata: { where: `${portal}_login`, role } });
    await supabase.auth.signOut({ scope: "local" });
    return { error: `This account does not have access to the ${portal === "hr" ? "HR portal" : "Service portal"}.`, email };
  }
  await startStaffEmailStep(supabase); // 0186: the emailed code, then the authenticator
  redirect(`/admin/mfa?next=${portal === "hr" ? "/hr" : encodeURIComponent(safeServiceRedirect(formData.get("next")))}`);
}

const safeServiceRedirect = (v: FormDataEntryValue | null) => {
  const s = typeof v === "string" ? v : "";
  return /^\/service(\/[A-Za-z0-9/_\-?=&%.]*)?$/.test(s) && !s.includes("//") ? s : "/service";
};

export async function hrSignIn(_prev: LoginState, formData: FormData): Promise<LoginState> {
  return portalSignIn("hr", formData);
}

export async function serviceSignIn(_prev: LoginState, formData: FormData): Promise<LoginState> {
  return portalSignIn("service", formData);
}

/** HR portal sign-out: back to the HR sign-in. */
export async function signOutHr(): Promise<void> {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut({ scope: "local" });
  const jar = await cookies();
  jar.delete(ACTIVE_COOKIE);
  jar.delete(SESSION_COOKIE);
  redirect("/admin/login?next=/hr");
}

export async function signOut(): Promise<void> {
  const supabase = await createSupabaseServerClient();
  // Signing out ends your duty: no new orders or tickets are given to you while you are away.
  await supabase.rpc("staff_set_duty", { p_on: false }).then(() => undefined, () => undefined);
  await supabase.auth.signOut({ scope: "local" }); // this portal only: the HR and Service portals stay signed in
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
