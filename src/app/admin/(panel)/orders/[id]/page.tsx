import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { ActionForm } from "@/components/admin/action-form";
import { ReceiptPreview } from "@/components/admin/receipt-preview";
import { PageHeader, Panel, SubTabs, fieldClass, pickTab } from "@/components/admin/ui";
import { StatusBadge } from "@/components/status/status-badge";
import { Textarea } from "@/components/ui/textarea";
import { voidInStoreSale } from "@/lib/admin/instore-actions";
import { acceptPartForShop, addOrderNote, reviewPayment, ringCouriersAgain } from "@/lib/admin/order-actions";
import { ONLINE_TX_SELECT, OnlinePaymentsList, type OnlineTx } from "@/components/admin/online-payments-list";
import { OrderProgress } from "./order-progress";
import { RefundPanel } from "./refund-panel";
import { requirePermission } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/datetime";
import { formatETB, toSantim } from "@/lib/money";
import { isGuid } from "@/lib/orders/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatEthiopianPhone } from "@/lib/validation/phone";

export const metadata: Metadata = { title: "Order" };
const etb = (n: number) => formatETB(toSantim(n));

export default async function OrderDetailPage({ params, searchParams }: PageProps<"/admin/orders/[id]">) {
  const ctx = await requirePermission("orders.view_all", "orders.view_assigned");
  const { id } = await params;
  if (!isGuid(id)) notFound();
  const supabase = await createSupabaseServerClient();

  const { data: order } = await supabase
    .from("orders")
    .select(`*, items:order_items(*), history:order_status_history(*), notes:order_notes(*), refunds:order_refunds(*)`)
    .eq("id", id)
    .maybeSingle();
  if (!order) notFound(); // RLS: also not found when not visible to this role

  const can = (p: Parameters<typeof ctx.permissions.has>[0]) => ctx.permissions.has(p);
  const delivery = order.fulfillment_method === "delivery" || !!order.partner_shop_id;
  // Online payment attempts (Chapa …) of this order; staff decide the ones that need review.
  const { data: onlineRows } = can("payments.view")
    ? await supabase.from("payment_transactions").select(ONLINE_TX_SELECT).eq("order_id", id).in("status", ["needs_review", "paid", "refunded", "failed"]).order("created_at", { ascending: false })
    : { data: [] };
  const onlineTxs = (onlineRows ?? []) as unknown as OnlineTx[];
  const [{ data: submissions }, { data: staff }, { data: courierRows }, { data: people }, { data: partsData }, { data: offersData }] = await Promise.all([
    can("payments.view")
      ? supabase.from("payment_submissions").select("*").eq("order_id", id).order("submitted_at", { ascending: false })
      : Promise.resolve({ data: [] as never[] }),
    can("orders.manage")
      ? supabase.from("profiles").select("id, full_name, is_active, role:admin_roles(key)").eq("is_active", true).order("full_name")
      : Promise.resolve({ data: [] as { id: string; full_name: string; is_active: boolean; role: { key: string } | null }[] }),
    can("orders.manage") && delivery ? supabase.rpc("admin_couriers") : Promise.resolve({ data: [] }),
    // Names of the staff member and the courier on this order (visible to anyone who can see the order).
    supabase.from("profiles").select("id, full_name").in("id", [order.assigned_to, order.courier_id].filter((x): x is string => !!x)),
    supabase.rpc("admin_order_parts", { p_order: id }),
    delivery ? supabase.rpc("admin_order_offers", { p_order: id }) : Promise.resolve({ data: [] }),
  ]);
  type Offer = { courier: string; status: string; round: number; offered_at: string; expires_at: string; answered_at: string | null; reason: string | null; distance_km?: number | null };
  const offers = (offersData ?? []) as unknown as Offer[];
  const OFFER_LABEL: Record<string, string> = { ringing: "Ringing now", accepted: "Accepted", declined: "Declined", expired: "No answer", cancelled: "Stopped" };
  type Part = { id: string; shop: string; shop_id: string; phone: string | null; status: string; subtotal_etb: number; discount_etb?: number; commission_pct: number;
    commission_etb: number; payout_etb: number; refunded_etb?: number; ready_at: string | null; collected_at: string | null; locked: boolean; items: { name: string; quantity: number }[] | null;
    accepted_at?: string | null; accept_due_at?: string | null; cancel_reason?: string | null; house?: boolean };
  const parts = (partsData ?? []) as unknown as Part[];
  const PART_LABEL: Record<string, string> = { waiting: "Waiting for payment", preparing: "Shop is packing", ready: "Packed — courier to collect", collected: "Collected by courier", cancelled: "Cancelled" };
  const couriers = (courierRows ?? []).filter((c) => c.is_active).map((c) => ({
    id: c.id, full_name: c.full_name, on_duty: c.on_duty, active: Number(c.active_deliveries),
    for_city: c.on_duty && !!order.delivery_zone_id && (c.zone_ids ?? []).includes(order.delivery_zone_id),
  }));
  const names = new Map([...(people ?? []), ...(staff ?? [])].map((p) => [p.id, p.full_name] as [string, string]));
  const preparers = (staff ?? []).filter((p) => !["courier", "partner"].includes((p.role as { key?: string } | null)?.key ?? ""));
  const pendingPayment = (submissions ?? []).find((x) => x.status === "pending");
  const signed = await Promise.all(
    (submissions ?? []).map(async (s) => (await supabase.storage.from("payment-receipts").createSignedUrl(s.receipt_path, 300)).data?.signedUrl ?? null),
  );

  const history = [...order.history].sort((a, b) => a.created_at.localeCompare(b.created_at));
  const notes = [...order.notes].sort((a, b) => a.created_at.localeCompare(b.created_at));
  const staffName = names;
  const canFulfil = can("orders.manage") || can("orders.update_fulfillment");
  const bank = order.bank_snapshot as Record<string, string | null>;

  const sp = await searchParams;
  const TABS = [
    { key: "items", label: "Items" },
    ...(can("payments.view") ? [{ key: "payment", label: "Payment", count: (submissions?.filter((x) => x.status === "pending").length ?? 0) + onlineTxs.filter((x) => x.status === "needs_review").length }] : []),
    { key: "history", label: "History & notes", count: history.length + notes.length },
  ];
  // Opens on the payment when a receipt is waiting for approval.
  const tab = sp.tab ? pickTab(TABS, sp.tab) : (submissions?.some((x) => x.status === "pending") || onlineTxs.some((x) => x.status === "needs_review")) && can("payments.view") ? "payment" : "items";

  return (
    <>
      <Link href="/admin/orders" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Orders
      </Link>
      <PageHeader
        title={order.order_number}
        description={`Placed ${formatDateTime(order.created_at, "en")}`}
        actions={
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5">Order <StatusBadge kind="order" status={order.status} /></span>
            <span className="flex items-center gap-1.5">Payment <StatusBadge kind="payment" status={order.payment_status} /></span>
          </div>
        }
      />

      <SubTabs base={`/admin/orders/${order.id}`} tabs={TABS} active={tab} />
      <div className="grid items-start gap-6 xl:grid-cols-[1fr_22rem]">
        <div className="min-w-0 space-y-6">
          {tab === "payment" && can("payments.view") && onlineTxs.length > 0 && (
            <Panel title="Online payment">
              <OnlinePaymentsList txs={onlineTxs} canResolve={can("payments.verify")} showOrder={false} />
            </Panel>
          )}
          {tab === "payment" && can("payments.view") && !(order.payment_method === "online" && !submissions?.length) && (
            <Panel title="Payment evidence">
              {!submissions?.length ? (
                <p className="text-sm text-muted-foreground">No payment submitted yet. Payment due {formatDateTime(order.payment_due_at, "en")}.</p>
              ) : (
                <ul className="space-y-5">
                  {submissions.map((s, i) => (
                    <li key={s.id} className="grid gap-4 border-b pb-5 last:border-0 last:pb-0 md:grid-cols-[14rem_1fr]">
                      <ReceiptPreview url={signed[i]} mime={s.receipt_mime} />
                      <div className="space-y-2 text-sm">
                        <p><span className="text-muted-foreground">Submitted:</span> {formatDateTime(s.submitted_at, "en")}</p>
                        <p><span className="text-muted-foreground">Reference:</span> <span className="font-mono">{s.transaction_reference ?? "—"}</span></p>
                        <p><span className="text-muted-foreground">Expected amount:</span> <strong>{etb(s.amount_expected_etb)}</strong> to {bank.bank_name} · {bank.account_number}</p>
                        <p><span className="text-muted-foreground">Status:</span> <span className="font-medium capitalize">{s.status}</span>
                          {s.reviewed_at && <span className="text-muted-foreground"> · {formatDateTime(s.reviewed_at, "en")}</span>}</p>
                        {s.review_note && <p><span className="text-muted-foreground">Note:</span> {s.review_note}</p>}
                        {s.status === "pending" && can("payments.verify") && (
                          <div className="grid gap-3 pt-2 sm:grid-cols-2">
                            <ActionForm action={reviewPayment} hidden={{ submissionId: s.id, decision: "verified" }}
                              submitLabel="Verify payment" confirm={`Confirm you have seen ${etb(s.amount_expected_etb)} arrive in the ${bank.bank_name} account?`} />
                            <ActionForm action={reviewPayment} hidden={{ submissionId: s.id, decision: "rejected" }} submitLabel="Reject" variant="outline">
                              <Textarea name="note" required maxLength={1000} rows={2} placeholder="Reason shown to the customer" aria-label="Rejection reason" />
                            </ActionForm>
                          </div>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          )}

          {tab === "items" && <Panel title="Items" scroll>
            <ul className="divide-y text-sm">
              {order.items.map((i) => (
                <li key={i.id} className="flex justify-between gap-3 py-2">
                  <span>{i.name_en} <span className="text-muted-foreground">· {i.sku} × {i.quantity}</span></span>
                  <span className="tabular-nums">{etb(i.line_total_etb)}</span>
                </li>
              ))}
            </ul>
            <dl className="mt-3 space-y-1 border-t pt-3 text-sm">
              <div className="flex justify-between"><dt className="text-muted-foreground">Subtotal</dt><dd>{etb(order.subtotal_etb)}</dd></div>
              <div className="flex justify-between"><dt className="text-muted-foreground">Delivery</dt><dd>{etb(order.delivery_fee_etb)}</dd></div>
              {Number(order.discount_etb) > 0 && <div className="flex justify-between text-success"><dt>Promo discount</dt><dd>−{etb(order.discount_etb)}</dd></div>}
              <div className="flex justify-between font-semibold"><dt>Total</dt><dd>{etb(order.total_etb)}</dd></div>
              {Number(order.refunded_etb) > 0 && <div className="flex justify-between text-destructive"><dt>Refunded</dt><dd>−{etb(order.refunded_etb)}</dd></div>}
            </dl>
          </Panel>}

          {tab === "items" && parts.length > 0 && <Panel title="Marketplace shops">
            <ul className="divide-y text-sm" data-testid="order-shop-parts">
              {parts.map((p) => (
                <li key={p.id} className="space-y-1 py-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link href={`/admin/partners/${p.shop_id}`} className="font-medium text-primary hover:underline">{p.shop}</Link>
                    {p.phone && <a href={`tel:${p.phone}`} className="text-xs text-primary">{p.phone}</a>}
                    <span className={`ml-auto text-xs ${p.status === "collected" ? "text-success" : p.status === "cancelled" ? "text-destructive" : "text-muted-foreground"}`}>{PART_LABEL[p.status] ?? p.status}</span>
                  </div>
                  <p className="text-xs text-muted-foreground">{(p.items ?? []).map((i) => `${i.quantity}× ${i.name}`).join(", ")}</p>
                  {!p.house && <p className="text-xs">Sales {etb(p.subtotal_etb)}{Number(p.discount_etb ?? 0) > 0 && <> · shop&apos;s promotion −{etb(Number(p.discount_etb))}</>} · Abiye fee {Number(p.commission_pct)}% = {etb(p.commission_etb)} · shop gets <span className="font-semibold">{etb(p.payout_etb)}</span></p>}
                  {p.accepted_at ? <p className="text-xs text-success" data-testid="part-accepted">Accepted {formatDateTime(p.accepted_at, "en")}</p>
                    : p.status === "preparing" && (
                      <div className="flex flex-wrap items-center gap-2 text-xs" data-testid="part-waiting-accept">
                        <span className={p.accept_due_at && p.accept_due_at < new Date().toISOString() ? "font-medium text-destructive" : "text-warning"}>
                          Waiting for the shop to accept{p.accept_due_at ? ` — by ${formatDateTime(p.accept_due_at, "en")}` : ""}</span>
                        {can("orders.manage") && <ActionForm action={acceptPartForShop} hidden={{ partId: p.id }} submitLabel="Accept for the shop" size="sm" variant="outline"
                          className="ml-auto space-y-0" confirm={`Accept this order for ${p.shop}? Only do this when the shop confirmed it.`} />}
                      </div>
                    )}
                  {p.cancel_reason && <p className="text-xs text-destructive">Shop&apos;s reason: {p.cancel_reason}</p>}
                  {Number(p.refunded_etb ?? 0) > 0 && <p className="text-xs text-destructive">Taken back for refunds: {etb(Number(p.refunded_etb))} (deducted from the shop&apos;s payout)</p>}
                  {p.locked && <p className="text-xs text-destructive">Hand-over locked after 5 wrong codes.</p>}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-muted-foreground">Each shop accepts in the Business app; couriers are rung once every shop has accepted. The courier collects from every shop before leaving for the customer. The shop&apos;s share is added to its earnings when the order is completed.</p>
          </Panel>}

          {tab === "items" && delivery && (offers.length > 0 || order.courier_search_failed_at) && <Panel title="Courier rings">
            {order.courier_search_failed_at && !order.courier_id && (
              <p className="mb-2 rounded-md bg-destructive/10 p-2 text-sm text-destructive" data-testid="courier-search-failed">
                No courier accepted ({formatDateTime(order.courier_search_failed_at, "en")}). The order is open in the courier app; you can ring again or assign one under Progress.</p>
            )}
            <ul className="divide-y text-sm" data-testid="order-offers">
              {offers.map((f, i) => (
                <li key={i} className="flex flex-wrap items-center gap-2 py-1.5">
                  <span className="font-medium">{f.courier}</span>
                  <span className="text-xs text-muted-foreground">round {f.round} · {formatDateTime(f.offered_at, "en")}
                    {f.distance_km != null ? <span data-testid="offer-km"> · {Number(f.distance_km)} km from the shop</span> : " · distance unknown"}</span>
                  <span className={`ml-auto text-xs ${f.status === "accepted" ? "text-success" : f.status === "ringing" ? "text-primary" : "text-muted-foreground"}`}>
                    {OFFER_LABEL[f.status] ?? f.status}{f.reason ? ` — ${f.reason}` : ""}</span>
                </li>
              ))}
            </ul>
            {can("orders.manage") && !order.courier_id && order.payment_status === "verified" && ["confirmed", "processing"].includes(order.status) && (
              <ActionForm action={ringCouriersAgain} hidden={{ orderId: order.id }} submitLabel="Ring couriers again" size="sm" variant="outline" className="mt-3" />
            )}
          </Panel>}

          {tab === "history" && <Panel title="History & internal notes">
            <div className="max-h-[50vh] overflow-y-auto overscroll-contain">
            <ol className="space-y-2 border-l pl-4 text-sm">
              {[...history.map((h) => ({ at: h.created_at, kind: "status" as const, h })), ...notes.map((n) => ({ at: n.created_at, kind: "note" as const, n }))]
                .sort((a, b) => a.at.localeCompare(b.at))
                .map((e, i) => (
                  <li key={i} className="relative">
                    <span className={`absolute top-1.5 -left-[1.3rem] size-2.5 rounded-full ${e.kind === "note" ? "bg-accent" : "bg-primary"}`} aria-hidden />
                    {e.kind === "status" ? (
                      <><span className="font-medium">{e.h.to_status.replaceAll("_", " ")}</span>
                        {e.h.note && <span> — {e.h.note}</span>}</>
                    ) : (
                      <><span className="font-medium">Note</span> ({staffName.get(e.n.author_id) ?? "staff"}): {e.n.body}</>
                    )}
                    <span className="text-muted-foreground"> · {formatDateTime(e.at, "en")}</span>
                  </li>
                ))}
            </ol>
            </div>
            {canFulfil && (
              <ActionForm action={addOrderNote} hidden={{ orderId: order.id }} submitLabel="Add note" variant="outline" size="sm" resetOnSuccess className="mt-4">
                <Textarea name="body" required maxLength={2000} rows={2} placeholder="Internal note (not visible to the customer)" aria-label="Internal note" />
              </ActionForm>
            )}
          </Panel>}
        </div>

        <div className="space-y-6">
          <OrderProgress order={order} staff={preparers} couriers={couriers} names={names} canFulfil={canFulfil} canManage={can("orders.manage")}
            me={ctx.userId} pendingPaymentId={can("payments.verify") ? pendingPayment?.id ?? null : null} />

          {can("refunds.manage") && ctx.role === "super_admin" && order.payment_status === "verified" && (
            <RefundPanel orderId={order.id} total={Number(order.total_etb)} refunded={Number(order.refunded_etb)} hasAccount={!!order.user_id} paidOnline={order.payment_method === "online"}
              refunds={[...(order.refunds ?? [])].sort((a, b) => a.created_at.localeCompare(b.created_at))}
              shopParts={parts.filter((p) => p.status === "collected" && Number(p.payout_etb) - Number(p.refunded_etb ?? 0) > 0)
                .map((p) => ({ id: p.id, shop: p.shop, available: Math.round((Number(p.payout_etb) - Number(p.refunded_etb ?? 0)) * 100) / 100 }))} />
          )}

          {order.channel === "in_store" && order.status !== "cancelled" && can("orders.manage") && (
            <Panel title="In-store sale">
              <p className="mb-3 text-sm text-muted-foreground">Sold at the shop counter before in-store sales were removed. Void it if it was a mistake or the customer returned it — its stock comes back.</p>
              <ActionForm action={voidInStoreSale} hidden={{ orderId: order.id }} submitLabel="Void sale" size="sm" variant="outline" className="space-y-2"
                confirm={`Void ${order.order_number}? Its stock comes back and it leaves the sales figures.`}>
                <input name="reason" required minLength={2} maxLength={500} placeholder="Reason" aria-label="Reason for voiding" className={fieldClass} data-testid="instore-void-reason" />
              </ActionForm>
            </Panel>
          )}

          <Panel title="Customer">
            <dl className="space-y-2 text-sm">
              <div><dt className="text-muted-foreground">Name</dt><dd className="font-medium">{order.customer_name}</dd></div>
              <div><dt className="text-muted-foreground">Phone</dt><dd><a href={`tel:${order.customer_phone}`} className="text-primary">{formatEthiopianPhone(order.customer_phone)}</a></dd></div>
              <div><dt className="text-muted-foreground">Fulfillment</dt><dd>{order.partner_shop_id ? `Pickup at partner shop · ${order.city}` : order.fulfillment_method === "pickup" ? "Pickup at shop" : `Delivery · ${order.city}`}</dd></div>
              {order.address_line && <div><dt className="text-muted-foreground">Address</dt><dd>{order.address_line}</dd></div>}
              {order.delivery_instructions && <div><dt className="text-muted-foreground">Instructions</dt><dd>{order.delivery_instructions}</dd></div>}
              {can("customers.view") && order.user_id && <Link href={`/admin/customers/${order.user_id}`} className="inline-block pt-1 text-primary hover:underline">Customer account & history →</Link>}
              {can("internal_tickets.create") && (
                <Link href={`/admin/internal-tickets?tab=new&kind=engineering&caller=customer&order=${encodeURIComponent(order.order_number)}`}
                  className="block pt-1 text-primary hover:underline" data-testid="order-report-engineering">Customer called about a technical issue? Report it to Engineering →</Link>
              )}
            </dl>
          </Panel>

        </div>
      </div>
    </>
  );
}
