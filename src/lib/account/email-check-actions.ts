"use server";
import { z } from "zod";
import { getEmailCheck, markEmailVerified } from "@/lib/account/email-check";
import { clientIpKey, rateLimitAll } from "@/lib/security/rate-limit";
import { sha256Hex } from "@/lib/security/tokens";
import { checkSmsCode, clearChallenge, readChallenge, resendWaitSeconds, sendCode } from "@/lib/sms/service";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/** 0192: the "verify your email" step every account goes through once. Error codes are keys of the gate's texts. */
export type EmailCheckState = { error?: string; sent?: string; tries?: number; done?: boolean };

const emailSchema = z.email().max(254);

/** Send a 6-digit code to the sign-in email, or (phone accounts) to the contact email they typed. */
export async function sendEmailCheckCode(_prev: EmailCheckState, fd: FormData): Promise<EmailCheckState> {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "signedOut" };
  const check = await getEmailCheck();
  if (!check) return { done: true };
  const typed = String(fd.get("email") ?? "").trim().toLowerCase();
  const target = check.phoneAccount ? typed || check.email || "" : check.email ?? "";
  if (!emailSchema.safeParse(target).success) return { error: "email" };
  if (!(await rateLimitAll([[`email-check:ip:${await clientIpKey()}`, 20, 3600], [`email-check:user:${user.id}`, 8, 3600],
    [`email-check:to:${sha256Hex(target).slice(0, 32)}`, 5, 3600]]))) return { error: "rateLimited" };
  // A code already on its way to the same address: wait a minute before another one.
  const waiting = await readChallenge();
  if (waiting?.purpose === "verify" && waiting.userId === user.id && waiting.phone === target && resendWaitSeconds(waiting.createdAt) > 0) {
    return { error: "wait", sent: target };
  }
  if (check.phoneAccount) {
    const admin = getSupabaseAdmin(); // secret key: after validation and the rate limits above
    const { data: allowed } = await supabase.rpc("signup_email_allowed", { p_email: target });
    if (allowed === false) return { error: "gmailOnly" };
    const { data: free } = await admin.rpc("email_contact_free", { p_user_id: user.id, p_email: target });
    if (free === false) return { error: "taken" };
  }
  const sent = await sendCode({ channel: "email", target, purpose: "verify", userId: user.id });
  if (!sent.ok) return { error: sent.error === "rateLimited" ? "rateLimited" : "send" };
  return { sent: target };
}

/** The code from the email. Right → recorded; the app opens on the next page load. */
export async function confirmEmailCheckCode(_prev: EmailCheckState, fd: FormData): Promise<EmailCheckState> {
  const code = String(fd.get("code") ?? "").replace(/\D/g, "");
  const sentTo = String(fd.get("sent") ?? "");
  if (!/^\d{6}$/.test(code)) return { error: "codeFormat", sent: sentTo };
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "signedOut" };
  if (!(await rateLimitAll([[`email-check-verify:ip:${await clientIpKey()}`, 30, 900]]))) return { error: "rateLimited", sent: sentTo };
  const ch = await readChallenge();
  if (!ch || ch.purpose !== "verify" || ch.channel !== "email" || ch.userId !== user.id) return { error: "expired" };
  const r = await checkSmsCode(ch, code);
  if (r.status === "wrong") return { error: "wrong", tries: r.triesLeft, sent: ch.phone };
  if (r.status !== "ok") return { error: r.status === "locked" ? "locked" : "expired" };
  await clearChallenge();
  const marked = await markEmailVerified(user.id, ch.phone);
  if (marked === "taken") return { error: "taken" };
  if (marked !== "ok") return { error: "send" };
  return { done: true };
}
