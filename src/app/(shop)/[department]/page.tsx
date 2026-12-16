import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getLocale } from "next-intl/server";
import { Catalog } from "@/components/shop/catalog";
import { departmentName, departmentText, getShopDepartments } from "@/lib/catalog/departments";

/** A product department's page (/cosmetics, /electronics, …): departments are managed in Admin → Categories → Departments. */
async function findDepartment(key: string) {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(key) || key.length > 40) return null;
  return (await getShopDepartments()).find((d) => d.key === key) ?? null;
}

export async function generateMetadata({ params }: PageProps<"/[department]">): Promise<Metadata> {
  const [d, locale] = await Promise.all([findDepartment((await params).department), getLocale()]);
  return d ? { title: departmentName(d, locale) } : {};
}

export default async function DepartmentPage({ params, searchParams }: PageProps<"/[department]">) {
  const [d, locale] = await Promise.all([findDepartment((await params).department), getLocale()]);
  if (!d) notFound(); // unknown or hidden department
  return (
    <Catalog
      basePath={`/${d.key}`}
      department={d.key}
      title={departmentName(d, locale)}
      description={departmentText(d, locale) || undefined}
      searchParams={await searchParams}
    />
  );
}
