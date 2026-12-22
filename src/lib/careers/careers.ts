import { getSupabasePublic } from "@/lib/supabase/public";
import type { Database } from "@/lib/supabase/database.types";

/** Careers (0172): job openings and the Careers page, read with the public client (RLS shows only open, published jobs). */
export type JobPost = Database["public"]["Tables"]["job_posts"]["Row"];
export type CareersPage = Database["public"]["Tables"]["careers_page"]["Row"];
export type JobCard = Pick<JobPost, "id" | "slug" | "title" | "department" | "location" | "employment_type" | "description" | "closes_on" | "published_at">;

import { EMPLOYMENT_LABEL, type EmploymentType } from "./types";
export { EMPLOYMENT_LABEL, EMPLOYMENT_TYPES, type EmploymentType } from "./types";

const CARD = "id, slug, title, department, location, employment_type, description, closes_on, published_at";

export async function getJobs(limit = 200): Promise<JobCard[]> {
  const { data, error } = await getSupabasePublic().from("job_posts").select(CARD).order("published_at", { ascending: false }).limit(limit);
  return error ? [] : (data ?? []);
}

export async function getJob(slug: string): Promise<JobPost | null> {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || slug.length > 100) return null;
  const { data, error } = await getSupabasePublic().from("job_posts").select("*").eq("slug", slug).maybeSingle();
  return error ? null : data;
}

const DEFAULT_PAGE: CareersPage = { id: true, heading: "Join our team", intro: null, hero_path: null, hero_poster: null, updated_at: new Date(0).toISOString() };

export async function getCareersPage(): Promise<CareersPage> {
  const { data } = await getSupabasePublic().from("careers_page").select("*").eq("id", true).maybeSingle();
  return data ?? DEFAULT_PAGE;
}

export const isVideo = (path: string | null | undefined) => !!path && /\.(mp4|webm)$/.test(path);

export interface JobFilter { q?: string; department?: string; location?: string; type?: string }

/** Lower case without accents and extra spaces, for matching. */
const norm = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

/** The visitors' search: every word of q must appear in the title, department, location, job type or description. */
export function filterJobs<T extends JobCard>(jobs: T[], f: JobFilter): T[] {
  const words = norm(f.q ?? "").split(" ").filter(Boolean).slice(0, 8);
  return jobs.filter((j) => {
    if (f.department && j.department !== f.department) return false;
    if (f.location && j.location !== f.location) return false;
    if (f.type && j.employment_type !== f.type) return false;
    if (!words.length) return true;
    const hay = norm(`${j.title} ${j.department} ${j.location} ${EMPLOYMENT_LABEL[j.employment_type as EmploymentType] ?? ""} ${j.description}`);
    return words.every((w) => hay.includes(w));
  });
}

/** Distinct values (sorted) for the filter lists. */
export const distinct = (values: string[]) => [...new Set(values)].sort((a, b) => a.localeCompare(b));

/** Where "Apply" goes: the job's link, else its email, else the shop's contact email (subject = the job title). */
export function applyHref(job: Pick<JobPost, "apply_url" | "apply_email" | "title">, fallbackEmail: string | null | undefined): string | null {
  if (job.apply_url && /^https:\/\//.test(job.apply_url)) return job.apply_url;
  const to = job.apply_email || fallbackEmail;
  return to ? `mailto:${to}?subject=${encodeURIComponent(`Application: ${job.title}`)}` : null;
}
