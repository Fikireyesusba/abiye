"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireEdit } from "@/lib/auth/guards";
import { EMPLOYMENT_TYPES } from "@/lib/careers/types";
import { fromZoneInput } from "@/lib/datetime";
import { slugify } from "@/lib/news/news";
import { publicImageUrl } from "@/lib/storage";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { NEWS_IMAGE_TYPES, NEWS_MAX_BYTES, NEWS_VIDEO_TYPES, validateUpload } from "@/lib/validation/upload";
import { dbError, fail, formObject, ok, type ActionResult } from "./result";

/**
 * Careers (Admin → Careers, permission careers.manage): job openings and the Careers page (heading, intro, a background
 * picture or looping video). The browser uploads background files straight to Storage (site-careers/careers/<uuid>.<ext>,
 * allowed only with careers.manage); here each new file's real content and size are checked before it is used.
 */
const BUCKET = "site-careers";
const IMG = /^careers\/[0-9a-f-]{36}\.(jpg|png|webp)$/;
const VID = /^careers\/[0-9a-f-]{36}\.(mp4|webm)$/;

const optText = (min: number, max: number, label: string) =>
  z.string().trim().max(max, `${label}: at most ${max} characters`).refine((v) => !v || v.length >= min, `${label}: at least ${min} characters`).transform((v) => v || null);

const jobSchema = z.object({
  id: z.union([z.literal(""), z.guid()]),
  title: z.string().trim().min(3, "Job title: at least 3 characters").max(120, "Job title: at most 120 characters"),
  department: z.string().trim().min(2, "Department: at least 2 characters").max(60, "Department: at most 60 characters"),
  location: z.string().trim().min(2, "Location: at least 2 characters").max(80, "Location: at most 80 characters"),
  employment_type: z.enum(EMPLOYMENT_TYPES, "Choose the job type."),
  description: z.string().trim().min(20, "Description: at least 20 characters").max(20000, "Description: at most 20,000 characters"),
  about_us: optText(10, 5000, "About us"),
  apply_email: z.string().trim().max(254).refine((v) => !v || /^[^@\s<>"]+@[^@\s<>"]+\.[A-Za-z]{2,}$/.test(v), "Apply by email: a valid email address").transform((v) => v || null),
  apply_url: z.string().trim().max(500).refine((v) => !v || /^https:\/\/[^\s<>"]+$/.test(v), "Application link: an https:// address").transform((v) => v || null),
  closes_on: z.string().trim().transform((v, ctx) => {
    if (!v) return null;
    const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(v) ?? /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
    if (!m) { ctx.addIssue({ code: "custom", message: "Closing day: dd.mm.yyyy" }); return z.NEVER; }
    return m[0].includes(".") ? `${m[3]}-${m[2]}-${m[1]}` : m[0];
  }),
  published_at: z.string().optional(),
  is_published: z.literal("on").optional().transform(Boolean),
});

const firstMessage = (e: z.ZodError) => e.issues.find((i) => i.message.includes(":") || i.message.startsWith("Choose"))?.message ?? "Please check the values.";

function revalidateCareers(slug?: string) {
  revalidatePath("/admin/careers");
  revalidatePath("/careers");
  if (slug) revalidatePath(`/careers/${slug}`);
}

export async function saveJob(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("careers.manage");
  const parsed = jobSchema.safeParse(formObject(fd));
  if (!parsed.success) return fail(firstMessage(parsed.error));
  const { id, published_at, ...v } = parsed.data;
  const when = fromZoneInput(published_at) ?? (id ? undefined : new Date().toISOString());
  const row = { ...v, ...(when ? { published_at: when } : {}) };
  const supabase = await createSupabaseServerClient();
  if (id) {
    const { data, error } = await supabase.from("job_posts").update(row).eq("id", id).select("slug").maybeSingle();
    if (error) return dbError(error);
    if (!data) return fail("Job opening not found.");
    revalidateCareers(data.slug);
    return ok("Job opening saved.");
  }
  let error;
  for (let i = 0; i < 3; i++) {
    // The address: from the title plus a short random part (stays the same when the title changes later).
    const slug = `${slugify(v.title).replace(/^news$/, "job")}-${crypto.randomUUID().slice(0, 6)}`;
    ({ error } = await supabase.from("job_posts").insert({ ...row, slug }));
    if (!error || error.code !== "23505") break;
  }
  if (error) return dbError(error);
  revalidateCareers();
  return ok(v.is_published ? "Job opening published." : "Job opening saved as a draft.");
}

const publishSchema = z.object({ id: z.guid(), on: z.enum(["1", "0"]) });

export async function setJobPublished(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("careers.manage");
  const parsed = publishSchema.safeParse(formObject(fd));
  if (!parsed.success) return fail("Invalid request.");
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.from("job_posts").update({ is_published: parsed.data.on === "1" }).eq("id", parsed.data.id).select("slug").maybeSingle();
  if (error) return dbError(error);
  if (!data) return fail("Job opening not found.");
  revalidateCareers(data.slug);
  return ok(parsed.data.on === "1" ? "Published." : "Hidden from the website.");
}

export async function deleteJob(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("careers.manage");
  const id = z.guid().safeParse(fd.get("id"));
  if (!id.success) return fail("Invalid request.");
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.from("job_posts").delete().eq("id", id.data).select("slug").maybeSingle();
  if (error) return dbError(error);
  if (!data) return fail("Job opening not found.");
  revalidateCareers(data.slug);
  return ok("Job opening deleted.");
}

/** Reads the first bytes and the size of an uploaded file (public bucket, range request) and checks what it really is. */
async function checkFile(path: string, kind: "image" | "video"): Promise<string | null> {
  const url = publicImageUrl(BUCKET, path);
  const bad = kind === "image" ? "The picture is not a real JPG, PNG or WebP picture." : "The video is not a real MP4 or WebM video.";
  if (!url) return bad;
  try {
    const res = await fetch(url, { headers: { Range: "bytes=0-127" }, cache: "no-store" });
    if (!res.ok) return bad;
    const head = new Uint8Array(await res.arrayBuffer()).subarray(0, 128);
    const size = Number(res.headers.get("content-range")?.split("/")[1] ?? res.headers.get("content-length") ?? NaN);
    if (!Number.isFinite(size) || size <= 0) return bad;
    const check = validateUpload(head, { allowed: kind === "image" ? NEWS_IMAGE_TYPES : NEWS_VIDEO_TYPES, maxBytes: Infinity });
    if (!check.ok || !path.endsWith(`.${check.extension}`)) return bad;
    if (size > NEWS_MAX_BYTES[kind]) return kind === "image" ? "The picture is too big (at most 10 MB)." : "The video is too big (at most 50 MB).";
    return null;
  } catch {
    return "The file could not be checked. Please try again.";
  }
}

const pageSchema = z.object({
  heading: z.string().trim().min(3, "Heading: at least 3 characters").max(80, "Heading: at most 80 characters"),
  intro: optText(10, 400, "Intro"),
  hero_path: z.string().regex(IMG).or(z.string().regex(VID)).or(z.literal("")),
  hero_poster: z.string().regex(IMG).or(z.literal("")),
  remove_hero: z.literal("on").optional().transform(Boolean),
});

/** The Careers page: heading, intro and the background (a picture, or a video with an optional still picture). */
export async function saveCareersPage(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("careers.manage");
  const supabase = await createSupabaseServerClient();
  const bucket = supabase.storage.from(BUCKET);
  const uploaded = [fd.get("hero_path"), fd.get("hero_poster")].map((x) => String(x ?? "")).filter((x) => IMG.test(x) || VID.test(x));
  const failWith = async (message: string) => {
    if (uploaded.length) await bucket.remove(uploaded);
    return fail(message);
  };
  const parsed = pageSchema.safeParse(formObject(fd));
  if (!parsed.success) return failWith(firstMessage(parsed.error));
  const v = parsed.data;
  if (v.hero_poster && !VID.test(v.hero_path)) return failWith("A still picture goes with a background video only.");
  for (const p of [v.hero_path, v.hero_poster].filter(Boolean)) {
    const problem = await checkFile(p, VID.test(p) ? "video" : "image");
    if (problem) return failWith(problem);
  }
  const { data: current } = await supabase.from("careers_page").select("hero_path, hero_poster").eq("id", true).maybeSingle();
  const hero = v.hero_path || (v.remove_hero ? null : current?.hero_path ?? null);
  const poster = v.hero_path ? v.hero_poster || null : v.remove_hero ? null : current?.hero_poster ?? null;
  const { error } = await supabase.from("careers_page").update({ heading: v.heading, intro: v.intro, hero_path: hero, hero_poster: poster }).eq("id", true);
  if (error) {
    const r = dbError(error);
    return failWith(r.ok ? "Could not save." : r.error);
  }
  const unused = [current?.hero_path, current?.hero_poster].filter((p): p is string => !!p && p !== hero && p !== poster);
  if (unused.length) await bucket.remove(unused);
  revalidateCareers();
  return ok("Careers page saved.");
}
