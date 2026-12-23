"use server";
import { z } from "zod";
import { recordSecurityEvent } from "@/lib/security/events";
import { clientIpKey, rateLimitAll } from "@/lib/security/rate-limit";
import { sha256Hex } from "@/lib/security/tokens";
import { checkSmsCode, clearChallenge, codeAccountFor, maskTarget, readChallenge, sendCodeToAccount } from "@/lib/sms/service";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { normalizeEthiopianPhone } from "@/lib/validation/phone";

/**
 * Courier and Business apps (0181): forgot password → email or phone number → a 6-digit code (SMS when SMS codes are
 * on for the number, otherwise to the account's email) → the code and a new password. Every device is signed out.
 */
export type AppResetState = { step?: "code" | "done"; to?: string | null; error?: string; who?: string; code?: string };

const STRONG = "The new password needs at least 12 characters with upper-case, lower-case letters and a number.";
const strong = (p: string) => p.length >= 12 && p.length <= 200 && /[a-z]/.test(p) && /[A-Z]/.test(p) && /\d/.test(p);

export async function requestAppReset(_prev: AppResetState, fd: FormData): Promise<AppResetState> {
  const who = String(fd.get("who") ?? "").trim().toLowerCase().slice(0, 254);
  const phone = who.includes("@") ? null : normalizeEthiopianPhone(who);
  if (!phone && !z.email().safeParse(who).success) return { error: "Enter your email or phone number.", who };
  const ip = await clientIpKey();
  if (!(await rateLimitAll([[`app-reset:ip:${ip}`, 10, 3600], [`app-reset:who:${sha256Hex(phone ?? who).slice(0, 32)}`, 4, 3600]]))) {
    await recordSecurityEvent("rate_limited", { metadata: { where: "app_password_reset" } });
    return { error: "Too many attempts. Please wait and try again later.", who };
  }
  // Secret key only after the checks above. Unknown or other accounts: the same answer, nothing sent.
  const acc = await codeAccountFor(phone ? { phone } : { email: who });
  if (acc?.kind === "app" && acc.active) {
    const sent = await sendCodeToAccount(acc, "reset", !!phone);
    if (!sent) return { error: "This account has no email for a code yet. Please contact Abiye.", who };
    if (!sent.ok) return { error: sent.error === "rateLimited" ? "Too many codes. Please wait a few minutes and try again." : "The code could not be sent. Please try again in a moment.", who };
    const ch = await readChallenge();
    return { step: "code", to: ch ? maskTarget(ch) : null, who };
  }
  return { step: "code", to: null, who };
}

export async function finishAppReset(_prev: AppResetState, fd: FormData): Promise<AppResetState> {
  const code = String(fd.get("code") ?? "").replace(/\D/g, "");
  const password = String(fd.get("password") ?? "");
  const keep = { code }; // the typed code stays in the field after an error
  if (!/^\d{6}$/.test(code)) return { ...keep, error: "Enter the 6-digit code." };
  if (!strong(password)) return { ...keep, error: STRONG };
  if (password !== String(fd.get("confirm") ?? "")) return { ...keep, error: "The two new passwords do not match." };
  const ip = await clientIpKey();
  if (!(await rateLimitAll([[`app-reset-code:ip:${ip}`, 30, 900]]))) return { ...keep, error: "Too many attempts. Please wait 15 minutes and try again." };
  const ch = await readChallenge();
  if (!ch || ch.purpose !== "reset" || !ch.userId) return { ...keep, error: "This code has expired. Start again." };
  const r = await checkSmsCode(ch, code);
  if (r.status === "wrong") return { ...keep, error: `That code is not right. ${r.triesLeft} ${r.triesLeft === 1 ? "try" : "tries"} left.` };
  if (r.status !== "ok" || !r.userId) return { ...keep, error: r.status === "locked" ? "Too many wrong codes. Start again." : "This code has expired. Start again." };
  await clearChallenge();
  const admin = getSupabaseAdmin(); // secret key: only after the right code
  const { error } = await admin.auth.admin.updateUserById(r.userId, { password });
  if (error) {
    console.warn(`[app-reset] update failed: ${error.code ?? error.status ?? "unknown"}`);
    return { ...keep, error: error.code === "weak_password" ? "That password is too weak or too common. Choose another one." : "Could not change the password. Please try again." };
  }
  await admin.rpc("app_reset_done", { p_user_id: r.userId }); // signed out everywhere, lock opened, Activity log
  return { step: "done" };
}
