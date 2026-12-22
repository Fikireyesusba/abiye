import type { Metadata } from "next";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { ArrowRight, BadgeCheck, Briefcase, Store } from "lucide-react";
import { InfoHero } from "@/components/shop/info-hero";
import { parseLegalText } from "@/content/legal";
import { getSiteSettings } from "@/lib/catalog/settings";
import type { Locale } from "@/i18n/config";
import { departmentName, departmentText, getShopDepartments } from "@/lib/catalog/departments";
import { departmentLook } from "@/lib/catalog/department-look";
import { getJobs } from "@/lib/careers/careers";

export async function generateMetadata(): Promise<Metadata> {
  const [t, s] = await Promise.all([getTranslations("pages"), getSiteSettings()]);
  return { title: s.about.title.en || t("aboutTitle") };
}

/** About us: the business's own text (Admin → Settings → About us), what it sells, why shop here, and a way onward. */
export default async function AboutPage() {
  const [t, s, locale, jobs] = await Promise.all([getTranslations(), getSiteSettings(), getLocale() as Promise<Locale>, getJobs(1)]);
  const pick = (v: { en: string; am: string }) => v[locale] || v.en;
  const name = pick(s.business.name);
  const items = s.services.shop ? (await getShopDepartments()).map((d) => ({ ...departmentLook(d.key), key: d.key, title: departmentName(d, locale), text: departmentText(d, locale) })) : [];
  const sections = pick(s.about.body) ? parseLegalText(pick(s.about.body).replaceAll("{name}", name)) : [];
  const lead = sections[0] && !sections[0].heading ? sections[0] : null;
  const rest = lead ? sections.slice(1) : sections;

  return (
    <div className="flex flex-1 flex-col">
      <InfoHero eyebrow={name} title={pick(s.about.title) || t("pages.aboutTitle")} intro={pick(s.business.tagline)} icon={<Store />} />
      <div className="app-surface flex-1">
        <div className={`mx-auto w-full max-w-5xl space-y-12 px-4 pb-14 sm:px-6 lg:px-8 ${sections.length ? "-mt-8" : "pt-10"}`}>
          {/* Text written by the business; plain text only. */}
          {sections.length > 0 && (
            <div className="relative space-y-4" data-testid="about-text">
              {lead && (
                <section className="rounded-3xl border bg-card p-6 shadow-sm sm:p-10">
                  {lead.paragraphs.map((para, j) => (
                    <p key={j} className={j === 0 ? "text-lg leading-relaxed whitespace-pre-line sm:text-xl" : "mt-4 leading-relaxed whitespace-pre-line text-muted-foreground"}>{para}</p>
                  ))}
                </section>
              )}
              {rest.length > 0 && (
                <div className="grid gap-4 sm:grid-cols-2">
                  {rest.map((section, i) => (
                    <section key={i} className="rounded-2xl border bg-card p-6 shadow-sm">
                      {section.heading && <h2 className="mb-2 flex items-center gap-2 text-lg font-semibold"><span className="h-5 w-1 rounded-full bg-[#d4a23c]" aria-hidden />{section.heading}</h2>}
                      {section.paragraphs.map((para, j) => <p key={j} className="mt-2 leading-relaxed whitespace-pre-line text-muted-foreground">{para}</p>)}
                    </section>
                  ))}
                </div>
              )}
            </div>
          )}

          {s.about.show_services && items.length > 0 && (
            <section aria-labelledby="offer">
              <h2 id="offer" className="mb-4 text-2xl font-semibold tracking-tight">{t("pages.whatWeOffer")}</h2>
              <ul className="grid gap-4 sm:grid-cols-2">
                {items.map((i) => (
                  <li key={i.key} className="group relative overflow-hidden rounded-2xl border bg-card p-6 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
                    <span className={`inline-flex size-12 items-center justify-center rounded-2xl ${i.tone}`}><i.icon className="size-6" aria-hidden /></span>
                    <h3 className="mt-4 text-lg font-semibold">{i.title}</h3>
                    <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{i.text}</p>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {s.about.show_why_us && s.homepage.why_us.length > 0 && (
            <section aria-labelledby="why">
              <h2 id="why" className="mb-4 text-2xl font-semibold tracking-tight">{t("home.whyUs")}</h2>
              <ul className="grid gap-3 sm:grid-cols-3">
                {s.homepage.why_us.map((w, i) => (
                  <li key={i} className="flex items-center gap-3 rounded-2xl border bg-card p-4 shadow-sm">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary"><BadgeCheck className="size-5" aria-hidden /></span>
                    <span className="font-medium">{pick(w)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="relative isolate overflow-hidden rounded-3xl bg-[#0b4127] p-6 text-white shadow-lg sm:p-10" data-testid="about-cta">
            <div aria-hidden className="absolute -top-24 -right-16 -z-10 size-72 rounded-full bg-[#d4a23c]/25 blur-3xl" />
            <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">{t("pages.ctaTitle")}</h2>
            <p className="mt-2 max-w-xl text-white/80">{t("pages.ctaText")}</p>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              {s.services.shop && (
                <Link href="/shop" className="inline-flex h-11 items-center gap-2 rounded-xl bg-[#d4a23c] px-5 font-semibold text-[#1d1405] transition hover:bg-[#e2b24d]">
                  {t("home.shopNow")} <ArrowRight className="size-4" aria-hidden />
                </Link>
              )}
              <Link href="/contact" className="inline-flex h-11 items-center rounded-xl bg-white/10 px-5 font-medium ring-1 ring-white/20 transition hover:bg-white/20">{t("pages.contactTitle")}</Link>
              {jobs.length > 0 && (
                <Link href="/careers" className="inline-flex items-center gap-1.5 text-sm text-white/80 underline-offset-4 hover:text-white hover:underline">
                  <Briefcase className="size-4" aria-hidden /> {t("pages.hiring")}
                </Link>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
