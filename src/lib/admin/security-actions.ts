"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/lib/auth/guards";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { dbError, fail, formObject, ok, type ActionResult } from "./result";

const BAN = "876000h";

/** Super Admin: block an email everywhere (sign-up, sign-in, ordering). An existing customer account is deactivated and banned. */
export async function blockEmail(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requirePermission("security.manage");
  const parsed = z.object({ email: z.email().max(254), reason: z.string().trim().min(2).max(500) })
    .safeParse({ ...formObject(fd), email: String(fd.get("email") ?? "").trim().toLowerCase() });
  if (!parsed.success) return fail("Enter the email and a reason.");
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_block_email", { p_email: parsed.data.email, p_reason: parsed.data.reason });
  if (error) return error.message === "cannot_manage_staff" ? fail("That is a staff account — remove its access under Staff instead.") : dbError(error);
  const userId = (data as { user_id: string | null }).user_id;
  if (userId) {
    const { error: banError } = await getSupabaseAdmin().auth.admin.updateUserById(userId, { ban_duration: BAN });
    if (banError) console.error("[security] ban failed:", banError.code ?? banError.status);
  }
  revalidatePath("/admin/security");
  return ok(userId ? `Blocked ${parsed.data.email}. The account was deactivated and cannot sign in.` : `Blocked ${parsed.data.email}. It cannot be used to sign up or sign in.`);
}

export async function unblockEmail(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requirePermission("security.manage");
  const email = String(fd.get("email") ?? "").trim().toLowerCase();
  if (!z.email().safeParse(email).success) return fail("Invalid request.");
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_unblock_email", { p_email: email });
  if (error) return dbError(error);
  const userId = (data as { reactivated_user_id: string | null }).reactivated_user_id;
  if (userId) await getSupabaseAdmin().auth.admin.updateUserById(userId, { ban_duration: "none" });
  revalidatePath("/admin/security");
  return ok(userId ? `Unblocked ${email} and reactivated the account.` : `Unblocked ${email}.`);
}

/** Unlock an account locked after 3 wrong passwords (recorded in the activity log). */
export async function unlockAccount(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requirePermission("security.manage");
  const email = String(fd.get("email") ?? "").trim().toLowerCase();
  if (email.length < 3 || email.length > 254) return fail("Invalid request.");
  const { error } = await (await createSupabaseServerClient()).rpc("admin_unlock_account", { p_email: email });
  if (error) return dbError(error);
  revalidatePath("/admin/security");
  return ok(`Unlocked ${email}. They can sign in again.`);
}

/**
 * Super Admin: clear ONE alert ("mark as reviewed") — never in bulk; each is checked on its own.
 * It disappears from the lists and the red badge and comes back only on new activity.
 */
export async function markSecurityReviewed(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requirePermission("security.manage");
  const type = fd.get("type") === "customer" ? "customer" : fd.get("type") === "email" ? "email" : null;
  if (!type) return fail("Invalid request.");
  const note = String(fd.get("note") ?? "").trim().slice(0, 500) || undefined;
  const supabase = await createSupabaseServerClient();
  const one = String(fd.get("subject") ?? "").trim();
  const valid = type === "email" ? z.email().max(254).safeParse(one.toLowerCase()).success : z.guid().safeParse(one).success;
  if (!valid) return fail("Invalid request.");
  const { data, error } = await supabase.rpc("admin_mark_security_reviewed", { p_type: type, p_subjects: [one], p_note: note });
  if (error) return dbError(error);
  revalidatePath("/admin", "layout"); // red badge
  const n = Number(data ?? 0);
  return ok(`${n} alert${n === 1 ? "" : "s"} cleared. ${n === 1 ? "It" : "They"} will show again only if something new happens.`);
}

/** Super Admin: remove one entry (or all) from the "Recently reviewed" list. The review itself stays, so the alert does not return. */
export async function clearReviewedList(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requirePermission("security.manage");
  const type = fd.get("type") === "email" ? "email" : fd.get("type") === "customer" ? "customer" : null;
  const subject = String(fd.get("subject") ?? "").trim().slice(0, 320);
  if (fd.get("all") !== "1" && (!type || !subject)) return fail("Invalid request.");
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_clear_reviewed_list", fd.get("all") === "1" ? {} : { p_type: type!, p_subject: subject });
  if (error) return dbError(error);
  revalidatePath("/admin/security");
  return ok(fd.get("all") === "1" ? `Cleared ${data} from the list.` : "Removed from the list.");
}
