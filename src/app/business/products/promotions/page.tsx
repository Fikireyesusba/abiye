import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { ActionForm } from "@/components/admin/action-form";
import { fieldClass } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { requirePermission } from "@/lib/auth/guards";
import { endShopPromotion, saveShopPromotion } from "@/lib/business/promotion-actions";
import { formatDate, toZoneInput } from "@/lib/datetime";
import { getAppLang } from "@/lib/i18n/app-lang";
import { makeT } from "@/lib/i18n/app-text";
import { formatETB, toSantim } from "@/lib/money";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Promotions" };

export type ShopPromo = {
  id: string; title: string; code: string; discount_type: "percent" | "fixed"; discount_value: number; product_id: string | null; product: string | null;
  min_order_etb: number; max_redemptions: number | null; starts_at: string | null; ends_at: string; review_status: string; review_note: string | null;
  status: "pending" | "rejected" | "live" | "scheduled" | "ended" | "revoked"; revoked_reason: string | null; used: number; discount_total_etb: number;
};
type T = ReturnType<typeof makeT>;
const STATUS: Record<ShopPromo["status"], { label: string; variant: "warning" | "destructive" | "success" | "info" | "secondary" }> = {
  pending: { label: "Waiting for approval", variant: "warning" }, rejected: { label: "Rejected", variant: "destructive" },
  live: { label: "Live", variant: "success" }, scheduled: { label: "Starts later", variant: "info" },
  ended: { label: "Ended", variant: "secondary" }, revoked: { label: "Stopped by Abiye", variant: "destructive" },
};

function PromoFields({ t, products, p }: { t: T; products: { id: string; name_en: string }[]; p?: ShopPromo }) {
  const day = (iso: string | null | undefined) => toZoneInput(iso).slice(0, 10);
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="space-y-1 text-sm sm:col-span-2"><span className="font-medium">{t("Title (for you and Abiye)")}</span>
        <input name="title" required minLength={3} maxLength={80} defaultValue={p?.title} className={fieldClass} placeholder={t("e.g. Holiday sale")} /></label>
      <label className="space-y-1 text-sm"><span className="font-medium">{t("Promo code")}</span>
        <input name="code" required pattern="[A-Za-z0-9_\-]{3,30}" maxLength={30} defaultValue={p?.code} className={`${fieldClass} font-mono uppercase`} placeholder="HOLIDAY10" /></label>
      <div className="grid grid-cols-[1fr_7rem] gap-2">
        <label className="space-y-1 text-sm"><span className="font-medium">{t("Discount")}</span>
          <input name="discount_value" type="number" required min={1} step="0.01" max={1000000} defaultValue={p?.discount_value} className={fieldClass} /></label>
        <label className="space-y-1 text-sm"><span className="font-medium">{t("Type")}</span>
          <select name="discount_type" defaultValue={p?.discount_type ?? "percent"} className={fieldClass}>
            <option value="percent">%</option><option value="fixed">ETB</option>
          </select></label>
      </div>
      <label className="space-y-1 text-sm sm:col-span-2"><span className="font-medium">{t("Products")}</span>
        <select name="product_id" defaultValue={p?.product_id ?? ""} className={fieldClass}>
          <option value="">{t("All my products")}</option>
          {products.map((x) => <option key={x.id} value={x.id}>{x.name_en}</option>)}
        </select></label>
      <label className="space-y-1 text-sm"><span className="font-medium">{t("Starts (optional)")}</span>
        <input name="starts_on" type="date" defaultValue={day(p?.starts_at)} className={fieldClass} /></label>
      <label className="space-y-1 text-sm"><span className="font-medium">{t("Ends")}</span>
        <input name="ends_on" type="date" required defaultValue={day(p?.ends_at)} className={fieldClass} /></label>
      <label className="space-y-1 text-sm"><span className="font-medium">{t("Minimum order (ETB, optional)")}</span>
        <input name="min_order_etb" type="number" min={0} step="0.01" defaultValue={p && Number(p.min_order_etb) > 0 ? p.min_order_etb : ""} className={fieldClass} /></label>
      <label className="space-y-1 text-sm"><span className="font-medium">{t("Maximum uses (optional)")}</span>
        <input name="max_redemptions" type="number" min={1} max={100000} step={1} defaultValue={p?.max_redemptions ?? ""} className={fieldClass} /></label>
    </div>
  );
}

/**
 * Abiye Business → My products → Promotions: the shop owner's promo codes for the shop's own products.
 * Abiye approves each code; the discount comes off the shop's share (commission on the price after the discount).
 */
export default async function BusinessPromotionsPage() {
  await requirePermission("partner.own");
  const lang = await getAppLang();
  const t = makeT(lang);
  const supabase = await createSupabaseServerClient();
  const [{ data: me }, { data: promos, error }, { data: prods }] = await Promise.all([
    supabase.rpc("partner_me"), supabase.rpc("merchant_promotions"), supabase.rpc("merchant_products"),
  ]);
  const m = (me ?? {}) as { sells?: boolean; is_owner?: boolean; commission_pct?: number };
  const back = <Link href="/business/products" className="inline-flex items-center gap-1 text-sm text-primary hover:underline"><ArrowLeft className="size-4" aria-hidden />{t("My products")}</Link>;
  if (!m.sells || error) {
    return <div className="space-y-4">{back}<p className="rounded-xl border bg-card p-6 text-center text-muted-foreground" data-testid="not-seller">{t("Your shop is not set up to sell on Abiye yet. Contact the Abiye office.")}</p></div>;
  }
  const owner = m.is_owner === true;
  const list = (promos ?? []) as unknown as ShopPromo[];
  const products = ((prods ?? []) as { id: string; name_en: string; status: string }[]).filter((p) => p.status !== "archived");
  const money = (n: number | string) => formatETB(toSantim(Number(n)), lang);
  return (
    <div className="space-y-5" data-testid="shop-promotions">
      {back}
      <h1 className="text-xl font-semibold">{t("Promotions")}</h1>
      <p className="text-sm text-muted-foreground">
        {t("Give customers a promo code for your products. Abiye checks each code before it works. The discount comes off your share: Abiye's commission is on the price after the discount.")}
      </p>

      {owner ? (
        <details className="rounded-xl border bg-card p-4" open={list.length === 0}>
          <summary className="cursor-pointer font-medium">{t("New promotion")}</summary>
          <div className="mt-3" data-testid="shop-promo-form">
            <ActionForm action={saveShopPromotion} hidden={{ id: "" }} submitLabel={t("Send for approval")} resetOnSuccess keepSuccess>
              <PromoFields t={t} products={products} />
              <p className="text-xs text-muted-foreground">{t("Example: 10% off a 1,000 ETB item — the customer pays 900 ETB; you receive 900 ETB minus Abiye's commission ({pct}%).", { pct: Number(m.commission_pct ?? 0) })}</p>
            </ActionForm>
          </div>
        </details>
      ) : (
        <p className="rounded-md border bg-muted/40 p-3 text-sm" data-testid="promo-owner-only">{t("Only the shop owner can create or end promotions.")}</p>
      )}

      {list.length === 0 ? <p className="rounded-xl border border-dashed py-10 text-center text-sm text-muted-foreground">{t("No promotions yet.")}</p> : (
        <ul className="space-y-3">
          {list.map((p) => {
            const st = STATUS[p.status];
            return (
              <li key={p.id} className="space-y-2 rounded-xl border bg-card p-4 text-sm" data-testid="shop-promo-row" data-code={p.code}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{p.title}</span>
                  <Badge variant="outline" className="font-mono">{p.code}</Badge>
                  <Badge variant={st.variant} data-testid="shop-promo-status">{t(st.label)}</Badge>
                </div>
                <p className="text-muted-foreground">
                  {p.discount_type === "percent" ? t("{n}% off", { n: Number(p.discount_value) }) : t("{amount} off", { amount: money(p.discount_value) })}
                  {" · "}{p.product ?? t("All my products")}
                  {Number(p.min_order_etb) > 0 && ` · ${t("minimum {amount}", { amount: money(p.min_order_etb) })}`}
                </p>
                <p className="text-xs text-muted-foreground">
                  {p.starts_at ? formatDate(p.starts_at, lang) : t("from approval")} → {formatDate(p.ends_at, lang)}
                  {" · "}{t("used {n}", { n: p.used })}{p.max_redemptions ? ` / ${p.max_redemptions}` : ""}
                  {Number(p.discount_total_etb) > 0 && ` · ${t("{amount} given as discount", { amount: money(p.discount_total_etb) })}`}
                </p>
                {p.status === "rejected" && p.review_note && <p className="rounded-md bg-destructive/10 p-2 text-sm" data-testid="shop-promo-reason">{t("Reason")}: {p.review_note}</p>}
                {p.status === "revoked" && p.revoked_reason && <p className="rounded-md bg-destructive/10 p-2 text-sm">{t("Reason")}: {p.revoked_reason}</p>}
                {owner && (p.status === "pending" || p.status === "rejected") && (
                  <details>
                    <summary className="cursor-pointer text-primary">{t("Change and send again")}</summary>
                    <ActionForm action={saveShopPromotion} hidden={{ id: p.id }} submitLabel={t("Send for approval")} className="mt-3 space-y-3">
                      <PromoFields t={t} products={products} p={p} />
                    </ActionForm>
                  </details>
                )}
                {owner && p.status !== "ended" && p.status !== "revoked" && (
                  <div data-testid="shop-promo-end">
                    <ActionForm action={endShopPromotion} hidden={{ id: p.id }} variant="outline" size="sm"
                      submitLabel={p.status === "pending" || p.status === "rejected" ? t("Withdraw") : t("End now")}
                      confirm={p.status === "pending" || p.status === "rejected" ? t("Withdraw this promotion?") : t("End this promotion now? The code stops working at once.")} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
