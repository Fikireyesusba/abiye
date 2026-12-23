"use server";
import { redirect } from "next/navigation";
import { biometricRole } from "./mfa";
import { safeAdminRedirect } from "./safe-redirect";
import { finishAppSecondStep, sessionIds } from "./app-second-step";
import { recordSecurityEvent } from "@/lib/security/events";
import { clientIpKey, rateLimitAll } from "@/lib/security/rate-limit";
import {
  RESEND_AFTER_SECONDS, checkSmsCode, clearChallenge, codeAccountFor, readChallenge, sendCodeToAccount, trustThisDevice,
} from "@/lib/sms/service";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type AppCodeState = { error?: string; ok?: string };

const ERR: Record<string, string> = {
  rateLimited: "Too many codes. Please wait a few minutes and try again.",
  smsDailyLimit: "We cannot send more codes today. Please contact Abiye.",
  smsOff: "Codes cannot be sent right now. Please try again later.",
  smsSend: "The code could not be sent. Please try again in a moment.",
};

/** Signed in with the password, a courier / shop user, second step not done yet. */
async function pending() {
  const supabase = await createSupabaseServerClient();
  const ids = await sessionIds(supabase);
  if (!ids) redirect("/admin/login");
  const { data } = await supabase.rpc("my_staff_status");
  const st = data as { staff?: boolean; role?: string | null } | null;
  if (!st?.staff || !biometricRole(st.role)) redirect("/admin/mfa");
  return { supabase, ids };
}

/** The 6-digit code from the SMS / email. 5 tries per code. */
export async function verifyAppCode(_prev: AppCodeState, fd: FormData): Promise<AppCodeState> {
  const { supabase, ids } = await pending();
  const code = String(fd.get("code") ?? "").replace(/\D/g, "");
  if (!/^\d{6}$/.test(code)) return { error: "Enter the 6-digit code." };
  const ip = await clientIpKey();
  if (!(await rateLimitAll([[`app-code:ip:${ip}`, 30, 900], [`app-code:user:${ids.userId}`, 15, 900]]))) return { error: ERR.rateLimited };
  const ch = await readChallenge();
  if (!ch || ch.purpose !== "device" || ch.userId !== ids.userId) return { error: "This code has expired. Send a new code." };
  const r = await checkSmsCode(ch, code);
  if (r.status === "wrong") {
    await recordSecurityEvent("admin_mfa_failed", { userId: ids.userId, email: ids.email, metadata: { method: "code" } });
    return { error: `That code is not right. ${r.triesLeft} ${r.triesLeft === 1 ? "try" : "tries"} left.` };
  }
  if (r.status === "locked") return { error: "Too many wrong codes. Send a new code." };
  if (r.status !== "ok") return { error: "This code has expired. Send a new code." };
  await clearChallenge();
  if (fd.get("remember") === "on") await trustThisDevice(ids.userId);
  return finishAppSecondStep(supabase, "code", safeAdminRedirect(fd.get("next")));
}

/** A (new) code: after a minute; the database also limits codes per address, network and day. */
export async function sendAppCode(_prev: AppCodeState, _fd: FormData): Promise<AppCodeState> {
  const { ids } = await pending();
  const ip = await clientIpKey();
  if (!(await rateLimitAll([[`app-code-send:ip:${ip}`, 10, 3600], [`app-code-send:user:${ids.userId}`, 6, 3600]]))) return { error: ERR.rateLimited };
  const ch = await readChallenge();
  if (ch && ch.purpose === "device" && ch.userId === ids.userId && Date.now() - Date.parse(ch.createdAt) < RESEND_AFTER_SECONDS * 1000) {
    return { error: "Please wait a minute before asking for a new code." };
  }
  const acc = ids.email ? await codeAccountFor({ email: ids.email }) : null;
  const sent = acc?.kind === "app" ? await sendCodeToAccount(acc, "device", true) : null;
  if (!sent) return { error: "No phone or email to send a code to. Please contact Abiye." };
  if (!sent.ok) return { error: ERR[sent.error] ?? ERR.smsSend };
  redirect(`/admin/mfa?next=${encodeURIComponent(safeAdminRedirect(_fd.get("next")))}&sent=1`);
}
