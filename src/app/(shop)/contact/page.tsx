import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { contactItems } from "@/components/shop/contact-items";
import { FooterContact } from "@/components/shop/footer-contact";
import { PageShell } from "@/components/shop/page-shell";
import { getSiteSettings } from "@/lib/catalog/settings";
import type { Locale } from "@/i18n/config";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("pages");
  return { title: t("contactTitle") };
}

/** Contact: the same icons as the footer, as big tiles; tapping one shows the number / address with Call, Open … and Copy. */
export default async function ContactPage() {
  const [t, s, locale] = await Promise.all([getTranslations(), getSiteSettings(), getLocale() as Promise<Locale>]);
  const items = contactItems(s, locale, (k) => t(`footer.${k}`));
  return (
    <PageShell title={t("pages.contactTitle")}>
      <section aria-labelledby="reach" className="space-y-4 pb-40" data-testid="contact-page">
        <h2 id="reach" className="text-muted-foreground">{t("pages.contactHint")}</h2>
        <FooterContact items={items} variant="tiles" labels={{ copy: t("footer.copy"), copied: t("footer.copied"), close: t("footer.close") }} />
      </section>
    </PageShell>
  );
}
