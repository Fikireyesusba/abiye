import type { Metadata } from "next";
import { getAppLang } from "@/lib/i18n/app-lang";
import { makeT } from "@/lib/i18n/app-text";
import Image from "next/image";
import Link from "next/link";
import { Plus, Tag } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { productBadge, type MerchantProduct } from "@/components/business/merchant-product";
import { Button } from "@/components/ui/button";
import { requirePermission } from "@/lib/auth/guards";
import { formatETB, toSantim } from "@/lib/money";
import { publicImageUrl } from "@/lib/storage";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "My products" };

/** Abiye Business → My products (marketplace shops): what the shop sells, with its approval state. */
export default async function BusinessProductsPage({ searchParams }: PageProps<"/business/products">) {
  await requirePermission("partner.own");
  const lang = await getAppLang();
  const t = makeT(lang);
  const supabase = await createSupabaseServerClient();
  const [{ data: me }, { data, error }, { data: access }] = await Promise.all([supabase.rpc("partner_me"), supabase.rpc("merchant_products"), supabase.rpc("merchant_access")]);
  const canEdit = (access as { can_manage_products?: boolean } | null)?.can_manage_products === true;
  const m = (me ?? {}) as { sells?: boolean; selling_live?: boolean; commission_pct?: number };
  if (!m.sells || error) {
    return <p className="rounded-xl border bg-card p-6 text-center text-muted-foreground" data-testid="not-seller">{t("Your shop is not set up to sell on Abiye yet. Contact the Abiye office.")}</p>;
  }
  const list = (data ?? []) as MerchantProduct[];
  const removed = (await searchParams).removed === "1";
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <h1 className="flex-1 text-xl font-semibold">{t("My products")}</h1>
        <Button asChild size="sm" variant="outline"><Link href="/business/products/promotions" data-testid="promotions-link"><Tag /> {t("Promotions")}</Link></Button>
        {canEdit && <Button asChild size="sm"><Link href="/business/products/new" data-testid="add-product"><Plus /> {t("Add product")}</Link></Button>}
      </div>
      {!canEdit && <p className="rounded-md border bg-muted/40 p-3 text-sm" data-testid="no-product-rights">{t("Only the shop owner and agents allowed by Abiye can add or edit products. You can update stock. Ask your shop owner if you need this.")}</p>}
      {removed && <p className="rounded-md bg-success/10 p-3 text-sm" role="status">{t("Product removed.")}</p>}
      {!m.selling_live && (
        <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm dark:bg-amber-950/30" data-testid="selling-soon">
          {t("Selling opens soon: you can add products now and Abiye will approve them; customers will see approved products once the marketplace opens.")}
        </p>
      )}
      {list.length === 0 ? (
        <p className="rounded-xl border bg-card p-6 text-center text-sm text-muted-foreground">{t("No products yet — tap Add product.")}</p>
      ) : (
        <ul className="divide-y rounded-xl border bg-card" data-testid="merchant-products">
          {list.map((p) => {
            const img = p.images.find((i) => i.is_primary) ?? p.images[0];
            return (
              <li key={p.id}>
                <Link href={`/business/products/${p.id}`} className="flex items-center gap-3 p-3 hover:bg-muted/50">
                  <span className="relative size-14 shrink-0 overflow-hidden rounded-md bg-muted">
                    {img && <Image src={publicImageUrl("product-images", img.path) ?? ""} alt="" fill sizes="56px" className="object-cover" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{p.name_en}</span>
                    {p.sku && <span className="block font-mono text-[11px] text-muted-foreground" data-testid="product-sku">{t("ID")} {p.sku}</span>}
                    <span className="block text-xs text-muted-foreground">{formatETB(toSantim(Number(p.sale_price_etb ?? p.price_etb)), lang)} · {t("{n} in stock", { n: p.stock_quantity })}</span>
                    <span className="mt-1 flex flex-wrap gap-1">{productBadge(p, t)}{p.change && <Badge variant="outline">{t("change waiting")}</Badge>}</span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
