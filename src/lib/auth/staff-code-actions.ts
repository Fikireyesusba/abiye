"use server";
import { redirect } from "next/navigation";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { recordSecurityEvent } from "@/lib/security/events";
import { clientIpKey, rateLimitAll } from "@/lib/security/rate-limit";
import { RESEND_AFTER_SECONDS, checkSmsCode, clearChallenge } from "@/lib/sms/service";
import { sessionIds } from "./app-second-step";
import { getMfaState } from "./mfa";
import { safeAdminRedirect } from "./safe-redirect";
import { sendStaffCode, waitingStaffCode } from "./staff-code";

export type StaffCodeState = { error?: string };

const ERR: Record<string, string> = {
  rateLimited: "Too many codes. Please wait a few minutes and try again.",
  smsSend: "The code could not be sent. Please try again in a moment.",
};

const mfaPage = (next: FormDataEntryValue | null) => `/admin/mfa?next=${encodeURIComponent(safeAdminRedirect(next))}`;

/** Signed in with the password as office staff, emailed code not entered yet. */
async function pending() {
  const state = await getMfaState();
  if (!state.userId) redirect("/admin/login");
  if (!state.needsEmailCode) redirect("/admin/mfa");
  const supabase = await createSupabaseServerClient();
  const ids = await sessionIds(supabase);
  if (!ids) redirect("/admin/login");
  return { supabase, ids };
}

/** The 6-digit code from the email. 5 tries per code; then the authenticator step. */
export async function verifyStaffCode(_prev: StaffCodeState, fd: FormData): Promise<StaffCodeState> {
  const { ids } = await pending();
  const code = String(fd.get("code") ?? "").replace(/\D/g, "");
  if (!/^\d{6}$/.test(code)) return { error: "Enter the 6-digit code from the email." };
  const ip = await clientIpKey();
  if (!(await rateLimitAll([[`staff-code:ip:${ip}`, 60, 900], [`staff-code:user:${ids.userId}`, 15, 900]]))) return { error: ERR.rateLimited };
  const ch = await waitingStaffCode(ids.userId);
  if (!ch) return { error: "This code has expired. Send a new code." };
  const r = await checkSmsCode(ch, code);
  if (r.status === "wrong") {
    await recordSecurityEvent("admin_mfa_failed", { userId: ids.userId, email: ids.email, metadata: { method: "email_code" } });
    return { error: `That code is not right. ${r.triesLeft} ${r.triesLeft === 1 ? "try" : "tries"} left.` };
  }
  if (r.status === "locked") return { error: "Too many wrong codes. Send a new code." };
  if (r.status !== "ok" || r.userId !== ids.userId) return { error: "This code has expired. Send a new code." };
  await clearChallenge();
  // The secret key only after a right code for this person's own session.
  const { data: ok, error } = await getSupabaseAdmin().rpc("staff_code_verify", { p_user_id: ids.userId, p_session_id: ids.sessionId });
  if (error || ok !== true) {
    console.error("[staff-code] session verify failed:", error?.code ?? "refused");
    return { error: "Could not sign in right now. Please try again." };
  }
  redirect(mfaPage(fd.get("next")));
}

/** A (new) code: after a minute; the database also limits codes per address (10 in 10 minutes, 40 a day). */
export async function resendStaffCode(_prev: StaffCodeState, fd: FormData): Promise<StaffCodeState> {
  const { supabase, ids } = await pending();
  const ip = await clientIpKey();
  if (!(await rateLimitAll([[`staff-code-send:ip:${ip}`, 60, 3600], [`staff-code-send:user:${ids.userId}`, 10, 3600]]))) return { error: ERR.rateLimited };
  const ch = await waitingStaffCode(ids.userId);
  if (ch && Date.now() - Date.parse(ch.createdAt) < RESEND_AFTER_SECONDS * 1000) return { error: "Please wait a minute before asking for a new code." };
  const sent = await sendStaffCode(supabase);
  if (!sent) return { error: "This account has no email address. Please contact the technical team." };
  if (!sent.ok) return { error: ERR[sent.error] ?? ERR.smsSend };
  redirect(`${mfaPage(fd.get("next"))}&sent=1`);
}
