"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { toAppError } from "@/lib/errors";
import { dbError, fail, formObject, ok, type ActionResult } from "@/lib/admin/result";
import { requirePermission } from "@/lib/auth/guards";
import { rateLimit } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ONLINE_PROVIDERS, ONLINE_PROVIDER_IDS } from "@/lib/payments/online/providers";
import { providerReady } from "@/lib/payments/online/registry";

/** Super Admin: switch online payment on/off and choose the provider (the database checks the role again). */
export async function adminSetOnlinePayment(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requirePermission("settings.manage");
  if (ctx.role !== "super_admin") return fail("Only the Super Admin switches online payment.");
  if (!(await rateLimit(`online-pay-setting:${ctx.userId}`, 20, 3600))) return fail("Too many changes. Please wait a while.");
  const v = z.object({
    enabled: z.enum(["on", "off"]),
    provider: z.enum(["none", ...ONLINE_PROVIDER_IDS]),
    test_mode: z.enum(["test", "live"]),
  }).safeParse(formObject(fd));
  if (!v.success) return fail("Check the settings.");
  const on = v.data.enabled === "on";
  if (on) {
    if (v.data.provider === "none") return fail("Choose a payment provider first.");
    const info = ONLINE_PROVIDERS[v.data.provider];
    if (!info.connected) return fail(`${info.label} is not connected yet — a developer must add its code first (see docs/ONLINE_PAYMENT.md).`);
    if (!providerReady(v.data.provider)) return fail(`${info.label}: some keys are missing in Vercel (see the list below).`);
  }
  const { error } = await (await createSupabaseServerClient()).rpc("admin_set_online_payment", {
    p_enabled: on, p_provider: v.data.provider, p_test_mode: v.data.test_mode === "test",
  });
  if (error) return dbError(error);
  revalidatePath("/admin/online-payment");
  revalidatePath("/order-success/[orderId]", "page");
  return ok(on ? `Online payment is ON (${ONLINE_PROVIDERS[v.data.provider as keyof typeof ONLINE_PROVIDERS].label}, ${v.data.test_mode} mode).` : "Online payment is OFF. Customers pay by bank transfer.");
}

/** Super Admin: customer emails that see "Pay online" while in test mode (one per line or comma separated). */
export async function adminSetOnlinePaymentTesters(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requirePermission("settings.manage");
  if (ctx.role !== "super_admin") return fail("Only the Super Admin chooses the testers.");
  if (!(await rateLimit(`online-pay-setting:${ctx.userId}`, 20, 3600))) return fail("Too many changes. Please wait a while.");
  const raw = String(fd.get("emails") ?? "").slice(0, 6000);
  const emails = [...new Set(raw.split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean))];
  const bad = emails.find((e) => !z.email().safeParse(e).success);
  if (bad) return fail(`Not an email address: ${bad.slice(0, 80)}`);
  if (emails.length > 20) return fail("At most 20 testers.");
  const { error } = await (await createSupabaseServerClient()).rpc("admin_set_online_payment_testers", { p_emails: emails });
  if (error) return dbError(error);
  revalidatePath("/admin/online-payment");
  return ok(emails.length ? `${emails.length} tester(s) saved. In test mode only they see “Pay online”.` : "No testers: in test mode nobody sees “Pay online”.");
}

/** Staff (payments.verify): decide an online payment that needs review — confirm the order, or record that it was refunded. */
export async function adminResolveOnlinePayment(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requirePermission("payments.verify");
  if (!(await rateLimit(`online-pay-resolve:${ctx.userId}`, 60, 3600))) return fail("Too many tries. Please wait a while.");
  const v = z.object({
    txId: z.guid(),
    decision: z.enum(["confirm", "refunded"], { message: "Choose what happened." }),
    note: z.string().trim().min(3, "Write a short note (what you checked).").max(300),
  }).safeParse(formObject(fd));
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Check the form.");
  const { error } = await (await createSupabaseServerClient()).rpc("admin_resolve_online_payment", {
    p_tx_id: v.data.txId, p_decision: v.data.decision, p_note: v.data.note,
  });
  if (error) {
    if (toAppError(error).code === "invalid_transition") return fail("This order can no longer be confirmed (cancelled, expired or already paid). Refund the money in the provider's dashboard, then choose “Refunded”.");
    return dbError(error);
  }
  revalidatePath("/admin/payments");
  revalidatePath("/admin/online-payment");
  revalidatePath("/admin/orders/[id]", "page");
  return ok(v.data.decision === "confirm" ? "Confirmed — the order is paid online." : "Recorded as refunded.");
}
