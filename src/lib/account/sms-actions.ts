"use server";
import { redirect } from "next/navigation";
import { isStaffAccount } from "@/lib/auth/mfa";
import { recordSecurityEvent } from "@/lib/security/events";
import { clientIpKey, rateLimitAll } from "@/lib/security/rate-limit";
import { endOtherSessions } from "@/lib/security/single-session";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { RESEND_AFTER_SECONDS, checkSmsCode, clearChallenge, readChallenge, rememberResetCode, sendCode, smsGate, trustThisDevice } from "@/lib/sms/service";

/** Error codes are translation keys under "account.errors"; `tries` = tries left after a wrong code. */
export type SmsState = { error?: string; tries?: number; ok?: string };

/**
 * The 6-digit code from the SMS. Right code → this browser is signed in to the account (sign-in, new account) or can
 * choose a new password (forgot password). Only 5 tries per code; codes last 5 minutes.
 */
export async function verifySmsCode(_prev: SmsState, fd: FormData): Promise<SmsState> {
  const code = String(fd.get("code") ?? "").replace(/\D/g, "");
  if (!/^\d{6}$/.test(code)) return { error: "smsCodeFormat" };
  const ip = await clientIpKey();
  if (!(await rateLimitAll([[`sms-verify:ip:${ip}`, 30, 900]]))) return { error: "rateLimited" };
  const ch = await readChallenge();
  // Device codes (courier / shop apps) and staff sign-in codes (0186) are entered on their own page, never here.
  if (!ch || ch.purpose === "device" || ch.purpose === "staff" || ch.purpose === "verify") return { error: "smsExpired" };
  const r = await checkSmsCode(ch, code);
  if (r.status === "wrong") return { error: "smsWrong", tries: r.triesLeft };
  if (r.status === "locked") {
    await recordSecurityEvent("customer_login_failed", { metadata: { code: "sms_code_locked", purpose: ch.purpose } });
    return { error: "smsLocked" };
  }
  if (r.status !== "ok" || !r.userId || r.purpose === "device" || r.purpose === "staff" || r.purpose === "verify") return { error: "smsExpired" };
  await clearChallenge();

  // Sign this browser in to the account the code was sent for (a one-time sign-in token made by the server).
  const admin = getSupabaseAdmin(); // secret key: only after the code was checked
  // A code from the email confirms that email address (new accounts are created unconfirmed, 0181).
  if (r.channel === "email" && r.purpose !== "signin") {
    const { error: confirmError } = await admin.auth.admin.updateUserById(r.userId, { email_confirm: true });
    if (confirmError) console.error("[code] email confirm failed:", confirmError.code ?? confirmError.status);
  }
  const { data: u } = await admin.auth.admin.getUserById(r.userId);
  const email = u.user?.email;
  if (!email) return { error: "generic" };
  const { data: link, error: linkError } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (linkError || !link.properties?.hashed_token) {
    console.error("[sms] sign-in link failed:", linkError?.code ?? linkError?.status ?? "no token");
    return { error: linkError?.code === "user_banned" ? "deactivated" : "generic" };
  }
  const supabase = await createSupabaseServerClient();
  const { data: signedIn, error } = await supabase.auth.verifyOtp({ type: "magiclink", token_hash: link.properties.hashed_token });
  if (error || !signedIn.user) {
    console.error("[sms] sign-in failed:", error?.code ?? "no user");
    return { error: error?.code === "user_banned" ? "deactivated" : "generic" };
  }
  const { data: account } = await supabase.from("customer_accounts").select("deactivated_at").eq("id", signedIn.user.id).maybeSingle();
  if (account?.deactivated_at) {
    await supabase.auth.signOut({ scope: "local" });
    return { error: "deactivated" };
  }
  if (await isStaffAccount(supabase)) {
    await supabase.auth.signOut({ scope: "local" });
    return { error: "staffAccount" };
  }
  await endOtherSessions(supabase, { customer: true });
  if (fd.get("remember") === "on" && r.purpose !== "reset") await trustThisDevice(signedIn.user.id);
  if (r.purpose === "reset") {
    await rememberResetCode(ch);
    redirect("/account/reset-password");
  }
  if (signedIn.user.user_metadata?.must_change_password) redirect("/account/reset-password?temporary=1");
  // A new account confirmed by an email code: the "email confirmed" welcome, as after the old link.
  redirect(r.purpose === "signup" && r.channel === "email" ? "/?welcome=1" : "/");
}

/** A new code to the same number (after a minute; the database also limits codes per number, network and day). */
export async function resendSmsCode(): Promise<SmsState> {
  const ip = await clientIpKey();
  if (!(await rateLimitAll([[`sms-resend:ip:${ip}`, 10, 3600]]))) return { error: "rateLimited" };
  const ch = await readChallenge();
  if (!ch || ch.purpose === "device" || ch.purpose === "staff" || ch.purpose === "verify") return { error: "smsExpired" };
  if (Date.now() - Date.parse(ch.createdAt) < RESEND_AFTER_SECONDS * 1000) return { error: "smsWait" };
  const gate = ch.channel === "sms" ? await smsGate(ch.phone) : null;
  if (ch.channel === "sms" && !gate) return { error: "smsOff" };
  const sent = await sendCode({ channel: ch.channel, target: ch.phone, purpose: ch.purpose, userId: ch.userId, gate });
  return sent.ok ? { ok: "smsResent" } : { error: sent.error === "smsSend" && ch.channel === "email" ? "codeSend" : sent.error };
}
