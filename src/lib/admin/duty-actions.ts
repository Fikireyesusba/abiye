"use server";
import { revalidatePath } from "next/cache";
import { requireAdmin, requirePermission } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { dbError, fail, ok, type ActionResult } from "./result";

/** Any employee: go on / off duty. On duty = paid orders and support tickets can be given to you automatically. */
export async function setMyDuty(on: boolean): Promise<ActionResult> {
  await requireAdmin();
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("staff_set_duty", { p_on: on });
  if (error) return dbError(error);
  revalidatePath("/admin", "layout");
  const assigned = Number((data as { assigned?: number } | null)?.assigned ?? 0);
  return ok(on ? (assigned > 0 ? `You are on duty — ${assigned} waiting item(s) given to you.` : "You are on duty — new orders can be given to you.") : "You are off duty — no new work (orders or tickets) is given to you.");
}

/** Duty board (permission staff.duty_manage): switch an employee or a courier on / off duty. */
export async function setPersonDuty(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  // App users holders: couriers only (the database refuses internal staff).
  await requirePermission("staff.duty_manage", "app_users.manage");
  const userId = String(fd.get("userId") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(userId)) return fail("Invalid request.");
  const on = fd.get("on") === "true";
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_set_duty", { p_user_id: userId, p_on: on });
  if (error) return dbError(error);
  revalidatePath("/admin/duty");
  revalidatePath("/admin", "layout");
  const assigned = Number((data as { assigned?: number } | null)?.assigned ?? 0);
  return ok(on ? `Now on duty${assigned ? ` — ${assigned} waiting item(s) given to them` : ""}.` : "Now off duty.");
}
