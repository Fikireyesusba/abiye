"use server";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { dbError, ok, type ActionResult } from "./result";

/** Any employee: go on / off duty. On duty = paid orders and support tickets can be given to you automatically. */
export async function setMyDuty(on: boolean): Promise<ActionResult> {
  await requireAdmin();
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("staff_set_duty", { p_on: on });
  if (error) return dbError(error);
  revalidatePath("/admin", "layout");
  const assigned = Number((data as { assigned?: number } | null)?.assigned ?? 0);
  return ok(on ? (assigned > 0 ? `You are on duty — ${assigned} waiting item(s) given to you.` : "You are on duty — new orders and tickets can be given to you.") : "You are off duty — no new work is given to you.");
}
