"use client";
import { ActionForm } from "@/components/admin/action-form";
import { Field, fieldClass } from "@/components/admin/ui";
import { DateInput } from "@/components/ui/date-input";
import { saveCareersPage, saveJob } from "@/lib/admin/careers-actions";
import type { ActionResult } from "@/lib/admin/result";
import { EMPLOYMENT_LABEL, EMPLOYMENT_TYPES } from "@/lib/careers/types";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";

export interface JobValues {
  id: string; title: string; department: string; location: string; employment_type: string; description: string;
  about_us: string | null; apply_email: string | null; apply_url: string | null; closes_on: string | null; is_published: boolean; published: string;
}

/** One job opening (the "template" every job page is built from). Departments and locations already used are suggested. */
export function JobForm({ j, departments, locations, defaultAbout }: { j?: JobValues; departments: string[]; locations: string[]; defaultAbout?: string | null }) {
  const id = j?.id ?? "new";
  return (
    <ActionForm action={saveJob} hidden={{ id: j?.id ?? "" }} submitLabel="Save job opening" locked={j ? undefined : false} resetOnSuccess={!j}>
      <div className="grid gap-3 lg:grid-cols-3">
        <Field label="Job title" htmlFor={`jt-${id}`} className="lg:col-span-3">
          <input id={`jt-${id}`} name="title" required minLength={3} maxLength={120} defaultValue={j?.title} placeholder="e.g. Delivery courier" className={fieldClass} data-testid="job-title" />
        </Field>
        <Field label="Department" htmlFor={`jd-${id}`}>
          <input id={`jd-${id}`} name="department" required minLength={2} maxLength={60} defaultValue={j?.department} list="job-departments" placeholder="e.g. Operations" className={fieldClass} data-testid="job-department" />
        </Field>
        <Field label="Location" htmlFor={`jl-${id}`}>
          <input id={`jl-${id}`} name="location" required minLength={2} maxLength={80} defaultValue={j?.location} list="job-locations" placeholder="e.g. Addis Ababa (Bole)" className={fieldClass} data-testid="job-location" />
        </Field>
        <Field label="Job type" htmlFor={`jy-${id}`}>
          <select id={`jy-${id}`} name="employment_type" defaultValue={j?.employment_type ?? "full_time"} className={fieldClass} data-testid="job-type">
            {EMPLOYMENT_TYPES.map((t) => <option key={t} value={t}>{EMPLOYMENT_LABEL[t]}</option>)}
          </select>
        </Field>
        <Field label="Description (the role, tasks, what you look for; an empty line starts a new paragraph, lines starting with - become a list)" htmlFor={`jx-${id}`} className="lg:col-span-3">
          <textarea id={`jx-${id}`} name="description" required minLength={20} maxLength={20000} rows={10} defaultValue={j?.description} className={fieldClass} data-testid="job-description" />
        </Field>
        <Field label="About us (optional)" htmlFor={`ja-${id}`} className="lg:col-span-3">
          <textarea id={`ja-${id}`} name="about_us" maxLength={5000} rows={4} defaultValue={j ? j.about_us ?? "" : defaultAbout ?? ""} className={fieldClass} data-testid="job-about" />
        </Field>
        <Field label="Apply by email (optional; empty = the shop's contact email)" htmlFor={`je-${id}`}>
          <input id={`je-${id}`} name="apply_email" type="email" maxLength={254} defaultValue={j?.apply_email ?? ""} placeholder="jobs@…" className={fieldClass} data-testid="job-email" />
        </Field>
        <Field label="Or an application link (optional, https://…)" htmlFor={`ju-${id}`}>
          <input id={`ju-${id}`} name="apply_url" type="url" maxLength={500} defaultValue={j?.apply_url ?? ""} placeholder="https://forms.gle/…" className={fieldClass} data-testid="job-url" />
        </Field>
        <Field label="Closing day (optional; hidden after it)" htmlFor={`jc-${id}`}>
          <DateInput kind="date" id={`jc-${id}`} name="closes_on" defaultValue={j?.closes_on ?? ""} className={fieldClass} />
        </Field>
        <Field label="Publish time (empty = now; later = scheduled)" htmlFor={`jp-${id}`}>
          <DateInput kind="datetime" id={`jp-${id}`} name="published_at" defaultValue={j?.published} className={fieldClass} />
        </Field>
        <label className="flex items-end gap-2 pb-2 text-sm">
          <input type="checkbox" name="is_published" defaultChecked={j?.is_published ?? true} className="size-4 accent-[var(--primary)]" data-testid="job-published" /> Published (visitors can see it)
        </label>
      </div>
      <datalist id="job-departments">{departments.map((d) => <option key={d} value={d} />)}</datalist>
      <datalist id="job-locations">{locations.map((l) => <option key={l} value={l} />)}</datalist>
    </ActionForm>
  );
}

const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "video/mp4": "mp4", "video/webm": "webm" };

async function upload(file: File): Promise<string | null> {
  const path = `careers/${crypto.randomUUID()}.${EXT[file.type]}`;
  const { error } = await createSupabaseBrowserClient().storage.from("site-careers").upload(path, file, { contentType: file.type, cacheControl: "31536000" });
  return error ? null : path;
}

async function submitPage(prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const hero = fd.get("hero");
  const poster = fd.get("poster");
  fd.delete("hero");
  fd.delete("poster");
  fd.set("hero_path", "");
  fd.set("hero_poster", "");
  const done: string[] = [];
  const cleanup = async () => { if (done.length) await createSupabaseBrowserClient().storage.from("site-careers").remove(done); };
  for (const [file, key, video] of [[hero, "hero_path", true], [poster, "hero_poster", false]] as const) {
    if (!(file instanceof File) || file.size === 0) continue;
    if (!EXT[file.type] || (!video && file.type.startsWith("video/"))) { await cleanup(); return { ok: false, error: video ? "Background: JPG, PNG, WebP, MP4 or WebM." : "Still picture: JPG, PNG or WebP." }; }
    if (file.size > (file.type.startsWith("video/") ? 50 : 10) * 1024 * 1024) { await cleanup(); return { ok: false, error: file.type.startsWith("video/") ? "The video is too big (at most 50 MB)." : "The picture is too big (at most 10 MB)." }; }
    const path = await upload(file);
    if (!path) { await cleanup(); return { ok: false, error: "Upload failed. Check your connection and try again." }; }
    done.push(path);
    fd.set(key, path);
  }
  return saveCareersPage(prev, fd);
}

export function CareersPageForm({ heading, intro, hasHero }: { heading: string; intro: string | null; hasHero: boolean }) {
  return (
    <ActionForm action={submitPage} submitLabel="Save Careers page">
      <div className="grid gap-3 lg:grid-cols-2">
        <Field label="Heading" htmlFor="cp-heading">
          <input id="cp-heading" name="heading" required minLength={3} maxLength={80} defaultValue={heading} className={fieldClass} data-testid="careers-heading" />
        </Field>
        <Field label="Intro (optional)" htmlFor="cp-intro">
          <textarea id="cp-intro" name="intro" maxLength={400} rows={2} defaultValue={intro ?? ""} className={fieldClass} />
        </Field>
        <Field label={hasHero ? "Replace the background (picture or video)" : "Background: a picture (JPG, PNG, WebP up to 10 MB) or a short looping video (MP4/WebM up to 50 MB, no sound)"} htmlFor="cp-hero">
          <input id="cp-hero" name="hero" type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm" className="text-sm" data-testid="careers-hero" />
          {hasHero && <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" name="remove_hero" className="size-4" /> Remove the background (use the green design)</label>}
        </Field>
        <Field label="Still picture for a video (optional; shown while the video loads and when phones save data)" htmlFor="cp-poster">
          <input id="cp-poster" name="poster" type="file" accept="image/jpeg,image/png,image/webp" className="text-sm" />
        </Field>
      </div>
    </ActionForm>
  );
}
