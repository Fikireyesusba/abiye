import type { Metadata } from "next";
import { scanMaxMb } from "@/lib/security/virus-scan";
import Link from "next/link";
import { getSiteSettings } from "@/lib/catalog/settings";
import { deliveryStage } from "@/lib/orders/delivery-stage";
import { getLocale, getTranslations } from "next-intl/server";
import { AlertTriangle, Bell, CheckCircle2, Clock, Landmark, XCircle } from "lucide-react";
import { CopyButton } from "@/components/shop/copy-button";
import { CancelOrder } from "@/components/shop/cancel-order";
import { OrderFeedback, type MyOrderFeedback } from "@/components/shop/order-feedback";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { PaymentForm } from "@/components/shop/payment-form";
import { OnlinePay } from "@/components/shop/online-pay";
import { CartCheckoutSync } from "@/components/shop/cart-checkout-sync";
import { onlinePaymentForCustomer } from "@/lib/payments/online/service";
import { ONLINE_PROVIDERS } from "@/lib/payments/online/providers";
import { StatusBadge } from "@/components/status/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { formatDateTime } from "@/lib/datetime";
import { formatETB, toSantim } from "@/lib/money";
import { redirect } from "next/navigation";
import { getCustomerUser } from "@/lib/account/session";
import { PushToggle } from "@/components/pwa/push";
import { getServerEnv } from "@/lib/env";
import { OtherAccountNotice } from "@/components/account/other-account";
import { authorizeCustomerOrder, getOrderForCustomer, isAccessToken, isGuid, readOrderAccess } from "@/lib/orders/access";
import { formatEthiopianPhone } from "@/lib/validation/phone";
import { localized, type Locale } from "@/i18n/config";
import { loginLabel } from "@/lib/account/phone-login";

export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function OrderSuccessPage({ params, searchParams }: PageProps<"/order-success/[orderId]">) {
  const { orderId } = await params;
  const query = await searchParams;
  const [t, locale] = await Promise.all([getTranslations(), getLocale() as Promise<Locale>]);

  // Access: this browser's cookie, or the private link token (?t=) from another device.
  const fromCookie = await readOrderAccess(orderId);
  const queryToken = typeof query.t === "string" && isAccessToken(query.t) ? query.t : null;
  const token = fromCookie?.token ?? queryToken;
  let order = token ? await getOrderForCustomer(orderId, token) : null;
  let accessToken: string | null = token;
  if (!order && queryToken && queryToken !== token) {
    order = await getOrderForCustomer(orderId, queryToken);
    accessToken = queryToken;
  }
  // Signed-in customers can always open their own orders (e.g. from "My account" on another device).
  let signedInAs: string | null = null;
  if (!order) {
    const user = await getCustomerUser();
    signedInAs = user?.email ? loginLabel(user.email) : null;
    // Links in our emails open in a browser that may not be signed in (e.g. Gmail's
    // in-app browser): ask to sign in, then come straight back to this order.
    if (!user && isGuid(orderId)) redirect(`/account/login?next=${encodeURIComponent(`/order-success/${orderId}`)}`);
    const owned = user ? await authorizeCustomerOrder(orderId, { userId: user.id }) : null;
    order = owned?.order ?? null;
    accessToken = null;
  }

  if (!order && signedInAs && isGuid(orderId)) return <OtherAccountNotice email={signedInAs} next={`/order-success/${orderId}`} />;
  if (!order) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-4 px-4 py-24 text-center">
        <XCircle className="size-10 text-muted-foreground" aria-hidden />
        <p className="text-muted-foreground">{t("order.notFound")}</p>
        <Button asChild variant="outline"><Link href="/account/orders">{t("account.myOrders")}</Link></Button>
      </div>
    );
  }

  const amount = formatETB(toSantim(order.total_etb), locale);
  // Phone notifications: offered to the signed-in customer while the order is still in progress.
  const env = getServerEnv();
  const vapid = env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT ? env.VAPID_PUBLIC_KEY : null;
  const viewer = vapid && !["completed", "cancelled", "expired"].includes(order.status) ? await getCustomerUser() : null;
  const expired = order.status === "expired" || (["awaiting_payment", "payment_rejected"].includes(order.status) && new Date(order.payment_due_at) < new Date());
  const canPay = ["awaiting_payment", "payment_rejected"].includes(order.status) && !expired;
  const me = await getCustomerUser();
  // Only the account that placed the order can cancel it (checked again by the database).
  const owned = me ? await authorizeCustomerOrder(order.id, { userId: me.id }) : null;
  const viewerOwns = !!owned;
  // The signed-in customer who placed it sees everything (pickup shop, PIN), even when opened with this browser's link.
  if (owned) order = owned.order;
  // Online payment (Chapa etc.): only when switched on by the Super Admin AND the provider is connected.
  const online = canPay && viewerOwns ? await onlinePaymentForCustomer() : null;
  // A rejected payment cancels the order: show why.
  const lastRejection = ["payment_rejected", "cancelled"].includes(order.status) && order.payment_status === "rejected" ? order.submissions.find((s) => s.status === "rejected") : null;
  const bank = order.bank_snapshot;
  const appUrl = process.env.APP_URL ?? "";
  const privateLink = accessToken ? `${appUrl}/order-success/${order.id}?t=${accessToken}` : null;

  // Feedback on the whole order (to Abiye and the selling shops): the customer who placed it, once it is completed.
  let feedback: MyOrderFeedback | null = null;
  if (viewerOwns && order.status === "completed") {
    const { data: fb } = await (await createSupabaseServerClient()).from("order_feedback").select("rating, comment, created_at").eq("order_id", order.id).maybeSingle();
    // eslint-disable-next-line react-hooks/purity -- request-time check of the 7-day window
    if (fb) feedback = { rating: fb.rating, comment: fb.comment, editable: new Date(fb.created_at).getTime() > Date.now() - 7 * 86400000 };
  }
  // Reviews switched off (Admin → Manage services): no "Write a review" links.
  const reviewsOn = (await getSiteSettings()).services.reviews;
  // The cart keeps this checkout's items until its payment is sent (receipt, online or wallet).
  const cartState = canPay ? "waiting" : ["expired", "cancelled"].includes(order.status) || expired ? "gone" : "paid";
  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-8">
      <CartCheckoutSync orderId={order.id} state={cartState} />
      <header className="mb-6 space-y-2">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-xl font-semibold sm:text-2xl">{t("order.title", { number: order.order_number })}</h1>
          <StatusBadge kind="order" status={expired ? "expired" : order.status} />
        </div>
        <p className="text-muted-foreground">
          {order.status === "awaiting_payment" && !expired ? t("order.placed", { name: order.customer_name }) : t("order.orderDate", { date: formatDateTime(order.created_at, locale) })}
        </p>
      </header>

      <div className="grid items-start gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="min-w-0 space-y-6">
          {/* State banners */}
          {expired && (
            <Banner tone="muted" icon={<Clock className="size-5" />} title={t("order.expiredTitle")} text={t("order.expiredText")} />
          )}
          {order.status === "cancelled" && !lastRejection && <Banner tone="muted" icon={<XCircle className="size-5" />} title={t("order.cancelledTitle")} />}
          {order.status === "pending_verification" && (
            <Banner tone="info" icon={<Clock className="size-5" />} title={t("order.pendingTitle")} text={t("order.pendingText")} />
          )}
          {lastRejection && !expired && (
            <Banner tone="danger" icon={<AlertTriangle className="size-5" />} title={t("order.rejectedTitle")}
              text={`${lastRejection.review_note ? t("order.rejectedReason", { reason: lastRejection.review_note }) + " " : ""}${t("order.rejectedHelp")}`} />
          )}
          {order.partner_snapshot && ["confirmed", "processing", "out_for_delivery", "ready_for_pickup"].includes(order.status) && order.delivery_code && (
            <div className="rounded-xl border-2 border-primary/40 bg-primary/5 p-4 text-center" data-testid="pickup-code">
              <p className="text-sm font-medium">{t("order.pickupCodeTitle", { shop: order.partner_snapshot.name })}</p>
              <p className="my-1 font-mono text-3xl font-bold tracking-[0.4em]">{order.delivery_code}</p>
              <p className="text-xs text-muted-foreground">{order.status === "ready_for_pickup" ? t("order.pickupCodeHint") : t("order.pickupCodeEarlyHint")}</p>
            </div>
          )}
          {!order.partner_snapshot && order.fulfillment_method === "delivery" && ["confirmed", "processing", "out_for_delivery"].includes(order.status) && order.delivery_code && (
            <div className="rounded-xl border-2 border-primary/40 bg-primary/5 p-4 text-center" data-testid="delivery-code">
              <p className="text-sm font-medium">{t("order.deliveryCodeTitle")}</p>
              <p className="my-1 font-mono text-3xl font-bold tracking-[0.4em]">{order.delivery_code}</p>
              <p className="text-xs text-muted-foreground">{t("order.deliveryCodeHint")}</p>
            </div>
          )}
          {Number(order.refunded_etb) > 0 && (
            <div className="rounded-xl border border-success/40 bg-success/5 p-4 text-sm" data-testid="refunds">
              <p className="font-medium">{t("order.refundedTitle", { amount: formatETB(toSantim(Number(order.refunded_etb)), locale) })}</p>
              <ul className="mt-1 text-xs text-muted-foreground">
                {(order.refunds ?? []).map((r, i) => <li key={i}>{formatDateTime(r.created_at, locale)} · {formatETB(toSantim(Number(r.amount_etb)), locale)} · {t(`order.refundMethod.${r.method}`)}</li>)}
              </ul>
            </div>
          )}
          {(() => {
            const stage = deliveryStage({ ...order, partner_snapshot: order.partner_snapshot });
            return stage ? <p className="rounded-lg border bg-card p-3 text-sm font-medium" data-testid="customer-delivery-stage">{locale === "am" ? stage.am : stage.en}</p> : null;
          })()}
          {["confirmed", "processing", "ready_for_pickup", "out_for_delivery", "completed"].includes(order.status) && (
            <Banner tone="success" icon={<CheckCircle2 className="size-5" />} title={order.payment_method === "wallet" ? t("wallet.paidWithBalance") : order.payment_method === "online" ? t("order.paidOnlineTitle") : t("order.confirmedTitle")} />
          )}

          {viewerOwns && order.status === "completed" && <OrderFeedback orderId={order.id} initial={feedback} />}

          {viewer && vapid && (
            <div className="flex items-start gap-3 rounded-xl border bg-card p-4">
              <Bell className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
              <PushToggle vapidPublicKey={vapid} hint={t("push.orderHint")} className="flex-1" />
            </div>
          )}
          {online && <OnlinePay orderId={order.id} providerLabel={ONLINE_PROVIDERS[online.provider].label} />}
          {canPay && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><Landmark className="size-5 text-primary" aria-hidden /> {t("order.payTitle")}</CardTitle>
                <p className="text-sm font-medium text-amber-700">{t("order.payBefore", { date: formatDateTime(order.payment_due_at, locale) })}</p>
                <Link href="/kb/paying" className="text-sm text-primary underline">{t("kb.howToPay")}</Link>
              </CardHeader>
              <CardContent className="space-y-5">
                {/* No numbered steps (owner's request), only the remark line: it is how we match the transfer to the order. */}
                <p className="rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-sm font-medium" data-testid="pay-remark">
                  {t.rich("order.stepRemark", { number: order.order_number, b: (c) => <strong>{c}</strong> })}
                </p>
                <dl className="divide-y rounded-lg border bg-muted/40">
                  <Row label={t("checkout.amountToPay")} value={<span className="text-lg font-semibold">{amount}</span>} copy={String(order.total_etb)} />
                  <Row label={t("checkout.bankName")} value={bank.bank_name} />
                  <Row label={t("checkout.accountHolder")} value={bank.account_holder} />
                  <Row label={t("checkout.accountNumber")} value={<span className="font-mono text-lg tracking-wider">{bank.account_number}</span>} copy={bank.account_number.replace(/[\s-]/g, "")} />
                  {bank.branch && <Row label={t("checkout.branch")} value={bank.branch} />}
                </dl>
                {(locale === "am" ? bank.instructions_am : bank.instructions_en) && (
                  <p className="text-sm text-muted-foreground">{locale === "am" ? bank.instructions_am || bank.instructions_en : bank.instructions_en}</p>
                )}
                <Separator />
                <div className="space-y-3">
                  <h2 className="font-semibold">{t("order.uploadTitle")}</h2>
                  <PaymentForm orderId={order.id} accessToken={accessToken} maxMb={scanMaxMb()} />
                </div>
              </CardContent>
            </Card>
          )}

          {/* The customer may cancel until staff approve the payment. */}
          {viewerOwns && ["awaiting_payment", "pending_verification", "payment_rejected"].includes(order.status) && !expired && (
            <CancelOrder orderId={order.id} />
          )}

          {canPay && privateLink && (
            <Card>
              <CardContent className="space-y-4">
                {appUrl && privateLink && (
                  <div className="space-y-1">
                    <p className="text-sm font-medium">{t("order.privateLink")}</p>
                    <div className="flex items-center gap-3">
                      <code className="min-w-0 flex-1 truncate rounded-md bg-muted px-3 py-1.5 text-xs">{privateLink}</code>
                      <CopyButton value={privateLink} label={t("order.privateLink")} />
                    </div>
                    <p className="text-xs text-muted-foreground">{t("order.privateLinkHint")}</p>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader><CardTitle>{t("order.history")}</CardTitle></CardHeader>
            <CardContent>
              <ol className="space-y-3 border-l pl-4">
                {order.history.map((h, i) => (
                  <li key={i} className="relative text-sm">
                    <span className="absolute top-1.5 -left-[1.3rem] size-2.5 rounded-full bg-primary" aria-hidden />
                    <span className="font-medium">{t(`orderStatus.${h.to_status}`)}</span>{" "}
                    <span className="text-muted-foreground">· {formatDateTime(h.created_at, locale)}</span>
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>
        </div>

        <Card className="min-w-0 lg:sticky lg:top-32">
          <CardHeader><CardTitle>{t("order.items")}</CardTitle></CardHeader>
          <CardContent className="space-y-4 text-sm">
            <ul className="space-y-2">
              {order.items.map((i) => (
                <li key={i.id} className="flex justify-between gap-3">
                  <span>
                    {localized(i, "name", locale)} <span className="text-muted-foreground">× {i.quantity}</span>
                    {order.payment_status === "verified" && i.product?.shop && (
                      <span className="block text-xs text-muted-foreground" data-testid="item-seller">
                        <Link href={`/sellers/${i.product.shop.slug}`} className="hover:underline">{t("seller.soldBy", { shop: i.product.shop.name })}</Link>
                      </span>
                    )}
                    {reviewsOn && order.status === "completed" && i.product?.slug && (
                      <Link href={`/products/${i.product.slug}#reviews`} className="block text-xs text-primary hover:underline">{t("reviews.write")}</Link>
                    )}
                  </span>
                  <span className="shrink-0 tabular-nums">{formatETB(toSantim(i.line_total_etb), locale)}</span>
                </li>
              ))}
            </ul>
            <Separator />
            <dl className="space-y-2">
              <div className="flex justify-between"><dt className="text-muted-foreground">{t("cart.subtotal")}</dt><dd className="tabular-nums">{formatETB(toSantim(order.subtotal_etb), locale)}</dd></div>
              <div className="flex justify-between"><dt className="text-muted-foreground">{t("cart.delivery")}</dt><dd className="tabular-nums">{order.delivery_fee_etb > 0 ? formatETB(toSantim(order.delivery_fee_etb), locale) : t("cart.freeDelivery")}</dd></div>
              {order.discount_etb > 0 && <div className="flex justify-between text-success"><dt>{t("checkoutPage.discount")}</dt><dd className="tabular-nums">−{formatETB(toSantim(order.discount_etb), locale)}</dd></div>}
              <div className="flex justify-between text-base font-semibold"><dt>{t("cart.total")}</dt><dd className="tabular-nums">{amount}</dd></div>
            </dl>
            <Separator />
            <dl className="space-y-1">
              <dt className="text-muted-foreground">{t("order.fulfillment")}</dt>
              <dd className="font-medium">{order.partner_snapshot?.collect ? t("order.collectAt", { shop: order.partner_snapshot.name }) : order.partner_snapshot ? t("checkout.partnerPickup") : t(`fulfillment.${order.fulfillment_method}`)}</dd>
              {order.partner_snapshot && (
                <>
                  <dt className="pt-2 text-muted-foreground">{t("checkoutPage.partnerShop")}</dt>
                  <dd data-testid="order-partner-shop">
                    <span className="block font-medium">{order.partner_snapshot.name} · {locale === "am" && order.partner_snapshot.city_am ? order.partner_snapshot.city_am : order.partner_snapshot.city}</span>
                    <span className="block">{order.partner_snapshot.address_line}</span>
                    {order.partner_snapshot.landmark && <span className="block text-muted-foreground">{t("checkoutPage.landmark")}: {order.partner_snapshot.landmark}</span>}
                    {order.partner_snapshot.opening_hours && <span className="block text-muted-foreground">{t("checkoutPage.openingHours")}: {order.partner_snapshot.opening_hours}</span>}
                    <a href={`tel:${order.partner_snapshot.phone}`} className="text-primary hover:underline">{order.partner_snapshot.phone}</a>
                    {order.partner_snapshot.map_url && <> · <a href={order.partner_snapshot.map_url} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">{t("checkoutPage.openMap")}</a></>}
                  </dd>
                </>
              )}
              {order.fulfillment_method === "delivery" && (
                <>
                  <dt className="pt-2 text-muted-foreground">{t("order.deliverTo")}</dt>
                  <dd>{order.city} — {order.address_line}</dd>
                </>
              )}
              <dt className="pt-2 text-muted-foreground">{t("checkout.phone")}</dt>
              <dd>{formatEthiopianPhone(order.customer_phone)}</dd>
            </dl>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function Row({ label, value, copy }: { label: string; value: React.ReactNode; copy?: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
      <div className="min-w-0">
        <dt className="text-xs text-muted-foreground">{label}</dt>
        <dd className="[overflow-wrap:anywhere]">{value}</dd>
      </div>
      {copy && <CopyButton value={copy} label={label} />}
    </div>
  );
}

function Banner({ tone, icon, title, text }: { tone: "info" | "success" | "danger" | "muted"; icon: React.ReactNode; title: string; text?: string }) {
  const tones = {
    info: "border-info/30 bg-info/8 text-info",
    success: "border-success/30 bg-success/8 text-success",
    danger: "border-destructive/30 bg-destructive/5 text-destructive",
    muted: "border-border bg-muted text-foreground",
  };
  return (
    <div className={`flex gap-3 rounded-xl border p-4 ${tones[tone]}`} role="status">
      <span className="mt-0.5 shrink-0">{icon}</span>
      <div className="space-y-1">
        <p className="font-semibold">{title}</p>
        {text && <p className="text-sm text-foreground/80">{text}</p>}
      </div>
    </div>
  );
}
