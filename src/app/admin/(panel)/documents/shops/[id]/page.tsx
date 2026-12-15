import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { PageHeader, Panel } from "@/components/admin/ui";
import { requirePermission } from "@/lib/auth/guards";
import { isGuid } from "@/lib/orders/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { DocumentList, ExpiryBadge, SHOP_KINDS } from "../../doc-parts";

export const metadata: Metadata = { title: "Shop documents" };

/** One partner shop's documents (business licence, TIN, owner's ID…) and its licence / owner ID expiry dates. */
export default async function ShopDocumentsPage({ params }: PageProps<"/admin/documents/shops/[id]">) {
  await requirePermission("documents.manage");
  const { id } = await params;
  if (!isGuid(id)) notFound();
  const supabase = await createSupabaseServerClient();
  const [{ data: shop }, { data: docs }, { data: legal }] = await Promise.all([
    supabase.from("partner_shops").select("id, name").eq("id", id).maybeSingle(),
    supabase.from("documents").select("id, kind, title, file_path, mime, size_bytes, issued_on, expires_on, notes, created_at").eq("shop_id", id).order("created_at", { ascending: false }),
    supabase.from("shop_legal").select("business_licence_number, licence_expiry, owner_full_name, owner_id_type, owner_id_expiry").eq("shop_id", id).maybeSingle(),
  ]);
  if (!shop) notFound();
  return (
    <>
      <Link href="/admin/documents?tab=shops" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" aria-hidden /> Documents & vehicles</Link>
      <PageHeader title={shop.name} description="Partner shop documents. Licence number, TIN and the owner's details are edited under Partner shops → this shop." />
      <Panel title="Licence & owner ID" className="max-w-4xl">
        <dl className="grid gap-1 text-sm sm:grid-cols-[12rem_1fr]" data-testid="shop-legal-summary">
          <dt className="text-muted-foreground">Business licence</dt><dd>{legal?.business_licence_number ?? "—"} · expires <ExpiryBadge date={legal?.licence_expiry ?? null} /></dd>
          <dt className="text-muted-foreground">Owner</dt><dd>{legal?.owner_full_name ?? "—"}{legal?.owner_id_type ? ` · ${legal.owner_id_type === "fayda" ? "Fayda" : "Passport"} expires ` : ""}{legal?.owner_id_type && <ExpiryBadge date={legal.owner_id_expiry} />}</dd>
        </dl>
      </Panel>
      <Panel title="Documents" className="mt-6 max-w-4xl">
        <DocumentList supabase={supabase} docs={docs ?? []} target={{ shopId: id }} kinds={SHOP_KINDS} />
      </Panel>
    </>
  );
}
