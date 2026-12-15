"use server";
import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/lib/auth/guards";
import { rateLimitAll } from "@/lib/security/rate-limit";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { dispatchSoon } from "@/lib/telegram/dispatch";
import { dbError, fail, formObject, ok, type ActionResult } from "./result";

/**
 * Admin → Courier & shop requests: approve or reject. The database checks the permission for each kind
 * (bank change: finance.payouts; agents / product rights: partners.manage; questions: partners / couriers).
 * A new agent: (1) admin_agent_request_check, (2) only then the secret key creates the sign-in account,
 * (3) admin_partner_request_decide links exactly that account (it is deleted again if that fails).
 */
const tempPassword = () => `${randomBytes(12).toString("base64url")}-Aa9`;

const DETAIL: Record<string, string> = {
  "too many agents": "The shop already has 10 active people — the owner must switch someone off first.",
  "email taken": "An account with that email already exists. Reject the request and ask the owner for another email.",
};
function decideError(error: { message?: string; details?: string | null }): ActionResult {
  const d = error.details ? DETAIL[error.details] : undefined;
  if (d) return fail(d);
  if (error.message === "already_reviewed") return fail("Someone already answered this request.");
  if (error.message === "note_required") return fail("Write a short note for them (at least 3 characters).");
  return dbError(error as { message: string });
}

export async function decidePartnerRequest(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requirePermission("finance.payouts", "partners.manage", "couriers.manage");
  const v = z.object({ id: z.guid(), decision: z.enum(["approve", "reject"]), kind: z.enum(["bank_change", "new_agent", "product_access", "other"]),
    note: z.string().trim().max(1000).optional() }).safeParse(formObject(fd));
  if (!v.success) return fail("Invalid request.");
  if (!(await rateLimitAll([[`admin-requests:${ctx.userId}`, 60, 3600]]))) return fail("Too many actions. Please wait a while.");
  const supabase = await createSupabaseServerClient();
  const approve = v.data.decision === "approve";
  const note = v.data.note ?? "";

  if (approve && v.data.kind === "new_agent") {
    const { data: check, error: checkError } = await supabase.rpc("admin_agent_request_check", { p_id: v.data.id });
    if (checkError || !check) return checkError ? decideError(checkError) : fail("Request not found.");
    const c = check as { email: string; full_name: string };
    const password = tempPassword();
    const admin = getSupabaseAdmin();
    const { data: created, error: createError } = await admin.auth.admin.createUser({ email: c.email, password, email_confirm: true });
    if (createError || !created.user) {
      return fail(/already|registered|exists/i.test(createError?.message ?? "") ? DETAIL["email taken"] : "Could not create the account.");
    }
    const { error } = await supabase.rpc("admin_partner_request_decide", { p_id: v.data.id, p_approve: true, p_note: note, p_user: created.user.id });
    if (error) {
      await admin.auth.admin.deleteUser(created.user.id);
      return decideError(error);
    }
    dispatchSoon();
    revalidatePath("/admin/requests");
    return ok(`Agent account created for ${c.full_name} (${c.email}). Temporary password (shown once): ${password} — give it to the agent by phone or in person; they set up two-step login when they first sign in.`);
  }

  const { data, error } = await supabase.rpc("admin_partner_request_decide", { p_id: v.data.id, p_approve: approve, p_note: note });
  if (error) return decideError(error);
  dispatchSoon();
  revalidatePath("/admin/requests");
  const st = (data as { status: string; number: string });
  return ok(`${st.number}: ${st.status === "approved" ? "approved" : st.status === "rejected" ? "not approved" : "answered"} — they are told in their app.`);
}
