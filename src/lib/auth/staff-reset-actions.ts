"use server";
import { headers } from "next/headers";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { recordSecurityEvent, isEmailBlocked } from "@/lib/security/events";
import { roleAllowedOn, surfaceForHost } from "@/lib/security/hosts";
import { clientIpKey, rateLimitAll } from "@/lib/security/rate-limit";
import { sha256Hex } from "@/lib/security/tokens";
import { checkSmsCode, clearChallenge, readChallenge, sendCode } from "@/lib/sms/service";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { getPublicSupabaseEnv } from "@/lib/supabase/public-env";

/**
 * 0196: office staff and the Super Admin reset a forgotten password: email → a 6-digit code by email → the code, the
 * authenticator app code (when the account has one) and a new password. Every device is signed out and a lock opens.
 * The first step answers the same for every email (nobody learns which emails are staff).
 */
export type StaffResetState = { step?: "code" | "done"; email?: string; error?: string; code?: string };

const STRONG = "The new password needs at least 12 characters with upper-case, lower-case letters and a number.";
const strong = (p: string) => p.length >= 12 && p.length <= 200 && /[a-z]/.test(p) && /[A-Z]/.test(p) && /\d/.test(p);
const GENERIC = "A code or the authenticator code is not correct.";
type StaffAccount = { user_id: string; email: string; role: string; has_totp: boolean };

async function staffAccount(email: string): Promise<StaffAccount | null> {
  const { data, error } = await getSupabaseAdmin().rpc("staff_reset_account", { p_email: email });
  return error || !data ? null : (data as unknown as StaffAccount);
}

export async function requestStaffReset(_prev: StaffResetState, fd: FormData): Promise<StaffResetState> {
  const email = String(fd.get("email") ?? "").trim().toLowerCase().slice(0, 254);
  if (!z.email().safeParse(email).success) return { error: "Enter your work email.", email };
  const ip = await clientIpKey();
  if (!(await rateLimitAll([[`staff-reset:ip:${ip}`, 10, 3600], [`staff-reset:email:${sha256Hex(email).slice(0, 32)}`, 4, 3600]]))) {
    await recordSecurityEvent("rate_limited", { email, metadata: { where: "staff_password_reset" } });
    return { error: "Too many attempts. Please wait and try again later.", email };
  }
  // Secret key only after the checks above. Unknown, blocked or other accounts: the same answer, nothing sent.
  const acc = (await isEmailBlocked(email)) ? null : await staffAccount(email);
  if (acc && roleAllowedOn(surfaceForHost((await headers()).get("host")), acc.role)) {
    const sent = await sendCode({ channel: "email", target: acc.email, purpose: "reset", userId: acc.user_id });
    if (!sent.ok && sent.error === "rateLimited") return { error: "Too many codes. Please wait a few minutes and try again.", email };
    if (!sent.ok) return { error: "The code could not be sent. Please try again in a moment.", email };
  }
  return { step: "code", email };
}

export async function finishStaffReset(_prev: StaffResetState, fd: FormData): Promise<StaffResetState> {
  const email = String(fd.get("email") ?? "").trim().toLowerCase().slice(0, 254);
  const code = String(fd.get("code") ?? "").replace(/\D/g, "");
  const totp = String(fd.get("totp") ?? "").replace(/\D/g, "");
  const password = String(fd.get("password") ?? "");
  const keep = { step: "code" as const, email, code };
  if (!/^\d{6}$/.test(code)) return { ...keep, error: "Enter the 6-digit code from the email." };
  if (totp && !/^\d{6}$/.test(totp)) return { ...keep, error: "The authenticator code has 6 digits." };
  if (!strong(password)) return { ...keep, error: STRONG };
  if (password !== String(fd.get("confirm") ?? "")) return { ...keep, error: "The two new passwords do not match." };
  const ip = await clientIpKey();
  if (!(await rateLimitAll([[`staff-reset-code:ip:${ip}`, 20, 900], [`staff-reset-code:email:${sha256Hex(email).slice(0, 32)}`, 8, 900]]))) {
    return { ...keep, error: "Too many attempts. Please wait 15 minutes and try again." };
  }
  const ch = await readChallenge();
  if (!ch || ch.purpose !== "reset" || !ch.userId) return { ...keep, error: "This code has expired. Start again." };
  const acc = await staffAccount(email);
  if (!acc || acc.user_id !== ch.userId) return { ...keep, error: "This code has expired. Start again." };
  // The authenticator first (does not use up the email code when it is wrong).
  if (acc.has_totp) {
    if (!totp) return { ...keep, error: "Enter the 6-digit code from your authenticator app." };
    if (!(await authenticatorOk(acc, totp))) {
      await recordSecurityEvent("admin_mfa_failed", { email, metadata: { where: "staff_password_reset" } });
      return { ...keep, error: GENERIC };
    }
  }
  const r = await checkSmsCode(ch, code);
  if (r.status === "wrong") return { ...keep, error: `That code is not right. ${r.triesLeft} ${r.triesLeft === 1 ? "try" : "tries"} left.` };
  if (r.status !== "ok" || r.userId !== acc.user_id) return { ...keep, error: r.status === "locked" ? "Too many wrong codes. Start again." : "This code has expired. Start again." };
  await clearChallenge();
  const admin = getSupabaseAdmin(); // secret key: only after the email code (and the authenticator code)
  const { error } = await admin.auth.admin.updateUserById(acc.user_id, { password });
  if (error) {
    console.warn(`[staff-reset] update failed: ${error.code ?? error.status ?? "unknown"}`);
    return { ...keep, error: error.code === "weak_password" ? "That password is too weak or too common. Choose another one." : "Could not change the password. Please try again." };
  }
  await admin.rpc("app_reset_done", { p_user_id: acc.user_id }); // signed out everywhere, lock opened, Activity log
  return { step: "done", email };
}

/**
 * Checks the authenticator code without the password: a one-time sign-in link made by the server (never sent) gives a
 * short session in a throw-away client, which then verifies the code. The session is ended at once.
 */
async function authenticatorOk(acc: StaffAccount, totp: string): Promise<boolean> {
  const { data: link, error } = await getSupabaseAdmin().auth.admin.generateLink({ type: "magiclink", email: acc.email });
  const tokenHash = link?.properties?.hashed_token;
  if (error || !tokenHash) return false;
  const { url, publishableKey } = getPublicSupabaseEnv();
  const probe = createClient(url, publishableKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  try {
    const { data: s, error: otpError } = await probe.auth.verifyOtp({ token_hash: tokenHash, type: "magiclink" });
    if (otpError || s.user?.id !== acc.user_id) return false;
    const { data: factors } = await probe.auth.mfa.listFactors();
    const factorId = factors?.totp.find((f) => f.status === "verified")?.id;
    if (!factorId) return false;
    const { error: mfaError } = await probe.auth.mfa.challengeAndVerify({ factorId, code: totp });
    return !mfaError;
  } finally {
    await probe.auth.signOut({ scope: "local" }).catch(() => undefined);
  }
}
