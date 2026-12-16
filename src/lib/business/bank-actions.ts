"use server";
import { getAppT } from "@/lib/i18n/app-lang";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/lib/auth/guards";
import { dbError, fail, formObject, ok, type ActionResult } from "@/lib/admin/result";
import { rateLimitAll } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/** Abiye Business app: the shop owner sets the shop's bank account (owner checked again in the database; owners are emailed). */
export async function saveShopBank(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requirePermission("partner.own");
  const v = z.object({
    bank_name: z.string().trim().min(2, "Bank: at least 2 characters.").max(80),
    account_holder: z.string().trim().min(2, "Account name: at least 2 characters.").max(120),
    account_number: z.string().trim().regex(/^[0-9][0-9 -]{4,32}[0-9]$/, "Account number: digits only (spaces or dashes allowed)."),
  }).safeParse(formObject(fd));
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Check the bank details.");
  if (!(await rateLimitAll([[`shop-bank:${ctx.userId}`, 5, 3600]]))) return fail("Too many changes. Please wait a while.");
  const { data, error } = await (await createSupabaseServerClient()).rpc("merchant_set_bank", {
    p_bank_name: v.data.bank_name, p_account_holder: v.data.account_holder, p_account_number: v.data.account_number,
  });
  if (error) {
    if (error.message === "forbidden") return fail("Only the shop owner can change the bank account.");
    if (error.message === "bank_locked") return fail("The bank account is locked. Send a change request to Abiye instead.");
    return error.message === "invalid_request" ? fail("Check the bank details.") : dbError(error);
  }
  revalidatePath("/business", "layout");
  const b = data as { bank_name: string; account_ending: string };
  return ok((await getAppT())("Bank account saved — Abiye pays your shop to {bank} ending {ending}. The shop owners get an email. It is now locked; to change it later, send a request.", { bank: b.bank_name, ending: b.account_ending }));
}
