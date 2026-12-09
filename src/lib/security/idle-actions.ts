"use server";
import { cookies } from "next/headers";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ACTIVE_COOKIE, SESSION_COOKIE } from "./idle";

/** Sign out after inactivity (called by the browser timer). */
export async function idleSignOut(): Promise<void> {
  const supabase = await createSupabaseServerClient();
  // Staff who are signed out for inactivity are no longer online: off duty (customers: nothing happens).
  await supabase.rpc("staff_set_duty", { p_on: false }).then(() => undefined, () => undefined);
  await supabase.auth.signOut({ scope: "local" });
  const jar = await cookies();
  jar.delete(ACTIVE_COOKIE);
  jar.delete(SESSION_COOKIE);
}

/** Admin portal activity (sent at most every few minutes while someone is working): keeps them on duty. */
export async function staffHeartbeat(): Promise<void> {
  const { requireAdmin } = await import("@/lib/auth/guards");
  await requireAdmin();
  const supabase = await createSupabaseServerClient();
  await supabase.rpc("staff_heartbeat").then(() => undefined, () => undefined);
}

