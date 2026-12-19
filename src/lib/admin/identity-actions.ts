"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireEdit } from "@/lib/auth/guards";
import { rateLimitAll } from "@/lib/security/rate-limit";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { dbError, fail, formObject, ok, type ActionResult } from "./result";

/**
 * Approve an identity check. The database is asked first (permission, still waiting); the selfie is then copied
 * with the secret key into the private profile-photos store (only after that check and the rate limit) and the
 * approval saves it as the person's profile photo.
 */
export async function approveIdentity(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requireEdit("identity.verify");
  const v = z.object({ id: z.guid(), note: z.string().trim().max(500).default("") }).safeParse(formObject(fd));
  if (!v.success) return fail("Invalid request.");
  if (!(await rateLimitAll([[`identity-review:${ctx.userId}`, 120, 3600]]))) return fail("Too many requests. Try again later.");
  const supabase = await createSupabaseServerClient();
  const { data, error: e1 } = await supabase.rpc("admin_identity_check", { p_id: v.data.id });
  if (e1) return dbError(e1);
  const c = data as { user_id: string; status: string; selfie_path: string };
  if (c.status !== "pending") return fail("This check was already decided.");
  const db = getSupabaseAdmin();
  const { data: file, error: e2 } = await db.storage.from("identity-checks").download(c.selfie_path);
  if (e2 || !file) return fail("Could not read the selfie. Please try again.");
  const photo = `${c.user_id}/${crypto.randomUUID()}.jpg`;
  const { error: e3 } = await db.storage.from("profile-photos").upload(photo, file, { contentType: "image/jpeg" });
  if (e3) return fail("Could not save the profile photo. Please try again.");
  const { error } = await supabase.rpc("admin_review_identity", { p_id: v.data.id, p_approve: true, p_note: v.data.note || undefined, p_photo_path: photo });
  if (error) {
    await db.storage.from("profile-photos").remove([photo]);
    return error.message.includes("already decided") ? fail("This check was already decided.") : dbError(error);
  }
  revalidatePath("/admin/identity", "layout");
  redirect("/admin/identity?done=approved");
}

/** Reject with a reason the person sees; they can send a new selfie and document. */
export async function rejectIdentity(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("identity.verify");
  const v = z.object({ id: z.guid(), note: z.string().trim().min(3, "Give a reason the person will see.").max(500) }).safeParse(formObject(fd));
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Invalid request.");
  const { error } = await (await createSupabaseServerClient()).rpc("admin_review_identity", { p_id: v.data.id, p_approve: false, p_note: v.data.note });
  if (error) return error.message.includes("already decided") ? fail("This check was already decided.") : dbError(error);
  revalidatePath("/admin/identity", "layout");
  redirect("/admin/identity?done=rejected");
}

/** Ask a verified person to verify again (e.g. their document expired), with 0–30 days to do it. */
export async function requireIdentityAgain(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("identity.verify");
  const v = z.object({ userId: z.guid(), days: z.coerce.number().int().min(0).max(30), reason: z.string().trim().min(3, "Give a reason.").max(300) }).safeParse(formObject(fd));
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Invalid request.");
  const { error } = await (await createSupabaseServerClient()).rpc("admin_require_identity_again", { p_user: v.data.userId, p_days: v.data.days, p_reason: v.data.reason });
  if (error) return dbError(error);
  revalidatePath("/admin", "layout");
  return ok(v.data.days === 0 ? "Asked again — blocked until a new check is approved." : `Asked again — ${v.data.days} days to verify.`);
}

/** Switch the requirement on or off for everyone (settings.manage). */
export async function setIdentityRequired(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("settings.manage");
  const on = fd.get("on") === "true";
  const { error } = await (await createSupabaseServerClient()).rpc("admin_set_identity_required", { p_on: on });
  if (error) return dbError(error);
  revalidatePath("/", "layout");
  return ok(on ? "Identity checks are required again." : "Identity checks are switched off: nobody is blocked.");
}
