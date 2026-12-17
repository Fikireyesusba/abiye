import "server-only";
import { getServerEnv } from "@/lib/env";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { getSupabasePublic } from "@/lib/supabase/public";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { dispatchSoon } from "@/lib/telegram/dispatch";
import { isOnlineProviderId, type OnlineProviderId } from "./providers";
import { providerCode, providerReady } from "./registry";

export interface OnlinePaymentStatus { enabled: boolean; provider: OnlineProviderId | "none"; testMode: boolean }

/** On/off from the database (public function; before migration 0136 → off). */
export async function getOnlinePaymentStatus(): Promise<OnlinePaymentStatus> {
  const { data, error } = await getSupabasePublic().rpc("online_payment_status");
  const v = (error ? null : data) as { enabled?: boolean; provider?: string; test_mode?: boolean } | null;
  const provider = isOnlineProviderId(v?.provider) ? v.provider : "none";
  return { enabled: Boolean(v?.enabled) && provider !== "none", provider, testMode: v?.test_mode !== false };
}

/** Customers can pay online right now: switched on AND the provider's code is connected AND its keys are set. */
export async function onlinePaymentAvailable(): Promise<OnlinePaymentStatus & { provider: OnlineProviderId } | null> {
  const s = await getOnlinePaymentStatus();
  if (!s.enabled || s.provider === "none" || !providerReady(s.provider)) return null;
  return { ...s, provider: s.provider };
}

/**
 * May the signed-in customer pay online right now? Switched on + provider ready, and in test mode only the testers the
 * Super Admin listed (the database decides, and checks again when the payment starts).
 */
export async function onlinePaymentForCustomer() {
  const live = await onlinePaymentAvailable();
  if (!live) return null;
  const { data, error } = await (await createSupabaseServerClient()).rpc("online_payment_for_me");
  return !error && data === true ? live : null;
}

export const webhookUrl = (provider: OnlineProviderId) => `${getServerEnv().APP_URL}/api/payments/webhook/${provider}`;
export const returnUrl = (provider: OnlineProviderId, txRef: string) =>
  `${getServerEnv().APP_URL}/api/payments/return/${provider}?tx_ref=${encodeURIComponent(txRef)}`;

/** Provider details kept for staff, capped well under the database limit (20 kB). */
const keepData = (d: Record<string, unknown>) => (JSON.stringify(d ?? {}).length <= 15000 ? d : { note: "provider details too large to keep" });
const isNotFound = (e: { message?: string }) => /not_found/.test(e.message ?? "");

const TX_REF = /^ABY-[A-Z0-9-]{6,60}$/;
export const isTxRef = (v: unknown): v is string => typeof v === "string" && TX_REF.test(v);

/**
 * Ask the provider (server to server) how this payment stands and apply it — the ONLY way an online payment
 * reaches an order. Called from the webhook and when the customer comes back from the provider; both are safe to repeat.
 * Callers must have checked the provider is the active one and rate-limited the request.
 */
export async function settleOnlinePayment(provider: OnlineProviderId, txRef: string, testMode: boolean): Promise<string> {
  if (!isTxRef(txRef)) return "invalid";
  const result = await providerCode(provider).verify(txRef, testMode);
  const db = getSupabaseAdmin();
  if (result.status === "paid") {
    // A payment in another currency is never counted as the order's ETB amount.
    const amount = result.currency && result.currency.toUpperCase() !== "ETB" ? null : result.amountEtb;
    const { data, error } = await db.rpc("confirm_online_payment", {
      p_provider: provider, p_tx_ref: txRef, p_provider_reference: result.providerReference as string,
      p_amount_etb: amount as number, p_data: keepData(result.data) as never,
    });
    if (error && isNotFound(error)) return "unknown";
    if (error) throw new Error(`confirm_online_payment: ${error.message}`);
    dispatchSoon();
    return String(data);
  }
  if (result.status === "failed" || result.status === "cancelled") {
    const { data, error } = await db.rpc("fail_online_payment", { p_provider: provider, p_tx_ref: txRef, p_status: result.status, p_data: keepData(result.data) as never });
    if (error && isNotFound(error)) return "unknown";
    if (error) throw new Error(`fail_online_payment: ${error.message}`);
    return String(data);
  }
  return "pending";
}
