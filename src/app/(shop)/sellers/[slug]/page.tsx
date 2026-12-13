import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { MapPin, Store } from "lucide-react";
import { Catalog } from "@/components/shop/catalog";
import { getPublicShop } from "@/lib/catalog/queries";
import { parseSlug } from "@/lib/catalog/search";
import type { Locale } from "@/i18n/config";

async function load(params: Promise<{ slug: string }>) {
  const slug = parseSlug((await params).slug);
  return slug ? getPublicShop(slug) : null;
}

export async function generateMetadata({ params }: PageProps<"/sellers/[slug]">): Promise<Metadata> {
  const [shop, t] = await Promise.all([load(params), getTranslations("seller")]);
  if (!shop) return {};
  return { title: shop.name, description: t("description", { shop: shop.name }) };
}

/** A marketplace shop's page: its approved products (sold through Abiye, delivered by our courier). */
export default async function SellerPage({ params, searchParams }: PageProps<"/sellers/[slug]">) {
  const [shop, t, locale] = await Promise.all([load(params), getTranslations("seller"), getLocale() as Promise<Locale>]);
  if (!shop) notFound();
  return (
    <Catalog basePath={`/sellers/${shop.slug}`} title={shop.name} shopId={shop.id} searchParams={await searchParams}
      header={
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground" data-testid="seller-header">
          <span className="inline-flex items-center gap-1"><MapPin className="size-4" aria-hidden />{locale === "am" ? shop.city_am || shop.city_en : shop.city_en}</span>
          <span className="inline-flex items-center gap-1"><Store className="size-4" aria-hidden />{t("partner")}</span>
        </div>
      } />
  );
}
