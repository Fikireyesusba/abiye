"use server";
import { createWithActivation } from "@/lib/account/activation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireEdit } from "@/lib/auth/guards";
import { rateLimitAll } from "@/lib/security/rate-limit";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { dispatchSoon } from "@/lib/telegram/dispatch";
import { dbError, fail, formObject, ok, type ActionResult } from "./result";

/**
 * A ticket that carries a request (courier / shop): approve or reject it inside the ticket. The database checks the
 * permission for each kind (bank change: finance.payouts; agents / product rights: partners.manage).
 * A new agent: (1) admin_agent_ticket_check, (2) only then the secret key creates the sign-in account,
 * (3) admin_ticket_decide links exactly that account (it is deleted again if that fails).
 */

const DETAIL: Record<string, string> = {
  "too many agents": "The shop already has 10 active people — the owner must switch someone off first.",
  "email taken": "An account with that email already exists. Reject the request and ask the owner for another email.",
};
function decideError(error: { message?: string; details?: string | null }): ActionResult {
  const d = error.details ? DETAIL[error.details] : undefined;
  if (d) return fail(d);
  if (error.message === "already_reviewed") return fail("Someone already decided this request.");
  if (error.message === "note_required") return fail("Write a short note for them (at least 3 characters).");
  return dbError(error as { message: string });
}

export async function decideTicketRequest(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requireEdit("finance.payouts", "partners.manage");
  const v = z.object({ id: z.guid(), decision: z.enum(["approve", "reject"]), kind: z.enum(["bank_change", "new_agent", "product_access"]),
    note: z.string().trim().max(1000).optional() }).safeParse(formObject(fd));
  if (!v.success) return fail("Invalid request.");
  if (!(await rateLimitAll([[`admin-requests:${ctx.userId}`, 60, 3600]]))) return fail("Too many actions. Please wait a while.");
  const supabase = await createSupabaseServerClient();
  const approve = v.data.decision === "approve";
  const note = v.data.note ?? "";

  if (approve && v.data.kind === "new_agent") {
    const { data: check, error: checkError } = await supabase.rpc("admin_agent_ticket_check", { p_ticket_id: v.data.id });
    if (checkError || !check) return checkError ? decideError(checkError) : fail("Request not found.");
    const c = check as unknown as { email: string; full_name: string };
    // 0192: no temporary password — an activation email to the agent (confirm the address, choose a password).
    const created = await createWithActivation("business", c.email, c.full_name);
    if (!created.ok) return fail(created.error === "exists" ? DETAIL["email taken"] : "Could not create the account.");
    const { error } = await supabase.rpc("admin_ticket_decide", { p_ticket_id: v.data.id, p_approve: true, p_note: note, p_user: created.userId });
    if (error) {
      await getSupabaseAdmin().auth.admin.deleteUser(created.userId);
      return decideError(error);
    }
    dispatchSoon();
    revalidatePath(`/service/customer/${v.data.id}`);
    return created.sent
      ? ok(`Agent account created for ${c.full_name} (${c.email}). An activation email is on its way: they confirm the address and choose their own password.`)
      : fail(`Agent account created for ${c.full_name} (${c.email}), but the activation email could not be sent. Use “Send activation email” on their page under Users.`);
  }

  const { data, error } = await supabase.rpc("admin_ticket_decide", { p_ticket_id: v.data.id, p_approve: approve, p_note: note });
  if (error) return decideError(error);
  dispatchSoon();
  revalidatePath(`/service/customer/${v.data.id}`);
  const st = (data as unknown as { status: string; number: string });
  return ok(`${st.number}: ${st.status === "approved" ? "approved" : "not approved"} — they are told in their app.`);
}
