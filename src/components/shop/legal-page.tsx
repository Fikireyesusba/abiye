import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { FileText, ShieldCheck } from "lucide-react";
import { parseLegalText } from "@/content/legal";
import { getSiteSettings } from "@/lib/catalog/settings";
import type { Locale } from "@/i18n/config";
import { cn } from "@/lib/utils";
import { InfoHero } from "./info-hero";
import { LegalSections } from "./legal-sections";

/** Privacy / Terms: the green banner (with a Privacy | Terms switch) and the document below it. */
export async function LegalShell({ doc, title, intro, children }: { doc: "terms" | "privacy"; title: string; intro?: string | null; children: React.ReactNode }) {
  const t = await getTranslations("pages");
  return (
    <div className="flex flex-1 flex-col">
      <InfoHero eyebrow={t("legal")} title={title} intro={intro} icon={doc === "privacy" ? <ShieldCheck /> : <FileText />}>
        <nav aria-label={t("legal")} className="mt-6 inline-flex rounded-full bg-white/10 p-1 text-sm ring-1 ring-white/15 backdrop-blur-sm" data-testid="legal-switch">
          {(["privacy", "terms"] as const).map((d) => (
            <Link key={d} href={`/${d}`} aria-current={d === doc ? "page" : undefined}
              className={cn("rounded-full px-4 py-1.5 font-medium transition", d === doc ? "bg-white text-[#0b4127] shadow-sm" : "text-white/80 hover:text-white")}>
              {d === "privacy" ? t("otherLegalPrivacy") : t("otherLegalTerms")}
            </Link>
          ))}
        </nav>
      </InfoHero>
      <div className="app-surface flex-1">
        <div className="mx-auto -mt-8 w-full max-w-5xl px-4 pb-14 sm:px-6 lg:px-8">{children}</div>
      </div>
    </div>
  );
}

/** Terms / privacy, edited by the business in /admin/settings → Legal. Rendered as plain text only. */
export async function LegalPage({ title, doc }: { title: string; doc: "terms" | "privacy" }) {
  const [locale, s, t] = await Promise.all([getLocale() as Promise<Locale>, getSiteSettings(), getTranslations("pages")]);
  const name = s.business.name[locale] || s.business.name.en;
  const text = s.legal[doc][locale] || s.legal[doc].en;
  return (
    <LegalShell doc={doc} title={title}>
      {!s.legal.approved && <p className="relative mb-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm text-amber-900 shadow-sm dark:border-amber-500/40 dark:bg-amber-950 dark:text-amber-100">{t("draftNotice")}</p>}
      <LegalSections className="relative" sections={parseLegalText(text.replaceAll("{name}", name))} tocLabel={t("onThisPage")} />
    </LegalShell>
  );
}
