"use server";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/guards";
import { recordSecurityEvent } from "@/lib/security/events";
import { rateLimitAll } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { myEmployee } from "./self";

export type HrPasswordState = { error?: string; ok?: boolean; at?: number };

/**
 * My HR portal password (0176): set from the admin portal, confirmed with the admin password. It must differ from the
 * admin password; setting it signs out whoever is in the HR portal with the old one. Checked again in set_hr_password.
 */
export async function setHrPassword(_prev: HrPasswordState, fd: FormData): Promise<HrPasswordState> {
  const ctx = await requireAdmin();
  if (ctx.hrSession || !(ctx.permissions.has("hr.manage") || (await myEmployee()))) return { error: "Only employees can set an HR password." };
  const current = String(fd.get("current") ?? "");
  const password = String(fd.get("password") ?? "");
  const confirm = String(fd.get("confirm") ?? "");
  if (!current || current.length > 200) return { error: "Enter your admin password." };
  if (password.length < 12 || password.length > 200 || !/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password)) {
    return { error: "Use at least 12 characters with upper-case, lower-case letters and a number." };
  }
  if (password !== confirm) return { error: "The new passwords do not match." };
  if (password === current) return { error: "The HR password must be different from your admin password." };
  if (!(await rateLimitAll([[`hrpw:me:${ctx.userId}`, 5, 900]]))) return { error: "Too many attempts. Please wait 15 minutes and try again." };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("set_hr_password", { p_current: current, p_new: password });
  if (error) {
    const detail = String(error.details ?? "");
    if (detail === "current_password") {
      await recordSecurityEvent("admin_login_failed", { userId: ctx.userId, metadata: { where: "hr_password_set" } });
      return { error: "Your admin password is not correct." };
    }
    if (detail === "same_as_admin") return { error: "The HR password must be different from your admin password." };
    if (detail === "weak_password") return { error: "Use at least 12 characters with upper-case, lower-case letters and a number." };
    return { error: "Could not save the HR password. Please try again." };
  }
  revalidatePath("/admin/account");
  return { ok: true, at: Date.now() };
}

/** Super Admin: remove someone's HR password (they set a new one in My account before using the HR portal again). */
export async function clearHrPassword(fd: FormData): Promise<void> {
  const ctx = await requireAdmin();
  if (ctx.role !== "super_admin") return;
  const id = String(fd.get("profile") ?? "");
  if (!/^[0-9a-f-]{36}$/.test(id)) return;
  if (!(await rateLimitAll([[`hrpw:clear:${ctx.userId}`, 30, 900]]))) return;
  const supabase = await createSupabaseServerClient();
  await supabase.rpc("admin_clear_hr_password", { p_profile: id });
  revalidatePath("/admin/hr-portal");
}
