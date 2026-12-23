import "server-only";
import { cookies } from "next/headers";
import type { createSupabaseServerClient } from "@/lib/supabase/server";
import { PUSH_CLAIM_COOKIE } from "./session-cookies";

/**
 * One device/browser per account: a completed sign-in ends every OTHER session
 * of the account of the same kind (0176): an HR portal sign-in (HR password) ends only other HR sessions, any other
 * sign-in ends every other session except HR ones. The database then refuses the old tokens (private.session_alive)
 * and the proxy sends that browser to the login page with "signed in on another device".
 */
export async function endOtherSessions(supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>, opts: { customer?: boolean } = {}) {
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
