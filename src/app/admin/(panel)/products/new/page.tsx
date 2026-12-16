import type { Metadata } from "next";
import { ProductForm } from "@/components/admin/product-form";
import { PageHeader, Panel } from "@/components/admin/ui";
import { requirePermission } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "New product" };

export default async function NewProductPage() {
  const ctx = await requirePermission("products.manage");
  const supabase = await createSupabaseServerClient();
  const [{ data: categories }, { data: shops }] = await Promise.all([
    supabase.from("categories").select("id, name_en, department, parent_id, dept:departments(name_en, sort_order, sells_products)").eq("is_active", true).order("sort_order"),
    ctx.permissions.has("products.approve")
      ? supabase.from("partner_shops").select("id, name, sells").eq("is_house", false).eq("is_active", true).order("name")
      : Promise.resolve({ data: [] as { id: string; name: string; sells: boolean }[] }),
  ]);
  return (
    <>
      <PageHeader title="New product" description="Choose the shop the product belongs to. Add images after creating the product." />
      <Panel><ProductForm categories={categories ?? []} shops={shops ?? []} /></Panel>
    </>
  );
}
