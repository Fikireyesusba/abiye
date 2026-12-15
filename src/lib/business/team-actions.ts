"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/lib/auth/guards";
import { dbError, fail, formObject, ok, type ActionResult } from "@/lib/admin/result";
import { rateLimitAll } from "@/lib/security/rate-limit";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Abiye Business app → My shop → Team (shop owner only; checked again in the database).
 * New agents are a request to Abiye (src/lib/requests/actions.ts); the office creates the account.
 */
const BAN_DURATION = "876000h";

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
