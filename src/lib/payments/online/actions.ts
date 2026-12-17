"use server";
import { z } from "zod";
import { getCustomerAccount, getCustomerUser } from "@/lib/account/session";
import { toAppError } from "@/lib/errors";
import { clientIpKey, rateLimit } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { providerCode } from "./registry";
import { onlinePaymentForCustomer, returnUrl, webhookUrl } from "./service";

export type StartOnlineResult = { ok: true; checkoutUrl: string } | { ok: false; error: "off" | "login" | "rate" | "not_payable" | "provider" };

/**
 * "Pay online" on the customer's own order: the database creates the attempt with the order's total, then the provider
 * opens its payment page. Nothing is paid until the server has checked the payment with the provider.
 */
export async function startOnlinePayment(orderId: string): Promise<StartOnlineResult> {
  if (!z.guid().safeParse(orderId).success) return { ok: false, error: "not_payable" };
  const user = await getCustomerUser();
  if (!user) return { ok: false, error: "login" };
  const live = await onlinePaymentForCustomer();
  if (!live) return { ok: false, error: "off" };
  if (!(await rateLimit(`online-pay:${user.id}`, 5, 600)) || !(await rateLimit(`online-pay-ip:${await clientIpKey()}`, 20, 600))) {
    return { ok: false, error: "rate" };
  }
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("customer_start_online_payment", { p_order_id: orderId });
  if (error || !data) {
    const code = error ? toAppError(error).code : "unexpected";
    return { ok: false, error: code === "online_payment_off" ? "off" : code === "rate_limited" ? "rate" : "not_payable" };
  }
  const tx = data as { tx_ref: string; amount_etb: number; order_number: string; test_mode: boolean };
  const account = await getCustomerAccount(user.id);
  try {
    const { checkoutUrl } = await providerCode(live.provider).startCheckout({
      txRef: tx.tx_ref, amountEtb: Number(tx.amount_etb), orderNumber: tx.order_number,
      customer: { email: user.email || null, name: account?.full_name ?? "", phone: account?.phone ?? null },
      returnUrl: returnUrl(live.provider, tx.tx_ref), webhookUrl: webhookUrl(live.provider), testMode: tx.test_mode,
    });
    if (!/^https:\/\//.test(checkoutUrl)) throw new Error("provider returned a non-https page");
    return { ok: true, checkoutUrl };
  } catch (e) {
    console.error("[online-pay] start failed:", e instanceof Error ? e.message : e);
    await getSupabaseAdmin().rpc("fail_online_payment", { p_provider: live.provider, p_tx_ref: tx.tx_ref, p_status: "failed", p_data: { error: "start failed" } });
    return { ok: false, error: "provider" };
  }
}
