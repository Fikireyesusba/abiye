import "server-only";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { clientIpKey, rateLimit } from "./rate-limit";
import { telegramSoon } from "@/lib/telegram/dispatch";

/**
 * Three wrong passwords in a row (within 24 hours) lock the sign-in name, for every kind of account, for a while:
 * 15 minutes, then 1 hour, then 24 hours (0187), so nobody can lock someone else out for good.
 * One network counts toward locks for at most 10 wrong passwords an hour, so it can't lock many accounts.
 * The database keeps the count (login_lockouts) and sends the 🔒 alert to the security Telegram group.
 * Unlocked at once by the password-reset email link or by staff (Admin → Security → Locked accounts).
 * These checks run on the server only, after validation and rate limiting.
 */
export const LOCKED_MESSAGE = "Too many wrong passwords. This account is locked for a while: try again later, or use “Forgot password” to set a new one now.";

/** Is this sign-in name locked? (Fails open only if the check itself is unavailable, e.g. before the database update.) */
export async function isLoginLocked(email: string): Promise<boolean> {
  const { data, error } = await getSupabaseAdmin().rpc("login_is_locked", { p_email: email });
  if (error) return false;
  return data === true;
}

/** A wrong password (only real "wrong email or password" answers count). Returns true when this one locked the account. */
export async function recordLoginFailure(email: string, where: string, error: { code?: string; status?: number } | null): Promise<boolean> {
  if (!error) return false;
  const wrongPassword = error.code === "invalid_credentials" || (!error.code && error.status === 400);
  if (!wrongPassword) return false;
  // One network can lock only a few accounts (the sign-in rate limits still slow its guesses down).
  if (!(await rateLimit(`login-fail:net:${await clientIpKey()}`, 10, 3600))) return false;
  const { data, error: dbErr } = await getSupabaseAdmin().rpc("login_record_failure", { p_email: email, p_where: where });
  if (dbErr) {
    console.error("[login-lock] failure not recorded:", dbErr.code);
    return false;
  }
  if (data === true) telegramSoon(); // 🔒 alert to the security group
  return data === true;
}

/** The right password: the count starts again. */
export async function recordLoginSuccess(email: string): Promise<void> {
  await getSupabaseAdmin().rpc("login_record_success", { p_email: email }).then(() => undefined, () => undefined);
}
