import "server-only";
import { redirect } from "next/navigation";
import { recordSecurityEvent } from "@/lib/security/events";
import { endOtherSessions } from "@/lib/security/single-session";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import type { createSupabaseServerClient } from "@/lib/supabase/server";

type Client = Awaited<ReturnType<typeof createSupabaseServerClient>>;

/**
 * Couriers and shop users: no authenticator app and no code — email or phone number + password (or fingerprint / face).
 * The session is marked as verified right after the password (private.app_verified_sessions, 0181).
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
  await recordSecurityEvent("admin_login_success", { userId: ids.userId, email: ids.email, metadata: { method: how === "device" ? "password" : "code" } }); // "device" = password only (the database column keeps its 0181 values)
  await endOtherSessions(supabase); // only after the second step, as with the authenticator
  redirect(next);
}
