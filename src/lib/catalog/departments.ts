import "server-only";
import { cache } from "react";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type DepartmentRow = {
  key: string; name_en: string; name_am: string; description_en: string; description_am: string;
  sort_order: number; is_visible: boolean; sells_products: boolean;
};

/** Every department (Admin → Categories → Departments), in menu order. Once per request. */
export const getDepartments = cache(async (): Promise<DepartmentRow[]> => {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.from("departments")
    .select("key, name_en, name_am, description_en, description_am, sort_order, is_visible, sells_products")
    .order("sort_order").order("key");
  return (data ?? []) as DepartmentRow[];
});

/** Product departments shown in the shop (menu, home page, own page). Printing is a service with its own page. */
export async function getShopDepartments(): Promise<DepartmentRow[]> {
  return (await getDepartments()).filter((d) => d.is_visible && d.sells_products);
}

export const departmentName = (d: Pick<DepartmentRow, "name_en" | "name_am">, locale: string) => (locale === "am" && d.name_am) || d.name_en;
export const departmentText = (d: Pick<DepartmentRow, "description_en" | "description_am">, locale: string) => (locale === "am" && d.description_am) || d.description_en;
