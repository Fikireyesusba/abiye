"use server";
import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/lib/auth/guards";
import { dbError, fail, formObject, ok, type ActionResult } from "@/lib/admin/result";
import { rateLimitAll } from "@/lib/security/rate-limit";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Abiye Business app → My shop → Team (shop owner only; checked again in the database).
 * Adding an agent: (1) validate + rate limit, (2) merchant_prepare_agent checks the owner, the 10-person limit and that the
 * email is free, (3) only then the secret key creates the sign-in account, (4) merchant_add_agent links exactly that account.
 */
const BAN_DURATION = "876000h";
const tempPassword = () => `${randomBytes(12).toString("base64url")}-Aa9`;

const DETAIL: Record<string, string> = {
  "too many agents": "Your shop already has 10 active people. Switch someone off first.",
  "email taken": "An account with that email already exists. Use another email.",
  email: "Enter a valid email.",
};
function teamError(error: { code?: string; message?: string; details?: string | null }): ActionResult {
  if (error.message === "forbidden") return fail("Only the shop owner can manage the team.");
  const d = error.details ? DETAIL[error.details] : undefined;
  return d ? fail(d) : dbError(error);
}

export async function addShopAgent(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requirePermission("partner.own");
  if (!(await rateLimitAll([[`shop-team:${ctx.userId}`, 20, 3600]]))) return fail("Too many requests. Try again later.");
  const v = z.object({ fullName: z.string().trim().min(2, "Name: at least 2 characters.").max(120), email: z.email("Enter a valid email.").max(254) })
    .safeParse({ fullName: fd.get("fullName"), email: String(fd.get("email") ?? "").trim().toLowerCase() });
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Invalid request.");
  const supabase = await createSupabaseServerClient();
  const { data: emailOk } = await supabase.rpc("signup_email_allowed", { p_email: v.data.email });
  if (emailOk === false) return fail("Only Gmail addresses (@gmail.com) can be used for new accounts.");
  const { data: invite, error: prepError } = await supabase.rpc("merchant_prepare_agent", { p_email: v.data.email, p_full_name: v.data.fullName });
  if (prepError || !invite) return prepError ? teamError(prepError) : fail("Could not add the agent.");
  const password = tempPassword();
  const admin = getSupabaseAdmin();
  const { data: created, error: createError } = await admin.auth.admin.createUser({ email: v.data.email, password, email_confirm: true });
  if (createError || !created.user) {
    return fail(/already|registered|exists/i.test(createError?.message ?? "") ? "An account with that email already exists." : "Could not create the account.");
  }
  const { error } = await supabase.rpc("merchant_add_agent", { p_invite: invite, p_user: created.user.id });
  if (error) {
    await admin.auth.admin.deleteUser(created.user.id);
    return teamError(error);
  }
  revalidatePath("/business/team");
  return ok(`Agent added. Temporary password (shown once): ${password} — they sign in to the Business app with their email and set up two-step login.`);
}

export async function setShopAgentActive(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requirePermission("partner.own");
  if (!(await rateLimitAll([[`shop-team:${ctx.userId}`, 20, 3600]]))) return fail("Too many requests. Try again later.");
  const v = z.object({ profileId: z.guid(), active: z.enum(["true", "false"]) }).safeParse(formObject(fd));
  if (!v.success) return fail("Invalid request.");
  const active = v.data.active === "true";
  const { error } = await (await createSupabaseServerClient()).rpc("merchant_set_agent_active", { p_profile: v.data.profileId, p_active: active });
  if (error) return teamError(error);
  const { error: banError } = await getSupabaseAdmin().auth.admin.updateUserById(v.data.profileId, { ban_duration: active ? "none" : BAN_DURATION });
  if (banError) console.error("[shop-team] sign-in block change failed:", banError.message);
  revalidatePath("/business/team");
  return ok(active ? "Switched on: they can sign in again." : "Switched off and signed out.");
}
