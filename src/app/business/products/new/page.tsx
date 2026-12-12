import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { MerchantProductForm } from "@/components/business/merchant-product-form";
import { requirePermission } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Add product" };

export default async function BusinessNewProductPage() {
  await requirePermission("partner.own");
  const supabase = await createSupabaseServerClient();
  const [{ data: me }, { data: categories }] = await Promise.all([
    supabase.rpc("partner_me"),
    supabase.from("categories").select("id, name_en, department, parent_id").eq("is_active", true).order("sort_order"),
  ]);
  if (!(me as { sells?: boolean } | null)?.sells) {
    return <p className="rounded-xl border bg-card p-6 text-center text-muted-foreground" data-testid="not-seller">Your shop is not set up to sell on Abiye yet. Contact the Abiye office.</p>;
  }
  return (
    <div className="space-y-4">
      <Link href="/business/products" className="inline-flex items-center gap-1 text-sm text-muted-foreground"><ArrowLeft className="size-4" aria-hidden /> My products</Link>
      <h1 className="text-xl font-semibold">Add product</h1>
      <p className="text-sm text-muted-foreground">Fill in the details, then add photos on the next screen.</p>
      <div className="rounded-xl border bg-card p-4"><MerchantProductForm categories={categories ?? []} /></div>
    </div>
  );
}
