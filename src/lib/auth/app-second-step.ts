import "server-only";
import { redirect } from "next/navigation";
import { recordSecurityEvent } from "@/lib/security/events";
import { endOtherSessions } from "@/lib/security/single-session";
import { codeAccountFor, deviceTrusted, readChallenge, sendCodeToAccount } from "@/lib/sms/service";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import type { createSupabaseServerClient } from "@/lib/supabase/server";

type Client = Awaited<ReturnType<typeof createSupabaseServerClient>>;

/**
 * Couriers and shop users (0181): no authenticator app. After the password, a phone remembered in the last 30 days
 * goes straight in; a new phone gets a 6-digit code (SMS when SMS codes are on for the number, otherwise by email).
 */
export async function sessionIds(supabase: Client): Promise<{ userId: string; sessionId: string; email: string | null } | null> {
  const { data } = await supabase.auth.getClaims();
  const c = data?.claims;
  if (typeof c?.sub !== "string" || typeof c.session_id !== "string") return null;
  return { userId: c.sub, sessionId: c.session_id, email: typeof c.email === "string" ? c.email : null };
}

/** Mark this session as verified (database: couriers / shop users only), then the same steps as after the second step. */
export async function finishAppSecondStep(supabase: Client, how: "code" | "device", next: string): Promise<never> {
  const ids = await sessionIds(supabase);
  if (!ids) redirect("/admin/login");
  const { data: ok, error } = await getSupabaseAdmin().rpc("app_session_verify", { p_user_id: ids.userId, p_session_id: ids.sessionId, p_how: how });
  if (error || ok !== true) {
    console.error("[app-sign-in] session verify failed:", error?.code ?? "refused");
    redirect("/admin/login");
  }
  await recordSecurityEvent("admin_login_success", { userId: ids.userId, email: ids.email, metadata: { method: how === "device" ? "remembered_phone" : "code" } });
  await endOtherSessions(supabase); // only after the second step, as with the authenticator
  redirect(next);
}

/** Right after the password (secret key only after the password was right and the account is a courier / shop user). */
export async function startAppSecondStep(supabase: Client, next: string): Promise<never> {
  const ids = await sessionIds(supabase);
  if (!ids) redirect("/admin/login");
  if (await deviceTrusted(ids.userId)) await finishAppSecondStep(supabase, "device", next);
  const waiting = await readChallenge();
  // A code sent a moment ago for this account is still good: no second code.
  if (!(waiting && waiting.purpose === "device" && waiting.userId === ids.userId)) {
    const acc = ids.email ? await codeAccountFor({ email: ids.email }) : null;
    if (acc?.kind === "app") await sendCodeToAccount(acc, "device", true); // failures: the page offers "Send a code"
  }
  redirect(`/admin/mfa?next=${encodeURIComponent(next)}`);
}
