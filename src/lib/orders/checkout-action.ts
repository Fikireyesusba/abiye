"use server";
import { accountContact } from "@/lib/account/contact";
import { getCustomerUser } from "@/lib/account/session";
import { toAppError, type AppErrorCode } from "@/lib/errors";
import { clientIpKey, rateLimitAll } from "@/lib/security/rate-limit";
import { generateAccessToken, generateTrackingCode, sha256Hex } from "@/lib/security/tokens";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { checkoutSchema, promotionCodeSchema } from "@/lib/validation/checkout";
import { z } from "zod";
import { rememberOrderAccess } from "./access";
import { dispatchSoon } from "@/lib/telegram/dispatch";

export type PlaceOrderResult =
  | { ok: true; orderId: string; orderNumber: string }
  | { ok: false; error: AppErrorCode; detail?: string; fieldErrors?: Partial<Record<CheckoutField, AppErrorCode>> };

export type PromoPreview =
  | { ok: true; code: string; discountEtb: number; title: { en: string; am: string } }
  | { ok: false; error: AppErrorCode; detail?: string };

const previewItems = z
  .array(
    z.object({ type: z.literal("product"), productId: z.guid(), quantity: z.number().int().min(1).max(100) }),
  )
  .min(1)
  .max(60);

/**
 * Checkout preview of a promo code. Display only: placeOrder() has the
 * database recompute the discount when the order is created.
 */
export async function previewPromotion(code: unknown, items: unknown): Promise<PromoPreview> {
  const user = await getCustomerUser();
  if (!user) return { ok: false, error: "login_required" };
  const c = promotionCodeSchema.safeParse(code);
  const i = previewItems.safeParse(items);
  if (!c.success) return { ok: false, error: "invalid_promo_code" };
  if (!i.success) return { ok: false, error: "invalid_cart" };
  const ip = await clientIpKey();
  if (!(await rateLimitAll([[`promo:user:${user.id}`, 15, 600], [`promo:ip:${ip}`, 30, 600]]))) {
    return { ok: false, error: "rate_limited" };
  }
  const { data, error } = await getSupabaseAdmin().rpc("quote_promotion", {
    p_code: c.data,
    p_user_id: user.id,
    p_items: i.data.map((x) => ({ type: "product", product_id: x.productId, quantity: x.quantity })),
  });
  if (error || !data) {
    const e = toAppError(error);
    return { ok: false, error: e.code, detail: e.detail };
  }
  const q = data as { discount_etb: number; title_en: string; title_am: string };
  return { ok: true, code: c.data.toUpperCase(), discountEtb: Number(q.discount_etb), title: { en: q.title_en, am: q.title_am } };
}

type CheckoutField = "fullName" | "phone" | "deliveryZoneId" | "addressLine" | "instructions" | "items" | "acceptTerms";

const FIELD_ERROR: Record<CheckoutField, AppErrorCode> = {
  fullName: "invalid_name",
  phone: "invalid_phone",
  deliveryZoneId: "invalid_delivery_zone",
  addressLine: "invalid_address",
  instructions: "invalid_instructions",
  items: "invalid_cart",
  acceptTerms: "terms_required",
};

/**
 * Guest checkout. Validates, rate-limits, then calls public.create_order(),
 * which recomputes every price, fee and stock level in one transaction.
 * Nothing price-related is accepted from the browser.
 */
export async function placeOrder(input: unknown): Promise<PlaceOrderResult> {
  // Orders require a signed-in, email-confirmed customer (also enforced in the database).
  const user = await getCustomerUser();
  if (!user) return { ok: false, error: "login_required" };
  const parsed = checkoutSchema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors: Partial<Record<CheckoutField, AppErrorCode>> = {};
    for (const issue of parsed.error.issues) {
      const field = issue.path[0] as CheckoutField;
      if (field in FIELD_ERROR && !fieldErrors[field]) fieldErrors[field] = FIELD_ERROR[field];
    }
    return { ok: false, error: Object.keys(fieldErrors).length ? Object.values(fieldErrors)[0]! : "invalid_request", fieldErrors };
  }
  const v = parsed.data;
  // Name and phone come from the account (not editable at checkout).
  const contact = await accountContact(user.id, { fullName: v.fullName, phone: v.phone });
  if (contact.phoneTaken) return { ok: false, error: "phone_taken", fieldErrors: { phone: "phone_taken" } };

  const ip = await clientIpKey();
  const allowed = await rateLimitAll([
    [`checkout:ip:${ip}`, 10, 600],
    [`checkout:phone:${sha256Hex(contact.phone).slice(0, 32)}`, 5, 600],
  ]);
  if (!allowed) return { ok: false, error: "rate_limited" };

  const db = getSupabaseAdmin();
  // Opportunistically release stock held by overdue unpaid orders (cheap, SKIP LOCKED).
  await db.rpc("expire_unpaid_orders");

  const items = v.items.map((i) => ({ type: "product", product_id: i.productId, quantity: i.quantity }));

  const accessToken = generateAccessToken();
  const trackingCode = generateTrackingCode();

  const { data, error } = await db.rpc("create_order_for_user", {
    p_user_id: user.id,
    p_input: {
      idempotency_key: v.idempotencyKey,
      access_token_hash: sha256Hex(accessToken),
      tracking_code_hash: sha256Hex(trackingCode),
      locale: v.locale,
      customer: { full_name: contact.fullName, phone: contact.phone },
      fulfillment: {
        method: v.fulfillment,
        delivery_zone_id: v.fulfillment === "delivery" ? v.deliveryZoneId : null,
        address_line: v.fulfillment === "delivery" ? v.addressLine : null,
        instructions: v.instructions || null,
        ...(v.fulfillment === "pickup" && v.partnerShopId ? { partner_shop_id: v.partnerShopId } : {}),
        ...(v.fulfillment === "pickup" && v.collectShopId && !v.partnerShopId ? { collect_shop_id: v.collectShopId } : {}),
      },
      items,
      ...(v.promotionCode ? { promotion_code: v.promotionCode } : {}),
      // Pay with the account balance: the database charges it only if it covers the whole total.
      payment_method: v.paymentMethod,
    },
  });

  if (error) {
    const appError = toAppError(error);
    if (appError.code === "unexpected") console.error("[checkout] create_order failed:", error.code, error.message);
    return { ok: false, error: appError.code, detail: appError.detail };
  }

  const result = data as { order_id: string; order_number: string };
  // Details the account did not have yet are saved once (then locked); the delivery address is remembered.
  const supabase = await createSupabaseServerClient();
  await supabase.from("customer_accounts").update({
    ...contact.save,
    ...(v.fulfillment === "delivery" && v.deliveryZoneId && v.addressLine ? { default_zone_id: v.deliveryZoneId, default_address: v.addressLine } : {}),
  }).eq("id", user.id);
  // On an idempotent replay the DB rotated the hashes to these new tokens, so they are valid either way.
  await rememberOrderAccess(result.order_id, accessToken, trackingCode);
  dispatchSoon(); // customer email: order placed, how to pay
  return { ok: true, orderId: result.order_id, orderNumber: result.order_number };
}
