import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { ApplyForm } from "@/components/shop/apply-form";
import { PageShell } from "@/components/shop/page-shell";
import { getSiteSettings } from "@/lib/catalog/settings";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { ApplicationKind } from "@/lib/validation/application";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("apply");
  return { title: t("title") };
}

/** Public application to sell on Abiye (partner shop) or deliver with Abiye (courier). */
export default async function ApplyPage({ searchParams }: PageProps<"/apply">) {
  const [t, s, locale, sp] = await Promise.all([getTranslations("apply"), getSiteSettings(), getLocale(), searchParams]);
  const name = s.business.name[locale === "am" ? "am" : "en"] || s.business.name.en;
  // Shops can apply only while the shop is open (same as the "Sell on Abiye" card).
  const kinds: ApplicationKind[] = s.services.shop ? ["shop", "courier"] : ["courier"];
  const wanted = sp.type === "courier" ? "courier" : "shop";
  const supabase = await createSupabaseServerClient();
  const { data: zones } = await supabase.from("delivery_zones").select("name_en, name_am").order("sort_order");
  const cities = [...new Set((zones ?? []).map((z) => (locale === "am" ? z.name_am || z.name_en : z.name_en)))];
  return (
    <PageShell title={t("title")}>
      <p className="mb-6 text-muted-foreground">{t("intro", { name })}</p>
      <ApplyForm initialKind={wanted} kinds={kinds} cities={cities} />
    </PageShell>
  );
}
