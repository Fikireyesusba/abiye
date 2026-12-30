import type { Metadata } from "next";
import { Searchable } from "@/components/admin/searchable";
import Image from "next/image";
import Link from "next/link";
import { Briefcase, Building2, ExternalLink, MapPin } from "lucide-react";
import { ActionForm } from "@/components/admin/action-form";
import { CareersPageForm, JobForm } from "@/components/admin/careers-forms";
import { PageHeader, Panel, SubTabs, pickTab } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { deleteJob, setJobPublished } from "@/lib/admin/careers-actions";
import { requirePermission } from "@/lib/auth/guards";
import { EMPLOYMENT_LABEL, distinct, isVideo, type EmploymentType } from "@/lib/careers/careers";
import { formatDate, formatDateTime, toZoneInput } from "@/lib/datetime";
import { surfaceUrl } from "@/lib/security/hosts";
import { publicImageUrl } from "@/lib/storage";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Careers" };

/**
 * HR portal → Careers (moved from the admin portal): job openings for the website's Careers page, and the page's heading
 * and background. Only people with careers.manage (given in Super Admin → Permissions).
 */
export default async function CareersHrPage({ searchParams }: PageProps<"/hr/careers">) {
  await requirePermission("careers.manage");
  const supabase = await createSupabaseServerClient();
  const [{ data: jobs }, { data: page }] = await Promise.all([
    supabase.from("job_posts").select("*").order("published_at", { ascending: false }).limit(300),
    supabase.from("careers_page").select("*").eq("id", true).maybeSingle(),
  ]);
  const all = jobs ?? [];
  const now = new Date().getTime();
  const today = new Date(now).toLocaleDateString("en-CA", { timeZone: "Europe/Warsaw" });
  const TABS = [
    { key: "list", label: "Job openings", count: all.length },
    { key: "new", label: "Post a job" },
    { key: "page", label: "Careers page" },
  ] as const;
  const tab = pickTab(TABS, (await searchParams).tab);
  const departments = distinct(all.map((j) => j.department));
  const locations = distinct(all.map((j) => j.location));
  const state = (j: (typeof all)[number]) =>
    !j.is_published ? "draft" : j.closes_on && j.closes_on < today ? "closed" : Date.parse(j.published_at) > now ? "scheduled" : "open";
  const BADGE = {
    open: <Badge variant="success">Open</Badge>,
    scheduled: <Badge variant="warning">Scheduled</Badge>,
    closed: <Badge variant="secondary">Closed</Badge>,
    draft: <Badge variant="secondary">Draft / hidden</Badge>,
  };
  const hero = publicImageUrl("site-careers", page?.hero_path);
  const poster = publicImageUrl("site-careers", page?.hero_poster);
  // The public site is on its own address; on the HR address a relative /careers link would not open it.
  const site = surfaceUrl("customer") ?? "";

  return (
    <>
      <PageHeader title="Careers" actions={<Link href={`${site}/careers`} target="_blank" className="inline-flex items-center gap-1 text-sm text-primary hover:underline">Open the Careers page <ExternalLink className="size-3.5" /></Link>} />
      <SubTabs base="/hr/careers" tabs={TABS} active={tab} />

      {tab === "new" && (
        <Panel title="Post a job">
          <JobForm departments={departments} locations={locations} defaultAbout={all.find((j) => j.about_us)?.about_us} />
        </Panel>
      )}

      {tab === "page" && (
        <div className="grid gap-4 xl:grid-cols-[1fr_420px]">
          <Panel title="Careers page"><CareersPageForm heading={page?.heading ?? "Join our team"} intro={page?.intro ?? null} hasHero={!!page?.hero_path} /></Panel>
          <Panel title="Background now">
            <div className="relative aspect-video overflow-hidden rounded-lg border bg-gradient-to-br from-[#0b4127] via-[#0f5a36] to-[#c99a2e]" data-testid="careers-hero-preview">
              {hero && (isVideo(page?.hero_path)
                ? <video src={hero} poster={poster ?? undefined} muted loop autoPlay playsInline className="absolute inset-0 size-full object-cover" />
                : <Image src={hero} alt="" fill sizes="420px" className="object-cover" />)}
              <div className="absolute inset-0 bg-gradient-to-t from-black/70 to-black/10" />
              <p className="absolute inset-x-4 bottom-4 text-lg font-semibold text-white">{page?.heading}</p>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">{hero ? (isVideo(page?.hero_path) ? "Looping video" : "Picture") : "No background: the green design is used."}</p>
          </Panel>
        </div>
      )}

      {tab === "list" && (
        <Searchable>
        <section className="space-y-3" data-testid="job-list">
          {all.length === 0 && <p className="text-sm text-muted-foreground">No job openings yet. Use “Post a job”.</p>}
          {all.map((j) => (
            <article key={j.id} className="rounded-lg border bg-card p-4" data-row data-testid="job-row" data-status={state(j)}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <p className="flex flex-wrap items-center gap-2"><span className="font-medium" data-testid="job-row-title">{j.title}</span>{BADGE[state(j)]}</p>
                  <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
                    <span className="inline-flex items-center gap-1"><Building2 className="size-3.5" />{j.department}</span>
                    <span className="inline-flex items-center gap-1"><MapPin className="size-3.5" />{j.location}</span>
                    <span className="inline-flex items-center gap-1"><Briefcase className="size-3.5" />{EMPLOYMENT_LABEL[j.employment_type as EmploymentType] ?? j.employment_type}</span>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Published {formatDateTime(j.published_at, "en")}{j.closes_on ? ` · closes ${formatDate(j.closes_on, "en")}` : ""} · apply: {j.apply_url ? "link" : j.apply_email ?? "shop email"}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <ActionForm action={setJobPublished} hidden={{ id: j.id, on: j.is_published ? "0" : "1" }} submitLabel={j.is_published ? "Hide" : "Publish"} variant="outline" size="sm" />
                  <ActionForm action={deleteJob} hidden={{ id: j.id }} submitLabel="Delete" variant="outline" size="sm" confirm={`Delete the job “${j.title}”?`} />
                  {state(j) === "open" && <Link href={`${site}/careers/${j.slug}`} target="_blank" className="inline-flex items-center gap-1 text-sm text-primary hover:underline">View <ExternalLink className="size-3.5" /></Link>}
                </div>
              </div>
              <details className="mt-2">
                <summary className="cursor-pointer text-sm text-primary">Edit</summary>
                <div className="mt-3">
                  <JobForm j={{ ...j, published: toZoneInput(j.published_at) }} departments={departments} locations={locations} />
                </div>
              </details>
            </article>
          ))}
        </section>
        </Searchable>
      )}
    </>
  );
}
