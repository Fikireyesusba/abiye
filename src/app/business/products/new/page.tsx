import type { Metadata } from "next";
import { getAppLang } from "@/lib/i18n/app-lang";
import { makeT } from "@/lib/i18n/app-text";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { MerchantProductForm } from "@/components/business/merchant-product-form";
import { requirePermission } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Add product" };

export default async function BusinessNewProductPage() {
  await requirePermission("partner.own");
  const t = makeT(await getAppLang());
  const supabase = await createSupabaseServerClient();
  const [{ data: me }, { data: categories }, { data: access }] = await Promise.all([
    supabase.rpc("partner_me"),
    supabase.from("categories").select("id, name_en, department, parent_id, dept:departments(name_en, sort_order, sells_products)").eq("is_active", true).order("sort_order"),
    supabase.rpc("merchant_access"),
  ]);
  if ((access as { can_manage_products?: boolean } | null)?.can_manage_products !== true) {
    return <p className="rounded-md border bg-muted/40 p-3 text-sm" data-testid="no-product-rights">{t("Only the shop owner and agents allowed by Abiye can add or edit products. You can update stock. Ask your shop owner if you need this.")}</p>;
  }
  if (!(me as { sells?: boolean } | null)?.sells) {
    return <p className="rounded-xl border bg-card p-6 text-center text-muted-foreground" data-testid="not-seller">{t("Your shop is not set up to sell on Abiye yet. Contact the Abiye office.")}</p>;
  }
  return (
    <div className="space-y-4">
      <Link href="/business/products" className="inline-flex items-center gap-1 text-sm text-muted-foreground"><ArrowLeft className="size-4" aria-hidden /> {t("My products")}</Link>
      <h1 className="text-xl font-semibold">{t("Add product")}</h1>
      <p className="text-sm text-muted-foreground">{t("Fill in the details, then add photos on the next screen.")}</p>
      <div className="rounded-xl border bg-card p-4"><MerchantProductForm categories={categories ?? []} /></div>
    </div>
  );
}
