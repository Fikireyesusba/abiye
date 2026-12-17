import { NextResponse } from "next/server";
import { clientIpKey, rateLimit } from "@/lib/security/rate-limit";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { isOnlineProviderId } from "@/lib/payments/online/providers";
import { providerCode } from "@/lib/payments/online/registry";
import { onlinePaymentAvailable, settleOnlinePayment } from "@/lib/payments/online/service";

export const dynamic = "force-dynamic";

const MAX_BODY = 64 * 1024;

/**
 * Payment provider messages. Closed (404) unless online payment is switched on for THIS provider and its code and keys
 * are ready. The message is only a hint: the payment is always checked again with the provider, server to server.
 */
export async function POST(request: Request, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  const live = await onlinePaymentAvailable();
  if (!isOnlineProviderId(provider) || !live || live.provider !== provider) return new NextResponse(null, { status: 404 });
  if (!(await rateLimit(`pay-webhook:${provider}:${await clientIpKey()}`, 120, 60))) return new NextResponse(null, { status: 429 });

  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > MAX_BODY) return new NextResponse(null, { status: 413 });
  const raw = await request.text();
  if (raw.length > MAX_BODY) return new NextResponse(null, { status: 413 });

  const event = providerCode(provider).readWebhook(raw, request.headers);
  if (!event) return new NextResponse(null, { status: 401 });

  let body: unknown = null;
  try { body = JSON.parse(raw); } catch { body = { raw: raw.slice(0, 2000) }; }
  const { data: isNew, error } = await getSupabaseAdmin().rpc("record_payment_webhook", {
    p_provider: provider, p_event_key: event.eventKey.slice(0, 200), p_tx_ref: event.txRef as string, p_body: body as never,
  });
  if (error) {
    console.error("[pay-webhook] record failed:", error.message);
    return new NextResponse(null, { status: 500 }); // the provider will try again
  }
  if (isNew && event.txRef) {
    try {
      await settleOnlinePayment(provider, event.txRef, live.testMode);
    } catch (e) {
      console.error("[pay-webhook] settle failed:", e instanceof Error ? e.message : e);
      return new NextResponse(null, { status: 500 });
    }
  }
  return NextResponse.json({ ok: true });
}
