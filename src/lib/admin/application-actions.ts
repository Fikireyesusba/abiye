"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { APPLICATION_STATUSES } from "@/lib/validation/application";
import { dbError, fail, formObject, ok, type ActionResult } from "./result";

/** Set an application's status (contacted / approved / rejected …) and an internal note. The database checks the kind (shop → partners.manage, courier → couriers.manage). */
export async function reviewApplication(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requirePermission("partners.manage", "couriers.manage");
  const v = z.object({ id: z.guid(), status: z.enum(APPLICATION_STATUSES), note: z.string().trim().max(1000).optional() }).safeParse(formObject(fd));
  if (!v.success) return fail("Invalid request.");
  const { error } = await (await createSupabaseServerClient()).rpc("admin_review_application", { p_id: v.data.id, p_status: v.data.status, p_note: v.data.note || undefined });
  if (error) return dbError(error);
  revalidatePath("/admin/applications");
  return ok("Saved.");
}

/** Delete an application (e.g. spam, or the applicant asked to be removed). */
export async function deleteApplication(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requirePermission("partners.manage", "couriers.manage");
  const v = z.object({ id: z.guid() }).safeParse(formObject(fd));
  if (!v.success) return fail("Invalid request.");
  const { error } = await (await createSupabaseServerClient()).rpc("admin_delete_application", { p_id: v.data.id });
  if (error) return dbError(error);
  revalidatePath("/admin/applications");
  return ok("Deleted.");
}
