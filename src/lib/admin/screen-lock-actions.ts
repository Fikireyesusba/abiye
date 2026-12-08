"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getAdminContext, requireAdmin } from "@/lib/auth/guards";
import { ACTIVE_COOKIE, SESSION_COOKIE } from "@/lib/security/idle";
import { rateLimit } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { dbError, fail, ok, type ActionResult } from "./result";

const PIN = /^[0-9]{4,6}$/;

/** My account: set or change the screen-lock PIN. */
export async function saveLockPin(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requireAdmin();
  const pin = String(fd.get("pin") ?? "");
  if (!PIN.test(pin)) return fail("Use 4 to 6 digits.");
  if (pin !== String(fd.get("confirm") ?? "")) return fail("The two PINs do not match.");
  if (!(await rateLimit(`lockpin:set:${ctx.userId}`, 10, 900))) return fail("Too many tries. Please wait 15 minutes.");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("staff_set_lock_pin", { p_pin: pin });
  if (error) return dbError(error);
  return ok(ctx.hasLockPin ? "PIN changed." : "PIN saved — you can now lock your screen with the lock button at the top.");
}

/** Header lock button: lock this sign-in (on / off duty is not changed). */
export async function lockScreen(): Promise<void> {
  const ctx = await requireAdmin();
  if (!ctx.hasLockPin) redirect("/admin/account?pin=required#screen-lock");
  const supabase = await createSupabaseServerClient();
  await supabase.rpc("staff_lock_screen");
  redirect("/admin/locked");
}

export type UnlockState = { error?: string };

/** Locked screen: unlock with the PIN. 5 wrong PINs → off duty and signed out. */
export async function unlockScreen(_prev: UnlockState, fd: FormData): Promise<UnlockState> {
  const ctx = await getAdminContext();
  if (!ctx) redirect("/admin/login");
  if (!ctx.locked) redirect("/admin");
  const pin = String(fd.get("pin") ?? "");
  if (!PIN.test(pin)) return { error: "Enter your 4–6 digit PIN." };
  if (!(await rateLimit(`lockpin:unlock:${ctx.userId}`, 20, 900))) return { error: "Too many tries. Please wait 15 minutes." };
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("staff_unlock_screen", { p_pin: pin });
  if (error) return { error: "Could not unlock. Please try again." };
  const r = (data ?? {}) as { ok?: boolean; signed_out?: boolean; attempts_left?: number };
  if (r.ok) redirect("/admin");
  if (r.signed_out) {
    await supabase.auth.signOut({ scope: "local" });
    const jar = await cookies();
    jar.delete(ACTIVE_COOKIE);
    jar.delete(SESSION_COOKIE);
    redirect("/admin/login?reason=locked");
  }
  const left = Number(r.attempts_left ?? 0);
  return { error: `Wrong PIN. ${left} ${left === 1 ? "try" : "tries"} left before you are signed out.` };
}
