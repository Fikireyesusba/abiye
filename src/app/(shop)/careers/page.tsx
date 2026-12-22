import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Search, SearchX } from "lucide-react";
import { CareersHero, JobListItem } from "@/components/shop/careers";
import { getSiteSettings } from "@/lib/catalog/settings";
import { distinct, EMPLOYMENT_TYPES, filterJobs, getCareersPage, getJobs } from "@/lib/careers/careers";

export async function generateMetadata(): Promise<Metadata> {
  const [t, page] = await Promise.all([getTranslations("careers"), getCareersPage()]);
  return { title: t("title"), description: page.intro ?? page.heading };
}

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v.trim().slice(0, 100) : "");
const select = "h-11 w-full min-w-0 rounded-xl border border-white/15 bg-white/10 px-3 text-sm text-white outline-none backdrop-blur-sm focus-visible:ring-2 focus-visible:ring-white/60 [&>option]:text-foreground";

/** Careers: the background (video, picture or the green design), a job search, and the open positions (Admin → Careers). */
export default async function CareersPage({ searchParams }: PageProps<"/careers">) {
  const sp = await searchParams;
  const [t, page, jobs, s] = await Promise.all([getTranslations("careers"), getCareersPage(), getJobs(), getSiteSettings()]);
  const f = { q: one(sp.q), department: one(sp.department), location: one(sp.location), type: one(sp.type) };
  const shown = filterJobs(jobs, f);
  const departments = distinct(jobs.map((j) => j.department));
  const locations = distinct(jobs.map((j) => j.location));
  const filtered = !!(f.q || f.department || f.location || f.type);
  const typeLabel = (k: string) => ((EMPLOYMENT_TYPES as readonly string[]).includes(k) ? t(`types.${k}` as "types.full_time") : k);
  return (
    <div className="flex flex-1 flex-col">
      <CareersHero page={page} className="pb-10 sm:pb-14">
        <div className="mx-auto w-full max-w-5xl px-4 pt-14 sm:px-6 sm:pt-24 lg:px-8">
          <p className="text-sm font-medium tracking-wide text-[#f1cf7a] uppercase">{t("eyebrow", { name: s.business.name.en || "Abiye" })}</p>
          <h1 className="mt-3 max-w-3xl text-4xl leading-[1.05] font-semibold tracking-tight text-balance sm:text-6xl" data-testid="careers-heading">{page.heading}</h1>
          {page.intro && <p className="mt-4 max-w-2xl text-base text-white/85 sm:text-lg">{page.intro}</p>}
          <p className="mt-5 flex flex-wrap gap-2 text-sm">
            <span className="rounded-full bg-white/15 px-3 py-1 backdrop-blur-sm" data-testid="careers-count">{t("openRoles", { count: jobs.length })}</span>
            {departments.length > 0 && <span className="rounded-full bg-white/15 px-3 py-1 backdrop-blur-sm">{t("departments", { count: departments.length })}</span>}
          </p>
          <form action="/careers#jobs" role="search" aria-label={t("searchLabel")} data-testid="careers-search"
            className="mt-8 grid gap-2 rounded-2xl border border-white/15 bg-black/25 p-2 shadow-2xl backdrop-blur-md sm:grid-cols-2 lg:grid-cols-[1.6fr_1fr_1fr_1fr_auto]">
            <label className="relative sm:col-span-2 lg:col-span-1">
              <span className="sr-only">{t("searchLabel")}</span>
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-white/70" aria-hidden />
              <input name="q" type="search" defaultValue={f.q} maxLength={100} placeholder={t("searchPlaceholder")}
                className="h-11 w-full rounded-xl border border-white/15 bg-white/10 pr-3 pl-9 text-sm text-white outline-none placeholder:text-white/60 focus-visible:ring-2 focus-visible:ring-white/60" data-testid="careers-q" />
            </label>
            <select name="department" defaultValue={f.department} aria-label={t("department")} className={select} data-testid="careers-department">
              <option value="">{t("allDepartments")}</option>
              {departments.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
            <select name="location" defaultValue={f.location} aria-label={t("location")} className={select} data-testid="careers-location">
              <option value="">{t("allLocations")}</option>
              {locations.map((l) => <option key={l} value={l}>{l}</option>)}
            </select>
            <select name="type" defaultValue={f.type} aria-label={t("type")} className={select}>
              <option value="">{t("allTypes")}</option>
              {EMPLOYMENT_TYPES.map((k) => <option key={k} value={k}>{t(`types.${k}`)}</option>)}
            </select>
            <button type="submit" className="h-11 rounded-xl bg-[#d4a23c] px-5 text-sm font-semibold text-[#1d1405] transition hover:bg-[#e2b24d] sm:col-span-2 lg:col-span-1">{t("find")}</button>
          </form>
        </div>
      </CareersHero>

      <section id="jobs" className="app-surface flex-1 scroll-mt-20">
        <div className="mx-auto w-full max-w-5xl px-4 py-10 sm:px-6 lg:px-8">
          <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
            <h2 className="text-2xl font-semibold tracking-tight">{t("openPositions")}</h2>
            <p className="flex items-center gap-3 text-sm text-muted-foreground">
              <span data-testid="careers-results">{t("results", { count: shown.length })}</span>
              {filtered && <Link href="/careers#jobs" className="font-medium text-primary hover:underline">{t("clear")}</Link>}
            </p>
          </div>
          {shown.length > 0 ? (
            <ul className="space-y-3" data-testid="job-cards">
              {shown.map((j) => <JobListItem key={j.id} job={j} typeLabel={typeLabel(j.employment_type)} viewLabel={t("view")} />)}
            </ul>
          ) : (
            <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed bg-card px-6 py-12 text-center text-muted-foreground" data-testid="careers-empty">
              <SearchX className="size-8" aria-hidden />
              <p>{filtered ? t("noMatch") : t("noJobs")}</p>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
