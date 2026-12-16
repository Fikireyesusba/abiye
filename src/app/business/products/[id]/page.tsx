import type { Metadata } from "next";
import { getAppLang } from "@/lib/i18n/app-lang";
import { makeT } from "@/lib/i18n/app-text";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { ActionForm } from "@/components/admin/action-form";
import { fieldClass } from "@/components/admin/ui";
import { productBadge, type MerchantProduct } from "@/components/business/merchant-product";
import { MerchantPhotos } from "@/components/business/merchant-photos";
import { MerchantProductForm } from "@/components/business/merchant-product-form";
import { requirePermission } from "@/lib/auth/guards";
import { setMerchantProductState, setMerchantStock } from "@/lib/business/product-actions";
import { formatDateTime } from "@/lib/datetime";
import { publicImageUrl } from "@/lib/storage";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Product" };

/** One product of the shop: approval state (and the reason when not approved), details, stock, photos, hide / show / remove. */
export default async function BusinessProductPage({ params, searchParams }: PageProps<"/business/products/[id]">) {
  await requirePermission("partner.own");
  const { id } = await params;
  const added = (await searchParams).added === "1";
  const lang = await getAppLang();
  const t = makeT(lang);
  const supabase = await createSupabaseServerClient();
  const [{ data: me }, { data }, { data: categories }, { data: access }] = await Promise.all([
    supabase.rpc("partner_me"),
    supabase.rpc("merchant_products"),
    supabase.from("categories").select("id, name_en, department, parent_id, dept:departments(name_en, sort_order, sells_products)").eq("is_active", true).order("sort_order"),
    supabase.rpc("merchant_access"),
  ]);
  const canEdit = (access as { can_manage_products?: boolean } | null)?.can_manage_products === true;
  const p = ((data ?? []) as MerchantProduct[]).find((x) => x.id === id);
  const shopId = (me as { shop_id?: string } | null)?.shop_id;
  if (!p || !shopId) notFound();
  const live = !!p.approved_at;
  const pending = (p.change?.changes ?? {}) as Record<string, unknown>;
  return (
    <div className="space-y-4">
      <Link href="/business/products" className="inline-flex items-center gap-1 text-sm text-muted-foreground"><ArrowLeft className="size-4" aria-hidden /> {t("My products")}</Link>
      <div className="flex items-start gap-2">
        <div className="flex-1">
          <h1 className="text-xl font-semibold">{p.name_en}</h1>
          {p.sku && <p className="font-mono text-xs text-muted-foreground" data-testid="product-sku">{t("Product ID")} {p.sku} · {t("linked to your shop")}</p>}
        </div>
        <span data-testid="product-state">{productBadge(p, t)}</span>
      </div>
      {added && <p className="rounded-md bg-success/10 p-3 text-sm" role="status">{t("Sent to Abiye for approval. Add photos below — customers see the product once it is approved.")}</p>}
      {p.review_status === "rejected" && p.review_note && (
        <p className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm" data-testid="review-note">
          <span className="font-medium">{t("Not approved:")}</span> {p.review_note}<span className="block text-xs text-muted-foreground">{t("Fix it and save to send it again.")}</span>
        </p>
      )}
      {p.change && (
        <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm dark:bg-amber-950/30" data-testid="change-waiting">
          {t("A change is waiting for approval (sent {date}).", { date: formatDateTime(p.change.created_at, lang) })}
          {Object.keys(pending).length > 0 && <span className="block text-xs text-muted-foreground">{t("New:")} {String(pending.name_en ?? "")}{pending.price_etb ? ` · ${pending.price_etb} ${lang === "am" ? "ብር" : "ETB"}` : ""}</span>}
        </p>
      )}
      {!p.change && p.last_rejected_change?.note && live && (
        <p className="rounded-md bg-muted p-3 text-xs text-muted-foreground">{t("Last change not approved:")} {p.last_rejected_change.note}</p>
      )}

      {!canEdit && <p className="rounded-md border bg-muted/40 p-3 text-sm" data-testid="no-product-rights">{t("Only the shop owner and agents allowed by Abiye can add or edit products. You can update stock. Ask your shop owner if you need this.")}</p>}
      {canEdit && <section className="space-y-2 rounded-xl border bg-card p-4">
        <h2 className="font-medium">{t("Photos")}</h2>
        <MerchantPhotos shopId={shopId} productId={p.id}
          images={p.images.map((i) => ({ id: i.id, url: publicImageUrl("product-images", i.path) ?? "", is_primary: i.is_primary, approved: i.approved }))} />
      </section>}

      <section className="space-y-2 rounded-xl border bg-card p-4">
        <h2 className="font-medium">{t("Stock")}</h2>
        <ActionForm action={setMerchantStock} hidden={{ productId: p.id }} submitLabel="Update stock" locked={false} className="flex items-end gap-2 space-y-0">
          <label className="flex-1 space-y-1 text-sm"><span className="text-muted-foreground">{t("In stock now (changes at once)")}</span>
            <input name="stock_quantity" type="number" min={0} max={100000} step={1} required defaultValue={p.stock_quantity} inputMode="numeric" className={fieldClass} aria-label={t("Stock")} />
          </label>
        </ActionForm>
      </section>

      {canEdit && <>
      <section className="space-y-2 rounded-xl border bg-card p-4">
        <h2 className="font-medium">{t("Details")}</h2>
        <MerchantProductForm live={live} categories={categories ?? []} values={{
          id: p.id, name_en: p.name_en, name_am: p.name_am, description_en: p.description_en, description_am: p.description_am,
          brand: p.brand, audience: p.audience, category_id: p.category_id, price_etb: p.price_etb, sale_price_etb: p.sale_price_etb,
        }} />
      </section>

      <section className="flex flex-wrap gap-2 rounded-xl border bg-card p-4">
        {p.review_status === "approved" && p.status === "active" && (
          <ActionForm action={setMerchantProductState} hidden={{ productId: p.id, state: "hidden" }} submitLabel="Hide from customers" variant="outline" className="space-y-0" />
        )}
        {p.review_status === "approved" && p.status === "draft" && (
          <ActionForm action={setMerchantProductState} hidden={{ productId: p.id, state: "listed" }} submitLabel="Show to customers" className="space-y-0" />
        )}
        <ActionForm action={setMerchantProductState} hidden={{ productId: p.id, state: "removed" }} submitLabel="Remove product" variant="destructive"
          confirm="Remove this product? Customers will no longer see it." className="space-y-0" />
      </section>
      </>}
    </div>
  );
}
