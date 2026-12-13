"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/lib/auth/guards";
import { rateLimit } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { dbError, fail, formObject, ok, type ActionResult } from "./result";

const party = z.enum(["shop", "courier"]);
const periodEnd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** Finance: the bank account a shop / courier is paid to. */
export async function saveFinanceBank(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requirePermission("finance.payouts");
  const v = z.object({
    party, id: z.guid(),
    bank_name: z.string().trim().min(2, "Bank: at least 2 characters.").max(80),
    account_holder: z.string().trim().min(2, "Account name: at least 2 characters.").max(120),
    account_number: z.string().trim().regex(/^[0-9][0-9 -]{4,32}[0-9]$/, "Account number: digits only (spaces or dashes allowed)."),
  }).safeParse(formObject(fd));
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Check the details.");
  if (!(await rateLimit(`admin:finance-bank:${ctx.userId}`, 60, 3600))) return fail("Too many requests. Try again later.");
  const { error } = await (await createSupabaseServerClient()).rpc("admin_finance_set_bank", {
    p_party: v.data.party, p_id: v.data.id, p_bank_name: v.data.bank_name, p_account_holder: v.data.account_holder, p_account_number: v.data.account_number,
  });
  if (error) return error.message === "invalid_request" ? fail("Check the bank details.") : dbError(error);
  revalidatePath("/admin/finance");
  return ok("Bank account saved.");
}

/** Finance: record a net payment that was made (the amount must be the calculated net). */
export async function confirmFinancePayment(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requirePermission("finance.payouts");
  const v = z.object({
    party, id: z.guid(), period_end: periodEnd,
    amount: z.coerce.number().positive("Amount: more than 0.").max(10_000_000),
    reference: z.string().trim().min(3, "Reference: the transfer / receipt number (at least 3 characters).").max(80),
    note: z.string().trim().max(300).optional(),
  }).safeParse(formObject(fd));
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Check the details.");
  if (!(await rateLimit(`admin:finance-pay:${ctx.userId}`, 60, 3600))) return fail("Too many requests. Try again later.");
  const { data, error } = await (await createSupabaseServerClient()).rpc("admin_finance_pay", {
    p_party: v.data.party, p_id: v.data.id, p_period_end: v.data.period_end, p_amount: Math.round(v.data.amount * 100) / 100,
    p_reference: v.data.reference, p_note: v.data.note || undefined,
  });
  if (error) {
    if (error.message === "invalid_amount") {
      return fail(error.details === "changed"
        ? "The amount is not the amount due — it may have changed (new refund or deduction). Reload the page and check again."
        : "Nothing to pay for this period.");
    }
    return dbError(error);
  }
  const r = data as { amount_etb: number; lines: number };
  revalidatePath("/admin/finance");
  revalidatePath(v.data.party === "shop" ? "/admin/partners" : "/admin/couriers", "layout");
  return ok(`Payment of ${r.amount_etb} ETB recorded (${r.lines} lines settled).`);
}
