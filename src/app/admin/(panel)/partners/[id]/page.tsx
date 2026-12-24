import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { ActionForm } from "@/components/admin/action-form";
import { PageHeader, Panel, SubTabs, Table, Td, fieldClass, pickTab } from "@/components/admin/ui";
import { PayeeCard, type FinanceOverview } from "@/components/admin/payee-card";
import { ShopBillingTab } from "@/components/admin/shop-billing-tab";
import { DocumentList, ExpiryBadge, SHOP_KINDS } from "../../documents/doc-parts";
import { Badge } from "@/components/ui/badge";
import { setAgentProductAccess, setPartnerOwner, setShopMarketplace } from "@/lib/admin/partner-admin-actions";
import { EarningAdjust } from "@/components/admin/earning-adjust";
import { requirePermission } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/datetime";
import { formatETB, toSantim } from "@/lib/money";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ShopLegalForm } from "@/components/admin/shop-legal-form";
import { ShopForm } from "../shop-form";
import { ShopLocationPicker } from "@/components/geo/shop-location-picker";
import { ProductTakeDown } from "@/components/admin/product-takedown";
import { ShopPromotions, type AdminShopPromo } from "../../promotions/shop-promotions";
import { canEdit } from "@/lib/auth/permissions";
import { publicImageUrl } from "@/lib/storage";
import { adminSaveShopLocation, adminSearchShopPlace } from "@/lib/geo/location-actions";

export const metadata: Metadata = { title: "Shop" };
const etb = (n: number | string | null | undefined) => formatETB(toSantim(Number(n ?? 0)));

/**
 * One shop — everything about it in one place (owner document 19.12): Overview (details, marketplace, team, licence),
 * Payments (what it is owed, pay it, past payments), Billing (commission & licences, billing.manage) and Documents
 * (documents.manage). Each tab shows only with its permission.
 */
export default async function PartnerShopPage({ params, searchParams }: PageProps<"/admin/partners/[id]">) {
  const ctx = await requirePermission("partners.manage");
  const { id } = await params;
  const sp = await searchParams;
  const created = sp.created === "1";
  const can = (p: Parameters<typeof ctx.permissions.has>[0]) => ctx.permissions.has(p);
  const supabase = await createSupabaseServerClient();
  const { data: all } = await supabase.rpc("admin_partner_shops");
  const s = (all ?? []).find((x) => x.id === id);
  if (!s) notFound();
  const [{ data: earnings }, { data: payouts }, { data: open }, { data: zones }, { data: market }, { data: shopPct }, { data: settings }, { count: liveProducts }, { data: staffRows }, { data: legal }] = await Promise.all([
    supabase.from("partner_earnings").select("id, order_id, order_number, amount_etb, earned_at, payout_id, kind, reason").eq("shop_id", id).order("earned_at", { ascending: false }).limit(200),
    supabase.from("partner_payouts").select("id, amount_etb, orders, reference, note, paid_at").eq("shop_id", id).order("paid_at", { ascending: false }).limit(50),
    supabase.from("orders").select("id, order_number, status, at_shop_at").eq("partner_shop_id", id).eq("payment_status", "verified")
      .in("status", ["confirmed", "processing", "out_for_delivery", "ready_for_pickup"]).order("created_at"),
    supabase.from("delivery_zones").select("id, name_en, is_active, fee_etb").order("is_active", { ascending: false }).order("name_en"),
    supabase.from("partner_shops").select("sells, is_pickup, lat, lng, location_label").eq("id", id).maybeSingle(),
    supabase.rpc("admin_shop_commission", { p_shop: id }),
    supabase.from("website_settings").select("value").eq("key", "marketplace").maybeSingle(),
    supabase.from("products").select("id", { count: "exact", head: true }).eq("shop_id", id).eq("status", "active"),
    supabase.rpc("admin_partner_staff"),
    supabase.from("shop_legal").select("*").eq("shop_id", id).maybeSingle(),
  ]);
  const team = (staffRows ?? []).filter((p) => p.shop_id === id);
  const defaultPct = Number((settings?.value as { commission_pct?: number } | null)?.commission_pct ?? 0);
  const unpaid = (earnings ?? []).filter((e) => !e.payout_id);
  const TABS = [
    { key: "overview", label: "Overview" },
    { key: "products", label: "Products", count: liveProducts ?? 0 },
    ...(can("promotions.manage") ? [{ key: "promotions", label: "Promotions" }] : []),
    { key: "payments", label: "Payments", ...(unpaid.length ? { count: unpaid.length } : {}) },
    ...(can("billing.manage") ? [{ key: "billing", label: "Billing (commission & licences)" }] : []),
    ...(can("documents.manage") ? [{ key: "documents", label: "Documents" }] : []),
  ];
  const tab = pickTab(TABS, sp.tab);
  // Payments tab: this shop's line from Payouts due (finance.payouts) — what is owed for the last pay period.
  const finance = tab === "payments" && can("finance.payouts") ? (await supabase.rpc("admin_finance_overview", {})).data as unknown as FinanceOverview | null : null;
  const payee = finance?.shops.find((x) => x.id === id) ?? null;
  const docs = tab === "documents"
    ? (await supabase.from("documents").select("id, kind, title, file_path, mime, size_bytes, issued_on, expires_on, notes, created_at").eq("shop_id", id).order("created_at", { ascending: false })).data ?? []
    : [];
  // Products tab: everything the shop sees in the Business app (every state), plus what sold; Abiye can remove any of them.
  type ShopProduct = { id: string; sku: string; slug: string; name_en: string; category: string | null; price_etb: number; sale_price_etb: number | null;
    stock_quantity: number; status: string; review_status: string; review_note: string | null; created_at: string; approved_at: string | null;
    taken_down_at: string | null; change_waiting: boolean; sold: number; image: string | null };
  const products = tab === "products" ? ((await supabase.rpc("admin_shop_products", { p_shop: id })).data ?? []) as unknown as ShopProduct[] : [];
  const shopPromos = tab === "promotions"
    ? (((await supabase.rpc("admin_shop_promotions")).data ?? []) as unknown as AdminShopPromo[]).filter((p) => p.shop_id === id) : [];
  const canRemove = canEdit(ctx, "products.approve");
  const productState = (p: ShopProduct): [string, "success" | "warning" | "destructive" | "secondary" | "info"] =>
    p.taken_down_at ? ["Removed by Abiye", "destructive"] : p.status === "archived" ? ["Deleted by the shop", "secondary"]
      : p.review_status === "pending" ? ["Waiting for approval", "warning"] : p.review_status === "rejected" ? ["Not approved", "destructive"]
      : p.status === "active" ? ["Live", "success"] : ["Hidden by the shop", "secondary"];
  const STAGE: Record<string, string> = { confirmed: "paid", processing: "being prepared", out_for_delivery: "courier on the way", ready_for_pickup: "at the shop" };
  return (
    <>
      <Link href="/admin/partners" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" aria-hidden /> Shops</Link>
      <PageHeader title={s.name} description={`${s.city} · ${s.address_line}${s.staff ? ` · staff: ${s.staff}` : ""}`}
        actions={s.is_active ? <Badge variant="success">open</Badge> : <Badge variant="secondary">closed</Badge>} />
      {created && <p className="mb-4 rounded-md bg-success/10 p-3 text-sm" role="status">Shop added. Now link its staff under Users → Shop users.</p>}
      <SubTabs base={`/admin/partners/${id}`} tabs={TABS} active={tab} />
      {tab === "overview" && (
      <div className="grid items-start gap-6 xl:grid-cols-[1fr_24rem]">
        <div className="min-w-0 space-y-6">
          <Panel title="Open orders for this shop">
            {(open ?? []).length === 0 ? <p className="text-sm text-muted-foreground">None.</p> : (
              <ul className="divide-y text-sm">
                {(open ?? []).map((o) => (
                  <li key={o.id} className="flex items-center gap-2 py-1.5">
                    <Link href={`/admin/orders/${o.id}`} className="font-mono text-primary hover:underline">{o.order_number}</Link>
                    <span className="text-muted-foreground">{STAGE[o.status] ?? o.status}</span>
                    {o.at_shop_at && <span className="ml-auto text-xs text-muted-foreground">since {formatDateTime(o.at_shop_at, "en")}</span>}
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
        <div className="space-y-6">
        <Panel title="Marketplace">
          <ActionForm action={setShopMarketplace} hidden={{ shopId: id }} submitLabel="Save marketplace settings" className="space-y-3 text-sm">
            <label className="flex items-start gap-2"><input type="checkbox" name="sells" defaultChecked={!!market?.sells} className="mt-1" />
              <span><span className="font-medium">Sells on Abiye</span><span className="block text-xs text-muted-foreground">The shop adds its own products in the Business app; staff approve them under Product approvals.</span></span></label>
            <label className="flex items-start gap-2"><input type="checkbox" name="is_pickup" defaultChecked={market?.is_pickup ?? true} className="mt-1" />
              <span><span className="font-medium">Pickup point</span><span className="block text-xs text-muted-foreground">Customers can choose to collect orders here at checkout.</span></span></label>
            <label className="block space-y-1"><span className="font-medium">Commission %</span>
              <input name="commission_pct" type="number" min={0} max={100} step="0.01" defaultValue={shopPct ?? ""} placeholder={`Default: ${defaultPct}%`} className={fieldClass} aria-label="Commission percent" />
              <span className="block text-xs text-muted-foreground">Abiye&apos;s share of each sale. Empty = the default ({defaultPct}%, set under Shops &amp; marketplace → Marketplace).</span></label>
          </ActionForm>
          {market?.sells && <p className="mt-3 text-xs text-muted-foreground" data-testid="shop-live-products">{liveProducts ?? 0} products live.</p>}
        </Panel>
        <Panel title="Team">
          {ctx.permissions.has("billing.manage") && (
            <p className="mb-2 text-xs text-muted-foreground">1 user is free; extra users pay a monthly licence. <Link href={`/admin/partners/${id}?tab=billing`} className="font-medium text-foreground underline" data-testid="shop-billing-link">Billing ›</Link></p>
          )}
          {team.length === 0 ? <p className="text-sm text-muted-foreground">No staff linked yet (Users → Shop users).</p> : (
            <ul className="divide-y text-sm" data-testid="shop-team">
              {team.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-2 py-2">
                  <span className="min-w-0 flex-1"><Link href={`/admin/app-users/${p.id}`} className="font-medium hover:underline">{p.full_name}</Link>
                    <span className="block text-xs text-muted-foreground">{p.email} · ID {p.member_id}{p.is_active ? "" : " · switched off"}</span></span>
                  {p.is_owner && <Badge variant="accent">owner</Badge>}
                  <ActionForm action={setPartnerOwner} hidden={{ profileId: p.id, shopId: id, owner: p.is_owner ? "false" : "true" }}
                    submitLabel={p.is_owner ? "Remove owner" : "Make owner"} variant="outline" size="sm" className="space-y-0" />
                  {!p.is_owner && (
                    <ActionForm action={setAgentProductAccess} hidden={{ profileId: p.id, shopId: id, on: p.can_manage_products ? "false" : "true" }}
                      submitLabel={p.can_manage_products ? "Remove product rights" : "Give product rights"} variant="outline" size="sm" className="space-y-0" />
                  )}
                  {!p.is_owner && p.can_manage_products && <Badge variant="info" data-testid="admin-products-badge">adds products</Badge>}
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Shop details">
          <ShopForm shop={{ ...s, handling_fee_etb: s.handling_fee_etb === null ? 0 : Number(s.handling_fee_etb) }}
            zones={(zones ?? []).map((z) => ({ ...z, fee_etb: Number(z.fee_etb) }))} />
        </Panel>
        <ShopLocationPicker
          current={market?.lat != null && market.lng != null ? { lat: market.lat, lng: market.lng, label: market.location_label } : null}
          search={adminSearchShopPlace} save={adminSaveShopLocation.bind(null, id)}
          text={{
            title: "Shop location", help: "Couriers are rung by their distance to this place. The shop owner can also set it in the Business app.",
            none: "Not set — couriers for this shop are rung without distance.", search: "Search the address (street, area, landmark)", searchButton: "Search",
            useGps: "Use my current location", locating: "Finding your location…", gpsDenied: "Location is blocked in this browser. Search the address instead.",
            gpsMissing: "Your location is not available. Search the address instead.", here: "Your current location", save: "Save shop location", saving: "Saving…",
            saved: "Shop location saved.", change: "Change location", cancel: "Cancel", openMap: "Open map", noResults: "Nothing found. Try a nearby street or landmark.",
          }} />
        <Panel title="Business licence & owner" actions={can("documents.manage")
          ? <Link href={`/admin/partners/${id}?tab=documents`} className="text-sm text-primary hover:underline" data-testid="shop-documents-link">Documents</Link> : undefined}>
          <ShopLegalForm shopId={id} legal={legal} />
        </Panel>
        </div>
      </div>
      )}
      {tab === "products" && (
        <Panel title="Products this shop listed">
          {products.length === 0 ? <p className="text-sm text-muted-foreground">No products yet.</p> : (
            <ul className="divide-y text-sm" data-testid="shop-products">
              {products.map((p) => {
                const [label, variant] = productState(p);
                const img = p.image ? publicImageUrl("product-images", p.image) : null;
                return (
                  <li key={p.id} className="flex flex-wrap items-start gap-3 py-3" data-testid="shop-product" data-sku={p.sku} data-state={label}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {img ? <img src={img} alt="" className="size-14 shrink-0 rounded-md border object-cover" /> : <span className="size-14 shrink-0 rounded-md bg-muted" />}
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link href={`/admin/products/${p.id}/edit`} className="font-medium hover:underline">{p.name_en}</Link>
                        <Badge variant={variant} data-testid="shop-product-state">{label}</Badge>
                        {p.change_waiting && <Badge variant="outline">change waiting</Badge>}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        SKU {p.sku}{p.category ? ` · ${p.category}` : ""} · {etb(p.sale_price_etb ?? p.price_etb)}{p.sale_price_etb !== null && ` (was ${etb(p.price_etb)})`}
                        {" · "}{p.stock_quantity} in stock · {Number(p.sold)} sold · added {formatDateTime(p.created_at, "en")}
                      </p>
                      {p.review_note && p.review_status === "rejected" && <p className="text-xs">{p.review_note}</p>}
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-2">
                      {p.status === "active" && <Link href={`/products/${p.slug}`} target="_blank" className="text-xs text-primary hover:underline">View on website</Link>}
                      {canRemove && p.status !== "archived" && (p.taken_down_at || p.review_status === "approved") && <ProductTakeDown id={p.id} takenDown={!!p.taken_down_at} compact />}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      )}
      {tab === "promotions" && can("promotions.manage") && <ShopPromotions list={shopPromos} canEdit={canEdit(ctx, "promotions.manage")} />}
      {tab === "payments" && (
        <div className="space-y-6" data-testid="shop-payments">
          {payee && finance && (
            <Panel title="Pay this shop (last pay period)">
              <PayeeCard p={payee} party="shop" periodEnd={finance.period_end} />
            </Panel>
          )}
          <Panel title={`To pay: ${etb(s.unpaid_etb)} (${unpaid.length} orders)`}>
            {unpaid.length === 0 ? <p className="text-sm text-muted-foreground">Nothing to pay.</p> : (
              <>
                <ul className="mb-4 divide-y text-sm" data-testid="partner-unpaid">
                  {unpaid.map((e) => (
                    <li key={e.id} className="flex items-center gap-2 py-1.5">
                      {e.kind === "adjustment"
                        ? <span className="text-xs"><span className="font-medium">{Number(e.amount_etb) > 0 ? "Bonus" : "Deduction"}</span> · {e.reason}{e.order_number !== "ADJUSTMENT" ? ` · ${e.order_number}` : ""}</span>
                        : <Link href={`/admin/orders/${e.order_id}`} className="font-mono text-primary hover:underline">{e.order_number}</Link>}
                      <span className="text-xs text-muted-foreground">{formatDateTime(e.earned_at, "en")}</span>
                      <span className="ml-auto tabular-nums">{etb(e.amount_etb)}</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-xs text-muted-foreground">Paid twice a month (after the 15th and the last day), net of refunds and deductions — below, or from{" "}
                  {can("finance.payouts") ? <Link href="/admin/finance" className="text-primary hover:underline">Users → Payouts due</Link> : "Users → Payouts due"}.</p>
              </>
            )}
          </Panel>
          {ctx.role === "super_admin" && ctx.permissions.has("refunds.manage") && <EarningAdjust party="partner" id={id} />}
          <Panel title="Payments">
            <Table scroll height="max-h-96" head={["Paid", "Amount", "Orders", "Reference", "Note"]} empty="No payments yet.">
              {(payouts ?? []).map((p) => (
                <tr key={p.id}>
                  <Td className="text-xs">{formatDateTime(p.paid_at, "en")}</Td>
                  <Td className="tabular-nums">{etb(p.amount_etb)}</Td>
                  <Td className="tabular-nums">{p.orders}</Td>
                  <Td>{p.reference ?? "—"}</Td>
                  <Td className="text-xs">{p.note ?? ""}</Td>
                </tr>
              ))}
            </Table>
          </Panel>
        </div>
      )}
      {tab === "billing" && can("billing.manage") && <ShopBillingTab id={id} />}
      {tab === "documents" && can("documents.manage") && (
        <div className="space-y-6" data-testid="shop-documents">
          <Panel title="Licence & owner ID" className="max-w-4xl">
            <dl className="grid gap-1 text-sm sm:grid-cols-[12rem_1fr]" data-testid="shop-legal-summary">
              <dt className="text-muted-foreground">Business licence</dt><dd>{legal?.business_licence_number ?? "—"} · expires <ExpiryBadge date={legal?.licence_expiry ?? null} /></dd>
              <dt className="text-muted-foreground">Owner</dt><dd>{legal?.owner_full_name ?? "—"}{legal?.owner_id_type ? ` · ${legal.owner_id_type === "fayda" ? "Fayda" : "Passport"} expires ` : ""}{legal?.owner_id_type && <ExpiryBadge date={legal.owner_id_expiry} />}</dd>
            </dl>
          </Panel>
          <Panel title="Documents" className="max-w-4xl">
            <DocumentList supabase={supabase} docs={docs} target={{ shopId: id }} kinds={SHOP_KINDS} />
          </Panel>
        </div>
      )}
    </>
  );
}
