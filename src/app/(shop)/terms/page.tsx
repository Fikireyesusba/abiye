import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { LegalPage } from "@/components/shop/legal-page";
import { PageShell } from "@/components/shop/page-shell";
import { TermsText } from "@/components/terms/terms-text";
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
    <PageShell title={(am && terms.title_am) || terms.title_en}>
      <TermsText text={(am && terms.body_am) || terms.body_en} />
    </PageShell>
  );
}
