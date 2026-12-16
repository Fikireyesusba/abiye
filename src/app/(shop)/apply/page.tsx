import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { ApplyForm } from "@/components/shop/apply-form";
import { PageShell } from "@/components/shop/page-shell";
import { getSiteSettings } from "@/lib/catalog/settings";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { ApplicationKind } from "@/lib/validation/application";

/** ?type=courier → courier form only; ?type=shop → shop form only (while the shop is open); no type → choose. */
async function pageKind(searchParams: Promise<Record<string, string | string[] | undefined>>): Promise<ApplicationKind | null> {
  const [sp, s] = await Promise.all([searchParams, getSiteSettings()]);
  const type = Array.isArray(sp.type) ? sp.type[0] : sp.type;
  if (type === "courier" || !s.services.shop) return "courier";
  return type === "shop" ? "shop" : null;
}

export async function generateMetadata({ searchParams }: PageProps<"/apply">): Promise<Metadata> {
  const [t, s, locale, kind] = await Promise.all([getTranslations("apply"), getSiteSettings(), getLocale(), pageKind(searchParams)]);
  const name = s.business.name[locale === "am" ? "am" : "en"] || s.business.name.en;
  return { title: kind ? t(`${kind}Page`, { name }) : t("title") };
}

/** Public application to sell on Abiye (partner shop) or deliver with Abiye (courier). */
export default async function ApplyPage({ searchParams }: PageProps<"/apply">) {
  const [t, s, locale, kind] = await Promise.all([getTranslations("apply"), getSiteSettings(), getLocale(), pageKind(searchParams)]);
  const name = s.business.name[locale === "am" ? "am" : "en"] || s.business.name.en;
  // "Deliver with Abiye" opens the courier form only, "Sell on Abiye" the shop form only (shops only while the shop is open).
  const kinds: ApplicationKind[] = kind ? [kind] : ["shop", "courier"];
  const supabase = await createSupabaseServerClient();
  const { data: zones } = await supabase.from("delivery_zones").select("name_en, name_am").order("sort_order");
  const cities = [...new Set((zones ?? []).map((z) => (locale === "am" ? z.name_am || z.name_en : z.name_en)))];
  return (
    <PageShell title={kind ? t(`${kind}Page`, { name }) : t("title")}>
      <p className="mb-6 text-muted-foreground">{kind ? t(`${kind}Intro`, { name }) : t("intro", { name })}</p>
      <ApplyForm key={kinds.join()} initialKind={kinds[0]} kinds={kinds} cities={cities} />
    </PageShell>
  );
}
