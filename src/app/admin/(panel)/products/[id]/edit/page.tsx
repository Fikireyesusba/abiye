import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { ActionForm } from "@/components/admin/action-form";
import { ImageManager } from "@/components/admin/image-manager";
import { ProductForm } from "@/components/admin/product-form";
import { PageHeader, Panel, SubTabs, pickTab } from "@/components/admin/ui";
import { deleteProduct, setProductStatus } from "@/lib/admin/catalog-actions";
import { ProductTakeDown } from "@/components/admin/product-takedown";
import { canEdit } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/guards";
import { first } from "@/lib/catalog/search";
import { formatETB, toSantim } from "@/lib/money";
import { isGuid } from "@/lib/orders/access";
import { publicImageUrl } from "@/lib/storage";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Edit product" };

export default async function EditProductPage({ params, searchParams }: PageProps<"/admin/products/[id]/edit">) {
  const ctx = await requirePermission("products.manage");
  const { id } = await params;
  if (!isGuid(id)) notFound();
  const supabase = await createSupabaseServerClient();
  const [{ data: product }, { data: categories }] = await Promise.all([
    supabase.from("products").select("*, shop:partner_shops(name, is_house), images:product_images(id, storage_path, is_primary, sort_order)").eq("id", id).maybeSingle(),
    supabase.from("categories").select("id, name_en, department, parent_id, dept:departments(name_en, sort_order, sells_products)").order("sort_order"),
  ]);
  if (!product) notFound();
  const images = [...product.images].sort((a, b) => a.sort_order - b.sort_order)
    .map((i) => ({ id: i.id, is_primary: i.is_primary, url: publicImageUrl("product-images", i.storage_path)! }));

  const shopLine = `Shop: ${product.shop?.name ?? "—"}${product.shop?.is_house ? " (own store)" : ""}`;
  const viewLink = product.status === "active" && <Link href={`/products/${product.slug}`} target="_blank" className="inline-flex items-center gap-1 text-sm text-primary hover:underline">View in shop <ExternalLink className="size-3.5" /></Link>;

  // Partner shop products: staff only look. The shop changes them in the Business app; changes come to Product approvals.
  if (!product.shop?.is_house) {
    // The staff member who created it adds its photos during the first 24 hours.
    const photosOpen = product.created_by === ctx.userId && Date.parse(product.created_at) > new Date().getTime() - 24 * 3600 * 1000;
    const etb = (v: number) => formatETB(toSantim(Number(v)), "en");
    return (
      <>
        <Link href="/admin/products" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> Products</Link>
        <PageHeader title={product.name_en} description={`${shopLine} · SKU ${product.sku}`} actions={viewLink} />
        {first((await searchParams).created) && <p className="mb-4 rounded-md bg-success/10 p-3 text-sm text-success">Product created for {product.shop?.name}. Add its photos below.</p>}
        <p className="mb-4 rounded-md border border-warning/40 bg-warning/10 p-3 text-sm" data-testid="product-read-only">
          This product belongs to the partner shop <strong>{product.shop?.name ?? "—"}</strong>. Staff can change only Abiye shop products —
          the shop changes its own products in the Abiye Business app, and new products and changes come to{" "}
          <Link href="/admin/product-approvals" className="text-primary underline">Product approvals</Link>.
        </p>
        <div className="grid gap-4 lg:grid-cols-2">
          <Panel title="Details">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
              <dt className="text-muted-foreground">Name (Amharic)</dt><dd>{product.name_am}</dd>
              <dt className="text-muted-foreground">Status</dt><dd>{product.status}</dd>
              <dt className="text-muted-foreground">Price</dt><dd>{etb(product.price_etb)}{product.sale_price_etb !== null && <> · sale {etb(product.sale_price_etb)}</>}</dd>
              <dt className="text-muted-foreground">Stock</dt><dd>{product.track_inventory ? product.stock_quantity : "not tracked"}</dd>
            </dl>
            {product.description_en && <p className="mt-3 whitespace-pre-line text-sm text-muted-foreground">{product.description_en}</p>}
          </Panel>
          {canEdit(ctx, "products.approve") && product.status !== "archived" && (product.taken_down_at || product.review_status === "approved") && (
            <Panel title="On the website" className="lg:col-span-2">
              {product.taken_down_at && <p className="mb-2 text-sm" data-testid="product-taken-down">Removed by Abiye. {product.review_note}</p>}
              <ProductTakeDown id={product.id} takenDown={!!product.taken_down_at} />
            </Panel>
          )}
          <Panel title="Images">
            {photosOpen ? (
              <div data-testid="partner-photos-open">
                <ImageManager productId={product.id} images={images} />
              </div>
            ) : images.length === 0 ? <p className="text-sm text-muted-foreground">No images.</p> : (
              <div className="flex flex-wrap gap-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {images.map((i) => <img key={i.id} src={i.url} alt="" className="size-24 rounded-md border object-cover" />)}
              </div>
            )}
          </Panel>
        </div>
      </>
    );
  }

  const sp = await searchParams;
  const TABS = [{ key: "details", label: "Details" }, { key: "images", label: "Images", count: images.length }, { key: "visibility", label: "Visibility" }];
  // Right after creating a product: add its images.
  const tab = sp.tab ? pickTab(TABS, sp.tab) : first(sp.created) ? "images" : "details";

  return (
    <>
      <Link href="/admin/products" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> Products</Link>
      <PageHeader title={product.name_en} description={`${shopLine} · SKU ${product.sku} · stock ${product.track_inventory ? product.stock_quantity : "not tracked"} (change in Inventory)`}
        actions={viewLink} />
      {first(sp.created) && <p className="mb-4 rounded-md bg-success/10 p-3 text-sm text-success">Product created. Add images below, then set it to Active.</p>}
      <SubTabs base={`/admin/products/${product.id}/edit`} tabs={TABS} active={tab} />
      {tab === "details" && <Panel title="Details"><ProductForm values={product} categories={categories ?? []} /></Panel>}
      {tab === "images" && <Panel title="Images"><ImageManager productId={product.id} images={images} /></Panel>}
      {tab === "visibility" && (
        <Panel title="Visibility" className="max-w-md">
          <div className="space-y-3">
            {product.status !== "archived" ? (
              <ActionForm action={setProductStatus} hidden={{ id: product.id, status: "archived" }} submitLabel="Archive product" variant="outline"
                confirm="Archive this product? It disappears from the shop; order history is kept." className="[&_button]:w-full" />
            ) : (
              <ActionForm action={setProductStatus} hidden={{ id: product.id, status: "draft" }} submitLabel="Restore as draft" variant="outline" className="[&_button]:w-full" />
            )}
            <ActionForm action={deleteProduct} hidden={{ id: product.id }} submitLabel="Delete permanently" variant="outline"
              confirm="Delete permanently? Only possible if the product was never ordered." className="border-t pt-3 [&_button]:w-full" />
          </div>
        </Panel>
      )}
    </>
  );
}
