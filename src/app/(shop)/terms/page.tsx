import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { LegalPage, LegalShell } from "@/components/shop/legal-page";
import { TermsBilingual } from "@/components/terms/terms-bilingual";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("pages");
  return { title: t("termsTitle") };
}

/** Customer Terms & Agreement: the version the Super Admin published (Admin → Terms & agreements); until then the Legal text. */
export default async function Page() {
  const [t, locale] = await Promise.all([getTranslations("pages"), getLocale()]);
  const { data: terms } = await (await createSupabaseServerClient()).from("app_terms").select("version, title_en, title_am, body_en, body_am")
    .eq("app", "customer").order("version", { ascending: false }).limit(1).maybeSingle();
  if (!terms) return <LegalPage title={t("termsTitle")} doc="terms" />;
  const am = locale === "am";
  return (
    <LegalShell doc="terms" title={(am && terms.title_am) || terms.title_en} intro={t("version", { version: terms.version })}>
      <TermsBilingual showTitle={false} initial={am ? "am" : "en"} title={{ en: terms.title_en, am: terms.title_am }} body={{ en: terms.body_en, am: terms.body_am }} toc={t("onThisPage")} />
    </LegalShell>
  );
}
