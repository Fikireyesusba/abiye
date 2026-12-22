import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { ArrowLeft, Briefcase, Building2, CalendarClock, CalendarDays, MapPin, Send } from "lucide-react";
import { CareersHero, JobMeta, JobText } from "@/components/shop/careers";
import { getSiteSettings } from "@/lib/catalog/settings";
import { applyHref, EMPLOYMENT_TYPES, getCareersPage, getJob } from "@/lib/careers/careers";
import { formatDate } from "@/lib/datetime";

export const revalidate = 60;

export async function generateMetadata({ params }: PageProps<"/careers/[slug]">): Promise<Metadata> {
  const job = await getJob((await params).slug);
  if (!job) return { title: "Careers" };
  const description = job.description.replace(/\s+/g, " ").slice(0, 160);
  return { title: `${job.title} · ${job.department}`, description, openGraph: { title: job.title, description } };
}

/** One job opening: title, department, location, job type, the description, About us and Apply. */
export default async function JobPage({ params }: PageProps<"/careers/[slug]">) {
  const [job, t, locale, page, s] = await Promise.all([getJob((await params).slug), getTranslations("careers"), getLocale(), getCareersPage(), getSiteSettings()]);
  if (!job) notFound();
  const lang = locale === "am" ? "am" : "en";
  const typeLabel = (EMPLOYMENT_TYPES as readonly string[]).includes(job.employment_type) ? t(`types.${job.employment_type}` as "types.full_time") : job.employment_type;
  const apply = applyHref(job, s.contact.email);
  const external = !!apply?.startsWith("https://");
  const jsonLd = {
    "@context": "https://schema.org", "@type": "JobPosting", title: job.title, description: job.description, datePosted: job.published_at,
    ...(job.closes_on ? { validThrough: job.closes_on } : {}),
    employmentType: job.employment_type.toUpperCase(),
    hiringOrganization: { "@type": "Organization", name: s.business.name.en || "Abiye" },
    jobLocation: { "@type": "Place", address: { "@type": "PostalAddress", addressLocality: job.location, addressCountry: "ET" } },
  };
  return (
    <article className="flex flex-1 flex-col" data-testid="job-page">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
      <CareersHero page={page} className="pb-10">
        <div className="mx-auto w-full max-w-5xl px-4 pt-8 sm:px-6 sm:pt-12 lg:px-8">
          <Link href="/careers#jobs" className="inline-flex items-center gap-1 text-sm text-white/80 hover:text-white"><ArrowLeft className="size-4" /> {t("back")}</Link>
          <h1 className="mt-5 max-w-3xl text-3xl leading-tight font-semibold tracking-tight text-balance sm:text-5xl" data-testid="job-title">{job.title}</h1>
          <p className="mt-4 flex flex-wrap gap-2 text-sm">
            {[[Building2, job.department], [MapPin, job.location], [Briefcase, typeLabel]].map(([Icon, v], i) => {
              const I = Icon as typeof MapPin;
              return <span key={i} className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 backdrop-blur-sm"><I className="size-4" aria-hidden />{v as string}</span>;
            })}
          </p>
          {apply && <ApplyButton href={apply} external={external} label={t("apply")} className="mt-6 lg:hidden" />}
        </div>
      </CareersHero>

      <div className="app-surface flex-1">
        <div className="mx-auto grid w-full max-w-5xl gap-8 px-4 py-10 sm:px-6 lg:grid-cols-[1fr_300px] lg:px-8">
          <div className="space-y-10">
            <section>
              <h2 className="mb-4 text-xl font-semibold">{t("aboutRole")}</h2>
              <JobText text={job.description} className="text-base sm:text-[17px]" />
            </section>
            {job.about_us && (
              <section className="rounded-2xl border bg-card p-5 sm:p-6" data-testid="job-about">
                <h2 className="mb-3 text-xl font-semibold">{t("aboutUs")}</h2>
                <JobText text={job.about_us} className="text-muted-foreground" />
              </section>
            )}
          </div>
          <aside className="lg:sticky lg:top-24 lg:self-start">
            <div className="space-y-4 rounded-2xl border bg-card p-5 shadow-sm">
              <h2 className="font-semibold">{t("details")}</h2>
              <dl className="space-y-3 text-sm">
                {[{ Icon: Building2, k: t("department"), v: job.department }, { Icon: MapPin, k: t("location"), v: job.location }, { Icon: Briefcase, k: t("type"), v: typeLabel },
                  { Icon: CalendarDays, k: t("posted"), v: formatDate(job.published_at, lang) }, ...(job.closes_on ? [{ Icon: CalendarClock, k: t("closes"), v: formatDate(job.closes_on, lang) }] : [])].map(({ Icon, k, v }) => (
                  <div key={k} className="flex gap-3">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><Icon className="size-4" aria-hidden /></span>
                    <div><dt className="text-xs text-muted-foreground">{k}</dt><dd className="font-medium">{v}</dd></div>
                  </div>
                ))}
              </dl>
              {apply && <><ApplyButton href={apply} external={external} label={t("apply")} className="w-full" /><p className="text-center text-xs text-muted-foreground">{t("applyHint")}</p></>}
            </div>
            <JobMeta job={job} typeLabel={typeLabel} className="sr-only" />
          </aside>
        </div>
      </div>
    </article>
  );
}

function ApplyButton({ href, external, label, className }: { href: string; external: boolean; label: string; className?: string }) {
  return (
    <a href={href} {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})} data-testid="job-apply"
      className={`inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-[#d4a23c] px-6 font-semibold text-[#1d1405] shadow-lg transition hover:bg-[#e2b24d] ${className ?? ""}`}>
      <Send className="size-4" aria-hidden /> {label}
    </a>
  );
}
