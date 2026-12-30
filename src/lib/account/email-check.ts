import "server-only";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

/** 0192: what the signed-in person still has to do before using an app. */
export interface EmailCheck {
  /** Phone account: they type a contact email first. */
  phoneAccount: boolean;
  /** The address to verify (sign-in email, or the phone account's contact email if it has one). */
  email: string | null;
}

/**
 * Null = nothing to do (verified, not signed in, or the 0192 database update is not in yet — never lock people out
 * because of a missing update).
 */
export async function getEmailCheck(): Promise<EmailCheck | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("email_verification_status");
  if (error || !data) return null;
  const v = data as { verified?: boolean; phone_account?: boolean; email?: string | null };
  if (v.verified) return null;
  return { phoneAccount: !!v.phone_account, email: v.email ?? null };
}

/**
 * Record that this account owns this address (after a right emailed code or a followed email link). Server only;
 * the callers have proved it. Returns "taken" when a phone account's contact email belongs to another account.
 */
export async function markEmailVerified(userId: string, email: string): Promise<"ok" | "ignored" | "taken" | "error"> {
  const { data, error } = await getSupabaseAdmin().rpc("email_mark_verified", { p_user_id: userId, p_email: email });
  if (error) return /email_taken/.test(error.message) ? "taken" : "error";
  return data ? "ok" : "ignored";
}
