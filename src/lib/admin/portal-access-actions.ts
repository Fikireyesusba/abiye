"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireEdit } from "@/lib/auth/guards";
import { dbError, fail, ok, type ActionResult } from "@/lib/admin/result";
import { rateLimitAll } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/** Portal sign-ins (0180): Super Admin / Engineering set, unlock and remove HR and Service portal passwords. */
const input = z.object({ profile: z.guid(), portal: z.enum(["hr", "service"]) });
const LABEL = { hr: "HR portal", service: "Service portal" } as const;

export async function setPortalPassword(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requireEdit("portal_access.manage");
  const v = input.safeParse({ profile: fd.get("profile"), portal: fd.get("portal") });
  if (!v.success) return fail("Invalid request.");
  if (!(await rateLimitAll([[`portal:set:${ctx.userId}`, 60, 3600]]))) return fail("Too many changes. Please wait a while.");
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("portal_set_password", { p_profile: v.data.profile, p_portal: v.data.portal });
  if (error) return error.details === "own password" ? fail("Ask another Super Admin or Engineering to set your own portal password.") : dbError(error);
  revalidatePath("/admin/portal-access");
  return ok(`New ${LABEL[v.data.portal]} password: ${data} — give it to the person now (it is shown only once).`);
}

export async function unlockPortal(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("portal_access.manage");
  const v = input.safeParse({ profile: fd.get("profile"), portal: fd.get("portal") });
  if (!v.success) return fail("Invalid request.");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("portal_unlock", { p_profile: v.data.profile, p_portal: v.data.portal });
  if (error) return dbError(error);
  revalidatePath("/admin/portal-access");
  return ok(`${LABEL[v.data.portal]} sign-in unlocked — the same password works again.`);
}

export async function removePortal(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("portal_access.manage");
  const v = input.safeParse({ profile: fd.get("profile"), portal: fd.get("portal") });
  if (!v.success) return fail("Invalid request.");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("portal_remove", { p_profile: v.data.profile, p_portal: v.data.portal });
  if (error) return dbError(error);
  revalidatePath("/admin/portal-access");
  return ok(`${LABEL[v.data.portal]} sign-in removed.`);
}
