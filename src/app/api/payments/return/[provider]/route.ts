import { NextResponse } from "next/server";
import { getServerEnv } from "@/lib/env";
import { clientIpKey, rateLimit } from "@/lib/security/rate-limit";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { isOnlineProviderId } from "@/lib/payments/online/providers";
import { isTxRef, onlinePaymentAvailable, settleOnlinePayment } from "@/lib/payments/online/service";

export const dynamic = "force-dynamic";

/**
 * The customer comes back from the provider's payment page. Ask the provider how the payment stands (never trust the
 * address), then show the order. Safe to repeat.
 */
export async function GET(request: Request, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  const base = getServerEnv().APP_URL;
  const txRef = new URL(request.url).searchParams.get("tx_ref");
  const live = await onlinePaymentAvailable();
  if (!isOnlineProviderId(provider) || !live || live.provider !== provider || !isTxRef(txRef)) {
    return NextResponse.redirect(`${base}/account/orders`, 303);
  }
  const { data: tx } = await getSupabaseAdmin().from("payment_transactions").select("order_id").eq("tx_ref", txRef).eq("provider", provider).maybeSingle();
  if (!tx) return NextResponse.redirect(`${base}/account/orders`, 303);
  if (await rateLimit(`pay-return:${await clientIpKey()}`, 20, 60)) {
    try {
      await settleOnlinePayment(provider, txRef, live.testMode);
    } catch (e) {
      console.error("[pay-return] settle failed:", e instanceof Error ? e.message : e);
    }
  }
  return NextResponse.redirect(`${base}/order-success/${tx.order_id}`, 303);
}
