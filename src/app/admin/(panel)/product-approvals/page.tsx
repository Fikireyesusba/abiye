import type { Metadata } from "next";
import { Searchable } from "@/components/admin/searchable";
import { AUDIENCE_LABEL, type Audience } from "@/lib/catalog/audience";
import Image from "next/image";
import Link from "next/link";
import { ActionForm } from "@/components/admin/action-form";
import { PageHeader, Panel, SubTabs, fieldClass, pickTab } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { reviewNewProduct, reviewProductChange } from "@/lib/admin/product-approval-actions";
import { requirePermission } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/datetime";
import { formatETB, toSantim } from "@/lib/money";
import { publicImageUrl } from "@/lib/storage";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Product approvals" };
const forLabel = (v: unknown) => (v ? AUDIENCE_LABEL[v as Audience] ?? String(v) : "Everyone");
const etb = (n: unknown) => (n === null || n === undefined || n === "" ? "—" : formatETB(toSantim(Number(n))));

type NewItem = { id: string; shop: string; name_en: string; name_am: string; description_en: string; description_am: string; brand: string | null;
  audience: Audience | null; category: string; price_etb: number; sale_price_etb: number | null; stock_quantity: number; submitted_at: string; images: string[] };
type Fields = { name_en?: string; name_am?: string; description_en?: string; description_am?: string; brand?: string | null; audience?: Audience | null; category?: string;
  price_etb?: number; sale_price_etb?: number | null };
type ChangeItem = { id: string; product_id: string; slug: string; shop: string; created_at: string; current: Fields; changes: Fields; new_images: string[] };

const LABELS: [keyof Fields, string, boolean?][] = [
  ["name_en", "Name (English)"], ["name_am", "Name (Amharic)"], ["brand", "Brand"], ["audience", "For"], ["category", "Category"],
  ["price_etb", "Price", true], ["sale_price_etb", "Sale price", true], ["description_en", "Description (English)"], ["description_am", "Description (Amharic)"],
];

function Photos({ paths, label }: { paths: string[]; label: string }) {
  if (!paths.length) return <p className="text-xs text-muted-foreground">No photos.</p>;
  return (
    <ul className="flex flex-wrap gap-2" aria-label={label}>
      {paths.map((p) => (
        <li key={p} className="relative size-24 overflow-hidden rounded-md border bg-muted">
          <a href={publicImageUrl("product-images", p) ?? "#"} target="_blank" rel="noopener noreferrer">
            <Image src={publicImageUrl("product-images", p) ?? ""} alt="" fill sizes="96px" className="object-cover" />
          </a>
        </li>
      ))}
    </ul>
  );
}

function Decide({ id, action }: { id: string; action: typeof reviewNewProduct }) {
  return (
    <div className="flex flex-wrap items-start gap-3 border-t pt-3">
      <ActionForm action={action} hidden={{ id, decision: "approve" }} submitLabel="Approve" className="space-y-0" />
      <ActionForm action={action} hidden={{ id, decision: "reject" }} submitLabel="Reject" variant="outline" className="flex min-w-64 flex-1 flex-wrap items-start gap-2 space-y-0">
        <input name="note" required minLength={3} maxLength={500} placeholder="Reason for the shop (required to reject)" aria-label="Reason" className={`${fieldClass} min-w-0 flex-1`} />
      </ActionForm>
    </div>
  );
}

/** Marketplace: what shops sent — new products, changes to live products, new photos. Nothing shows to customers before approval. */
export default async function ProductApprovalsPage({ searchParams }: PageProps<"/admin/product-approvals">) {
  await requirePermission("products.approve");
  const { data } = await (await createSupabaseServerClient()).rpc("admin_product_approvals");
  const d = (data ?? {}) as { new?: NewItem[]; changes?: ChangeItem[] };
  const fresh = d.new ?? [];
  const changes = d.changes ?? [];
  const TABS = [{ key: "new", label: "New products", count: fresh.length }, { key: "changes", label: "Changes & photos", count: changes.length }] as const;
  const tab = pickTab(TABS, (await searchParams).tab);
  return (
    <>
      <PageHeader title="Product approvals" />
      <SubTabs base="/admin/product-approvals" tabs={TABS} active={tab} />
      {tab === "new" && (
        <Searchable scroll>
        <div className="space-y-4" data-testid="approvals-new">
          {fresh.length === 0 && <p className="rounded-xl border bg-card p-6 text-center text-sm text-muted-foreground">Nothing waiting.</p>}
          {fresh.map((p) => (
            <Panel key={p.id} row title={p.name_en} actions={<Badge variant="secondary" data-facet="Shop">{p.shop}</Badge>}>
              <div className="space-y-3 text-sm" data-product={p.id}>
                <Photos paths={p.images} label="Photos" />
                <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[10rem_1fr]">
                  <dt className="text-muted-foreground">Amharic name</dt><dd>{p.name_am}</dd>
                  <dt className="text-muted-foreground">Category</dt><dd>{p.category}</dd>
                  {p.brand && <><dt className="text-muted-foreground">Brand</dt><dd>{p.brand}</dd></>}
                  <dt className="text-muted-foreground">For</dt><dd data-testid="approval-audience">{p.audience ? AUDIENCE_LABEL[p.audience] : "Everyone"}</dd>
                  <dt className="text-muted-foreground">Price</dt><dd>{etb(p.price_etb)}{p.sale_price_etb ? ` → sale ${etb(p.sale_price_etb)}` : ""}</dd>
                  <dt className="text-muted-foreground">Stock</dt><dd>{p.stock_quantity}</dd>
                  <dt className="text-muted-foreground">Sent</dt><dd>{formatDateTime(p.submitted_at, "en")}</dd>
                </dl>
                {p.description_en && <p className="whitespace-pre-line rounded-md bg-muted/50 p-3">{p.description_en}</p>}
                {p.description_am && <p className="whitespace-pre-line rounded-md bg-muted/50 p-3">{p.description_am}</p>}
                <Decide id={p.id} action={reviewNewProduct} />
              </div>
            </Panel>
          ))}
        </div>
        </Searchable>
      )}
      {tab === "changes" && (
        <Searchable scroll>
        <div className="space-y-4" data-testid="approvals-changes">
          {changes.length === 0 && <p className="rounded-xl border bg-card p-6 text-center text-sm text-muted-foreground">Nothing waiting.</p>}
          {changes.map((c) => {
            const rows = LABELS.filter(([k]) => k in c.changes && String(c.changes[k] ?? "") !== String(c.current[k] ?? ""));
            return (
              <Panel key={c.id} row title={c.current.name_en ?? "Product"} actions={<Badge variant="secondary" data-facet="Shop">{c.shop}</Badge>}>
                <div className="space-y-3 text-sm" data-change={c.id}>
                  <p className="text-xs text-muted-foreground">Sent {formatDateTime(c.created_at, "en")} · <Link href={`/products/${c.slug}`} target="_blank" className="text-primary hover:underline">live page</Link></p>
                  {rows.length > 0 && (
                    <table className="w-full text-left text-sm">
                      <thead><tr className="text-xs text-muted-foreground"><th className="py-1 pr-3 font-normal">Field</th><th className="py-1 pr-3 font-normal">Now</th><th className="py-1 font-normal">New</th></tr></thead>
                      <tbody className="divide-y">
                        {rows.map(([k, label, money]) => (
                          <tr key={k} className="align-top">
                            <td className="py-1.5 pr-3 text-muted-foreground">{label}</td>
                            <td className="py-1.5 pr-3 whitespace-pre-line line-through decoration-destructive/50">{money ? etb(c.current[k]) : k === "audience" ? forLabel(c.current[k]) : String(c.current[k] ?? "—")}</td>
                            <td className="py-1.5 whitespace-pre-line font-medium">{money ? etb(c.changes[k]) : k === "audience" ? forLabel(c.changes[k]) : String(c.changes[k] ?? "—")}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                  {rows.length === 0 && c.new_images.length === 0 && <p className="text-muted-foreground">No differences (the shop re-sent the same details).</p>}
                  {c.new_images.length > 0 && <div className="space-y-1"><p className="font-medium">New photos</p><Photos paths={c.new_images} label="New photos" /></div>}
                  <Decide id={c.id} action={reviewProductChange} />
                </div>
              </Panel>
            );
          })}
        </div>
        </Searchable>
      )}
    </>
  );
}
