"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/lib/auth/guards";
import { dbError, fail, formObject, ok, type ActionResult } from "@/lib/admin/result";
import { rateLimitAll } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { normalizeEthiopianPhone } from "@/lib/validation/phone";

/**
 * Courier app and Abiye Business app → requests to the Abiye office (bank account change, new shop agent,
 * product rights for an agent, questions). The database checks who may ask what (couriers, shop owner, agents).
 */
const MESSAGES: Record<string, string> = {
  forbidden: "Only the shop owner can send this request.",
  request_open: "You already sent a request like this — Abiye will answer it soon (see Requests).",
  invalid_name: "Enter the first and last name.",
  invalid_phone: "Enter an Ethiopian phone number, e.g. 0911 234 567.",
  not_found: "That person is not in your team.",
};
const DETAIL: Record<string, string> = {
  "email taken": "An account with that email already exists. Use another email.",
  email: "Enter a valid email.",
  "too many agents": "Your shop already has 10 active people. Switch someone off first.",
  reason: "Say why (at least 5 characters).",
  message: "Write your question (at least 5 characters).",
  bank: "Check the bank details.",
  "too many": "You have 5 requests waiting. Wait for Abiye to answer them first.",
};

async function send(kind: string, details: Record<string, unknown>, message: string | null): Promise<ActionResult> {
  const ctx = await requirePermission("deliveries.own", "partner.own");
  if (!(await rateLimitAll([[`partner-request:${ctx.userId}`, 10, 3600]]))) return fail("Too many requests. Please wait a while.");
  const { data, error } = await (await createSupabaseServerClient()).rpc("partner_request_create", {
    p_kind: kind, p_details: details as never, p_message: message ?? "",
  });
  if (error) {
    const d = error.details ? DETAIL[error.details] : undefined;
    if (d) return fail(d);
    return MESSAGES[error.message] ? fail(MESSAGES[error.message]) : dbError(error);
  }
  revalidatePath("/courier", "layout");
  revalidatePath("/business", "layout");
  return ok(`Request ${(data as { number: string }).number} sent to Abiye. You will see the answer under Requests.`);
}

const bank = z.object({
  bank_name: z.string().trim().min(2, "Bank: at least 2 characters.").max(80),
  account_holder: z.string().trim().min(2, "Account name: at least 2 characters.").max(120),
  account_number: z.string().trim().regex(/^[0-9][0-9 -]{4,32}[0-9]$/, "Account number: digits only (spaces or dashes allowed)."),
  reason: z.string().trim().min(5, "Say why you change it (at least 5 characters).").max(1000),
});

/** A saved bank account is locked: ask Abiye's finance office to change it. */
export async function requestBankChange(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const v = bank.safeParse(formObject(fd));
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Check the bank details.");
  const { reason, ...details } = v.data;
  return send("bank_change", details, reason);
}

/** Any question for the office. */
export async function askAbiye(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const v = z.object({ message: z.string().trim().min(5, "Write your question (at least 5 characters).").max(1000) }).safeParse(formObject(fd));
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Write your question.");
  return send("other", {}, v.data.message);
}

/** Shop owner: a new agent — every detail required; Abiye creates the account after checking. */
export async function requestNewAgent(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const v = z.object({
    first_name: z.string().trim().min(1, "Enter the first name.").max(60),
    last_name: z.string().trim().min(1, "Enter the last name.").max(60),
    phone: z.string().trim().min(1, "Enter the phone number."),
    email: z.email("Enter a valid email.").max(254),
    note: z.string().trim().max(1000).optional(),
  }).safeParse({ ...formObject(fd), email: String(fd.get("email") ?? "").trim().toLowerCase() });
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Check the details.");
  const phone = normalizeEthiopianPhone(v.data.phone);
  if (!phone) return fail(MESSAGES.invalid_phone);
  if (!v.data.email.endsWith("@gmail.com")) return fail("Only Gmail addresses (@gmail.com) can be used for new accounts.");
  return send("new_agent", { first_name: v.data.first_name, last_name: v.data.last_name, phone, email: v.data.email,
    can_manage_products: fd.get("can_manage_products") === "on" }, v.data.note || null);
}

/** Shop owner: ask Abiye to let an agent add and edit products. */
export async function requestProductAccess(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const v = z.object({ profileId: z.guid() }).safeParse(formObject(fd));
  if (!v.success) return fail("Invalid request.");
  return send("product_access", { profile_id: v.data.profileId }, null);
}

/** Shop owner: take product rights away at once (no request needed to reduce rights). */
export async function removeProductAccess(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requirePermission("partner.own");
  const v = z.object({ profileId: z.guid() }).safeParse(formObject(fd));
  if (!v.success) return fail("Invalid request.");
  const { error } = await (await createSupabaseServerClient()).rpc("merchant_remove_product_access", { p_profile: v.data.profileId });
  if (error) return MESSAGES[error.message] ? fail(MESSAGES[error.message]) : dbError(error);
  revalidatePath("/business", "layout");
  return ok("Product rights removed — they can no longer add or edit products.");
}
