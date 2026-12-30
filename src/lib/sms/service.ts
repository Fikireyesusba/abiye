import "server-only";
import { randomBytes, randomInt } from "node:crypto";
import { cookies } from "next/headers";
import { getSiteSettings } from "@/lib/catalog/settings";
import { buildCodeEmail } from "@/lib/email/branded";
import { sendAccountEmail } from "@/lib/email/dispatch";
import { getServerEnv } from "@/lib/env";
import { clientIpKey } from "@/lib/security/rate-limit";
import { sha256Hex } from "@/lib/security/tokens";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { toAppError } from "@/lib/errors";
import { markEmailVerified } from "@/lib/account/email-check";
import { isSmsProviderId, type SmsProviderId } from "./providers";
import { smsProviderReady, smsSender } from "./registry";

/** "staff" (0186): the emailed code in the office staff sign-in (admin, HR and Service portals). */
export type SmsPurpose = "signin" | "signup" | "reset" | "device" | "staff" | "verify";
/** 0181: codes go by SMS (once an SMS company is connected) or by email (always). */
export type CodeChannel = "sms" | "email";

/** The code waiting in this browser: "<id>.<secret>" (the secret never leaves the browser and the server). */
export const SMS_COOKIE = "abiye_sms";
/** "Remember this device for 30 days": a random token; the database keeps only its hash. */
export const DEVICE_COOKIE = "abiye_device";
const CODE_TTL_SECONDS = 600;
const DEVICE_DAYS = 30;
export const RESEND_AFTER_SECONDS = 60;

// Secure cookies whenever the site runs on https (always in production); local http test addresses keep working.
const secure = () => process.env.NODE_ENV === "production" && getServerEnv().APP_URL.startsWith("https://");

/** The code hashed with this browser's secret: a copy of the database cannot be used to guess codes. */
export const codeHash = (secret: string, code: string) => sha256Hex(`${secret}:${code}`);
export const newCode = () => String(randomInt(0, 1_000_000)).padStart(6, "0");
/** "+251911223344" → "+251 91 *** **44" */
export const maskPhone = (p: string) => (/^\+251\d{9}$/.test(p) ? `+251 ${p.slice(4, 6)} *** **${p.slice(-2)}` : "***");
/** "abebe.k@gmail.com" → "ab•••@gmail.com" */
export const maskEmail = (e: string) => {
  const [u, d] = e.split("@");
  return u && d ? `${u.slice(0, Math.min(2, u.length))}•••@${d}` : "***";
};

export interface SmsGate { provider: SmsProviderId; signinMode: "every" | "new_device"; onSignup: boolean; testMode: boolean }

/**
 * Is a code needed for this number now? Switched on by the Super Admin, the company's code connected with its keys in
 * Vercel, and — in test mode — the number is one of the testers. Otherwise null (sign-in works as before).
 * Any database error also means null: SMS problems must never lock customers out.
 */
export async function smsGate(phone: string): Promise<SmsGate | null> {
  const { data, error } = await getSupabaseAdmin().rpc("sms_required_for", { p_phone: phone });
  if (error || !data) return null;
  const v = data as { required?: boolean; provider?: string; signin_mode?: string; on_signup?: boolean; test_mode?: boolean };
  if (!v.required || !isSmsProviderId(v.provider) || !smsProviderReady(v.provider)) return null;
  return { provider: v.provider, signinMode: v.signin_mode === "every" ? "every" : "new_device", onSignup: v.on_signup !== false, testMode: v.test_mode !== false };
}

export type SendResult = { ok: true } | { ok: false; error: "rateLimited" | "smsDailyLimit" | "smsOff" | "smsSend" };

/** Create a code, text it, and remember it in this browser. Callers have validated and rate-limited the request. */
export async function sendSmsCode(gate: SmsGate, input: { phone: string; purpose: SmsPurpose; userId: string | null }): Promise<SendResult> {
  return sendCode({ channel: "sms", target: input.phone, purpose: input.purpose, userId: input.userId, gate });
}

/**
 * Create a code, send it by SMS (needs the gate) or by email, and remember it in this browser (cookie). Callers have
 * validated and rate-limited the request; the database adds per-address and per-network limits.
 */
export async function sendCode(input: { channel: CodeChannel; target: string; purpose: SmsPurpose; userId: string | null; gate?: SmsGate | null }): Promise<SendResult> {
  if (input.channel === "sms" && !input.gate) return { ok: false, error: "smsOff" };
  const secret = randomBytes(32).toString("base64url");
  const code = newCode();
  const { data: id, error } = await getSupabaseAdmin().rpc("code_issue", {
    p_channel: input.channel, p_target: input.target, p_purpose: input.purpose, p_user_id: input.userId as string,
    p_secret_hash: sha256Hex(secret), p_code_hash: codeHash(secret, code), p_ip_hash: sha256Hex(await clientIpKey()).slice(0, 32),
  });
  if (error || !id) {
    const c = error ? toAppError(error).code : "unexpected";
    if (c !== "rate_limited" && c !== "sms_daily_limit" && c !== "sms_off") console.error("[sms] issue failed:", error?.code ?? "no id");
    return { ok: false, error: c === "rate_limited" ? "rateLimited" : c === "sms_daily_limit" ? "smsDailyLimit" : c === "sms_off" ? "smsOff" : "smsSend" };
  }
  if (input.channel === "email") {
    const appUrl = getServerEnv().APP_URL;
    const business = (await getSiteSettings()).business.name.en || "Abiye";
    const sent = await sendAccountEmail(input.target, buildCodeEmail(code, input.purpose, { business, appUrl, minutes: 10 }), `code-${id}`);
    if (!sent) return { ok: false, error: "smsSend" };
  } else {
    // English only: Amharic SMS cost about three times more. The last line lets phones fill the code in by themselves.
    const host = new URL(getServerEnv().APP_URL).host;
    const text = `Abiye code: ${code}\nValid 5 minutes. Never share it - Abiye staff will never ask for it.\n\n@${host} #${code}`;
    try {
      await smsSender(input.gate!.provider).send(input.target, text);
    } catch (e) {
      console.error("[sms] send failed:", e instanceof Error ? e.message : e);
      return { ok: false, error: "smsSend" };
    }
  }
  (await cookies()).set(SMS_COOKIE, `${id}.${secret}`, { httpOnly: true, secure: secure(), sameSite: "lax", path: "/", maxAge: CODE_TTL_SECONDS });
  return { ok: true };
}

export interface Challenge {
  id: string; secret: string; channel: CodeChannel;
  /** The phone (SMS) or the email address the code went to. */
  phone: string; purpose: SmsPurpose; userId: string | null; createdAt: string; expiresAt: string;
}

/** "+251 91 *** **44" or "ab•••@gmail.com". */
export const maskTarget = (ch: Pick<Challenge, "channel" | "phone">) => (ch.channel === "email" ? maskEmail(ch.phone) : maskPhone(ch.phone));

/** The code waiting in this browser, or null. */
export async function readChallenge(): Promise<Challenge | null> {
  const raw = (await cookies()).get(SMS_COOKIE)?.value ?? "";
  const m = /^([0-9a-f-]{36})\.([A-Za-z0-9_-]{43})$/.exec(raw);
  if (!m) return null;
  const { data } = await getSupabaseAdmin().rpc("sms_code_get", { p_id: m[1], p_secret_hash: sha256Hex(m[2]) });
  const v = data as { phone: string | null; email: string | null; channel?: CodeChannel; purpose: SmsPurpose; user_id: string | null; created_at: string; expires_at: string; verified: boolean } | null;
  if (!v || v.verified) return null;
  const channel: CodeChannel = v.channel === "email" ? "email" : "sms";
  return { id: m[1], secret: m[2], channel, phone: (channel === "email" ? v.email : v.phone) ?? "", purpose: v.purpose, userId: v.user_id, createdAt: v.created_at, expiresAt: v.expires_at };
}

export type CheckResult =
  | { status: "ok"; userId: string | null; phone: string; purpose: SmsPurpose; channel: CodeChannel }
  | { status: "wrong"; triesLeft: number }
  | { status: "expired" | "locked" | "invalid" };

export async function checkSmsCode(ch: Challenge, code: string): Promise<CheckResult> {
  const { data, error } = await getSupabaseAdmin().rpc("sms_code_check", { p_id: ch.id, p_secret_hash: sha256Hex(ch.secret), p_code_hash: codeHash(ch.secret, code) });
  if (error || !data) return { status: "invalid" };
  const v = data as { status: string; tries_left?: number; user_id?: string | null; phone?: string; purpose?: SmsPurpose };
  if (v.status === "ok") {
    // 0192: a right code sent to an email proves the account owns it (sign-up, reset, sign-in, staff codes).
    // Contact emails of phone accounts ("verify") are recorded by the email check itself (it reports "taken").
    const purpose = v.purpose ?? ch.purpose;
    if (ch.channel === "email" && v.user_id && purpose !== "verify") await markEmailVerified(v.user_id, ch.phone);
    return { status: "ok", userId: v.user_id ?? null, phone: v.phone ?? ch.phone, purpose, channel: ch.channel };
  }
  if (v.status === "wrong") return { status: "wrong", triesLeft: Number(v.tries_left ?? 0) };
  return { status: v.status === "expired" || v.status === "locked" ? v.status : "invalid" };
}

export async function clearChallenge() {
  (await cookies()).delete(SMS_COOKIE);
}

/** This browser was remembered for this account (and is still within 30 days). */
export async function deviceTrusted(userId: string): Promise<boolean> {
  const token = (await cookies()).get(DEVICE_COOKIE)?.value ?? "";
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return false;
  const { data } = await getSupabaseAdmin().rpc("sms_device_trusted", { p_user_id: userId, p_token_hash: sha256Hex(token) });
  return data === true;
}

export async function trustThisDevice(userId: string) {
  const jar = await cookies();
  let token = jar.get(DEVICE_COOKIE)?.value ?? "";
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) token = randomBytes(32).toString("base64url");
  const { error } = await getSupabaseAdmin().rpc("sms_trust_device", { p_user_id: userId, p_token_hash: sha256Hex(token) });
  if (!error) jar.set(DEVICE_COOKIE, token, { httpOnly: true, secure: secure(), sameSite: "lax", path: "/", maxAge: DEVICE_DAYS * 86400 });
}

/** Seconds until "Send a new code" may be used for this challenge. */
export const resendWaitSeconds = (createdAt: string) =>
  Math.max(0, RESEND_AFTER_SECONDS - Math.floor((Date.now() - Date.parse(createdAt)) / 1000));

/** After a right reset code: this browser may set the account's new password for 15 minutes (checked again in the database). */
export const RESET_COOKIE = "abiye_reset";

export async function rememberResetCode(ch: Challenge) {
  (await cookies()).set(RESET_COOKIE, `${ch.id}.${ch.secret}`, { httpOnly: true, secure: secure(), sameSite: "lax", path: "/", maxAge: 900 });
}

/** True when this browser entered a right reset code for this account in the last 15 minutes. */
export async function resetCodeValid(userId: string): Promise<boolean> {
  const raw = (await cookies()).get(RESET_COOKIE)?.value ?? "";
  const m = /^([0-9a-f-]{36})\.([A-Za-z0-9_-]{43})$/.exec(raw);
  if (!m) return false;
  const { data } = await getSupabaseAdmin().rpc("code_reset_ok", { p_id: m[1], p_secret_hash: sha256Hex(m[2]), p_user_id: userId });
  return data === true;
}

export async function clearResetCode() {
  (await cookies()).delete(RESET_COOKIE);
}

export interface CodeAccount {
  userId: string; kind: "customer" | "app"; login: string; email: string | null; phone: string | null; confirmed: boolean; active: boolean;
}

/** The customer / courier / shop account for this email or phone (null = none). Server only, after validation + rate limit. */
export async function codeAccountFor(q: { email?: string | null; phone?: string | null }): Promise<CodeAccount | null> {
  const { data, error } = await getSupabaseAdmin().rpc("code_account_for", { p_email: (q.email ?? null) as string, p_phone: (q.phone ?? null) as string });
  if (error || !data) return null;
  const v = data as { user_id: string; kind: string; login: string; email: string | null; phone: string | null; confirmed: boolean; active: boolean };
  return { userId: v.user_id, kind: v.kind === "app" ? "app" : "customer", login: v.login, email: v.email, phone: v.phone, confirmed: !!v.confirmed, active: !!v.active };
}

/**
 * Send a code to the account: by SMS when SMS codes are on for its number (and `preferSms`), otherwise by email when it has
 * a real email address. Null when neither is possible (phone-only account and SMS not connected yet).
 */
export async function sendCodeToAccount(acc: CodeAccount, purpose: SmsPurpose, preferSms: boolean): Promise<(SendResult & { channel: CodeChannel }) | null> {
  const gate = acc.phone ? await smsGate(acc.phone) : null;
  if (gate && acc.phone && (preferSms || !acc.email)) {
    return { ...(await sendCode({ channel: "sms", target: acc.phone, purpose, userId: acc.userId, gate })), channel: "sms" };
  }
  if (acc.email) return { ...(await sendCode({ channel: "email", target: acc.email, purpose, userId: acc.userId })), channel: "email" };
  return null;
}
