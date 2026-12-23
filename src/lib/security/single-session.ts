import "server-only";
import { cookies, headers } from "next/headers";
import { surfaceForHost } from "./hosts";
import type { createSupabaseServerClient } from "@/lib/supabase/server";
import { PUSH_CLAIM_COOKIE } from "./session-cookies";

/**
 * One device/browser per account: a completed sign-in ends every OTHER session
 * of the account of the same kind (0176): an HR portal sign-in (HR password) ends only other HR sessions, any other
 * sign-in ends every other session except HR ones. The database then refuses the old tokens (private.session_alive)
 * and the proxy sends that browser to the login page with "signed in on another device".
 */
export async function endOtherSessions(supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>, opts: { customer?: boolean } = {}) {
  // Service portal on its own address (0177): its sessions are their own kind, so this sign-in does not end the admin one.
  if (surfaceForHost((await headers()).get("host")) === "service") await markServiceSession(supabase);
  const { error: rpcError } = await supabase.rpc("end_my_other_sessions");
  if (rpcError) {
    // Database without 0176: Supabase's own "sign out other sessions".
    const { error } = await supabase.auth.signOut({ scope: "others" });
    if (error) console.warn(`[session] could not end other sessions: ${error.code ?? error.status ?? "unknown"}`);
  }
  // Customers: this device's phone notifications move to the account that just signed in (PushClaim).
  if (opts.customer) {
    (await cookies()).set(PUSH_CLAIM_COOKIE, "1", { path: "/", sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 600 });
  }
}

/** Record this new session as a service portal session (server only: the session id comes from Supabase's own token). */
async function markServiceSession(supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>) {
  const { data } = await supabase.auth.getClaims();
  const sid = data?.claims?.session_id, sub = data?.claims?.sub;
  if (typeof sid !== "string" || typeof sub !== "string") return;
  const { getSupabaseAdmin } = await import("@/lib/supabase/admin");
  const { error } = await getSupabaseAdmin().rpc("mark_portal_session", { p_session: sid, p_user: sub, p_portal: "service" });
  if (error) console.warn(`[session] could not mark the service portal session: ${error.code ?? "unknown"}`);
}
