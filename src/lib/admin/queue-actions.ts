"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin, requirePermission } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { dbError, fail, ok, type ActionResult } from "./result";

/** Queue members: "Available for tickets" on / off. On = also on duty; waiting tickets are given out now. */
export async function setMyTicketAvailability(on: boolean): Promise<ActionResult> {
  await requireAdmin();
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("staff_set_ticket_available", { p_on: on });
  if (error) return dbError(error);
  revalidatePath("/admin", "layout");
  const assigned = Number((data as { assigned?: number } | null)?.assigned ?? 0);
  return ok(on
    ? (assigned > 0 ? `Available for tickets — ${assigned} waiting ticket(s) given to you.` : "Available for tickets — new tickets of your queue come to you.")
    : "Not available — no new tickets are given to you. Your open tickets stay with you.");
}

/** Super Admin (queue.manage): add / remove someone from the L1 / L2 / L3 queue. */
export async function setQueueMember(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requirePermission("queue.manage");
  const parsed = z.object({ profileId: z.guid(), level: z.coerce.number().int().min(1).max(3), member: z.enum(["true", "false"]) })
    .safeParse({ profileId: fd.get("profileId"), level: fd.get("level"), member: fd.get("member") });
  if (!parsed.success) return fail("Invalid request.");
  const d = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("admin_queue_member_set", { p_profile: d.profileId, p_level: d.level, p_member: d.member === "true" });
  if (error) return dbError(error);
  revalidatePath("/admin/queues", "layout");
  return ok(d.member === "true" ? `Added to L${d.level}.` : `Removed from L${d.level}.`);
}

export type AssignedTicket = { id: string; number: string; subject: string; level: number; at: string; kind?: "assigned" | "message" } | null;

/** The newest open ticket assigned to me (the admin portal checks it every 15 s to ring). */
export async function myLatestAssignedTicket(): Promise<AssignedTicket> {
  await requireAdmin();
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("my_ticket_queue");
  if (error) return null;
  return ((data ?? {}) as { latest?: AssignedTicket }).latest ?? null;
}

/** Super Admin (queue.manage): which priority (P1–P4) a topic + "how bad" gets. */
export async function setPriorityRule(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requirePermission("queue.manage");
  const parsed = z.object({
    scope: z.enum(["support", "internal"]), category: z.string().regex(/^[a-z_]{2,30}$/),
    impact: z.enum(["critical", "high", "other", "info"]), priority: z.coerce.number().int().min(1).max(4),
  }).safeParse({ scope: fd.get("scope"), category: fd.get("category"), impact: fd.get("impact"), priority: fd.get("priority") });
  if (!parsed.success) return fail("Invalid request.");
  const d = parsed.data;
  const { error } = await (await createSupabaseServerClient()).rpc("admin_set_priority_rule", { p_scope: d.scope, p_category: d.category, p_impact: d.impact, p_priority: d.priority });
  if (error) return dbError(error);
  revalidatePath("/admin/queues/priorities");
  return ok(`Saved: P${d.priority}.`);
}
