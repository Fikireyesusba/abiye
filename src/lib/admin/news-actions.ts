"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireEdit } from "@/lib/auth/guards";
import { fromZoneInput } from "@/lib/datetime";
import { slugify, youTubeId } from "@/lib/news/news";
import { publicImageUrl } from "@/lib/storage";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { NEWS_IMAGE_TYPES, NEWS_MAX_BYTES, NEWS_VIDEO_TYPES, validateUpload } from "@/lib/validation/upload";
import { dbError, fail, formObject, ok, type ActionResult } from "./result";

/**
 * News (Admin → News, permission news.manage). The browser uploads the files straight to Storage
 * (site-news/news/<uuid>.<ext>, allowed only with news.manage); here each new file's real content (first bytes) and size
 * are checked before the post is saved. Files that fail, and files no longer used by the post, are deleted.
 */
const IMG = /^news\/[0-9a-f-]{36}\.(jpg|png|webp)$/;
const VID = /^news\/[0-9a-f-]{36}\.(mp4|webm)$/;
const BUCKET = "site-news";

const paths = (re: RegExp) => z.string().transform((v) => v.split(",").map((x) => x.trim()).filter(Boolean)).pipe(z.array(z.string().regex(re)).max(12, "Photos: at most 12"));
const optText = (min: number, max: number, label: string) =>
  z.string().trim().max(max, `${label}: at most ${max} characters`).refine((v) => !v || v.length >= min, `${label}: at least ${min} characters`).transform((v) => v || null);

const newsSchema = z.object({
  id: z.union([z.literal(""), z.guid()]),
  title_en: z.string().trim().min(3, "Title: at least 3 characters").max(160, "Title: at most 160 characters"),
  title_am: optText(3, 160, "Amharic title"),
  summary_en: z.string().trim().min(10, "Summary: at least 10 characters").max(300, "Summary: at most 300 characters"),
  summary_am: optText(10, 300, "Amharic summary"),
  body_en: z.string().trim().min(20, "Full text: at least 20 characters").max(20000, "Full text: at most 20,000 characters"),
  body_am: optText(20, 20000, "Amharic full text"),
  video_url: z.string().trim().max(300).refine((v) => !v || youTubeId(v), "YouTube link: a youtube.com/watch?v=…, youtu.be/… or youtube.com/shorts/… address").transform((v) => v || null),
  published_at: z.string().optional(),
  is_published: z.literal("on").optional().transform(Boolean),
  is_pinned: z.literal("on").optional().transform(Boolean),
  remove_video: z.literal("on").optional().transform(Boolean),
  cover_path: z.string().regex(IMG).or(z.literal("")),
  video_path: z.string().regex(VID).or(z.literal("")),
  gallery_add: paths(IMG),
  gallery_keep: paths(IMG),
});

/** Reads the first bytes and the size of an uploaded file (public bucket, range request) and checks what it really is. */
async function checkFile(path: string, kind: "image" | "video"): Promise<string | null> {
  const url = publicImageUrl(BUCKET, path);
  const bad = kind === "image" ? "A photo is not a real picture (JPG, PNG or WebP)." : "The video is not a real MP4 or WebM video.";
  if (!url) return bad;
  try {
    const res = await fetch(url, { headers: { Range: "bytes=0-127" }, cache: "no-store" });
    if (!res.ok) return bad;
    const head = new Uint8Array(await res.arrayBuffer()).subarray(0, 128);
    const size = Number(res.headers.get("content-range")?.split("/")[1] ?? res.headers.get("content-length") ?? NaN);
    if (!Number.isFinite(size) || size <= 0) return bad;
    const check = validateUpload(head, { allowed: kind === "image" ? NEWS_IMAGE_TYPES : NEWS_VIDEO_TYPES, maxBytes: Infinity });
    if (!check.ok || !path.endsWith(`.${check.extension}`)) return bad;
    if (size > NEWS_MAX_BYTES[kind]) return kind === "image" ? "A photo is too big (at most 10 MB)." : "The video is too big (at most 50 MB).";
    return null;
  } catch {
    return "The files could not be checked. Please try again.";
  }
}

export async function saveNews(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("news.manage");
  const supabase = await createSupabaseServerClient();
  const bucket = supabase.storage.from(BUCKET);
  // Everything uploaded for this save (removed again if the save does not go through).
  const uploaded = [fd.get("cover_path"), fd.get("video_path"), ...String(fd.get("gallery_add") ?? "").split(",")]
    .map((x) => String(x ?? "").trim()).filter((x) => IMG.test(x) || VID.test(x));
  const failWith = async (message: string) => {
    if (uploaded.length) await bucket.remove(uploaded);
    return fail(message);
  };

  const parsed = newsSchema.safeParse(formObject(fd));
  if (!parsed.success) return failWith(parsed.error.issues.find((i) => i.message.includes(":"))?.message ?? "Please check the values.");
  const v = parsed.data;
  const { data: current } = v.id ? await supabase.from("news_posts").select("slug, cover_path, video_path, gallery").eq("id", v.id).maybeSingle() : { data: null };
  if (v.id && !current) return failWith("News post not found.");

  const cover = v.cover_path || current?.cover_path || "";
  if (!cover) return failWith("Choose a cover picture.");
  // Kept photos must be this post's own; new ones are added after them.
  const keep = v.gallery_keep.filter((p) => current?.gallery.includes(p));
  const gallery = [...keep, ...v.gallery_add];
  if (gallery.length > 12) return failWith("Photos: at most 12.");
  const video = v.video_path || (v.remove_video ? null : current?.video_path ?? null);

  for (const p of [v.cover_path, ...v.gallery_add].filter(Boolean)) {
    const problem = await checkFile(p, "image");
    if (problem) return failWith(problem);
  }
  if (v.video_path) {
    const problem = await checkFile(v.video_path, "video");
    if (problem) return failWith(problem);
  }

  const when = fromZoneInput(v.published_at) ?? (v.id ? undefined : new Date().toISOString());
  const row = {
    title_en: v.title_en, title_am: v.title_am, summary_en: v.summary_en, summary_am: v.summary_am, body_en: v.body_en, body_am: v.body_am,
    video_url: v.video_url, cover_path: cover, video_path: video, gallery, is_published: v.is_published, is_pinned: v.is_pinned,
    ...(when ? { published_at: when } : {}),
  };
  let error;
  if (v.id) {
    ({ error } = await supabase.from("news_posts").update(row).eq("id", v.id));
  } else {
    // The address: from the English title plus a short random part (stays the same when the title changes later).
    for (let i = 0; i < 3; i++) {
      const slug = `${slugify(v.title_en)}-${crypto.randomUUID().slice(0, 6)}`;
      ({ error } = await supabase.from("news_posts").insert({ ...row, slug }));
      if (!error || error.code !== "23505") break;
    }
  }
  if (error) {
    if (uploaded.length) await bucket.remove(uploaded);
    return dbError(error);
  }
  // Files the post no longer uses.
  const before = current ? [current.cover_path, current.video_path, ...current.gallery] : [];
  const now = new Set([cover, video, ...gallery]);
  const unused = before.filter((p): p is string => !!p && !now.has(p) && (IMG.test(p) || VID.test(p)));
  if (unused.length) await bucket.remove(unused);
  revalidateNews(current?.slug);
  return ok(v.id ? "News post saved." : v.is_published ? "News post published." : "News post saved as a draft.");
}

function revalidateNews(slug?: string) {
  revalidatePath("/admin/news");
  revalidatePath("/news");
  if (slug) revalidatePath(`/news/${slug}`);
  revalidatePath("/", "layout");
}

const flagSchema = z.object({ id: z.guid(), field: z.enum(["is_published", "is_pinned"]), on: z.enum(["1", "0"]) });

/** Publish / hide, pin / unpin. */
export async function setNewsFlag(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("news.manage");
  const parsed = flagSchema.safeParse(formObject(fd));
  if (!parsed.success) return fail("Invalid request.");
  const { id, field, on } = parsed.data;
  const supabase = await createSupabaseServerClient();
  const patch = field === "is_published" ? { is_published: on === "1" } : { is_pinned: on === "1" };
  const { data, error } = await supabase.from("news_posts").update(patch).eq("id", id).select("slug").maybeSingle();
  if (error) return dbError(error);
  if (!data) return fail("News post not found.");
  revalidateNews(data.slug);
  return ok(field === "is_published" ? (on === "1" ? "Published." : "Hidden from the website.") : on === "1" ? "Pinned to the top." : "No longer pinned.");
}

export async function deleteNews(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("news.manage");
  const id = z.guid().safeParse(fd.get("id"));
  if (!id.success) return fail("Invalid request.");
  const supabase = await createSupabaseServerClient();
  const { data: row, error } = await supabase.from("news_posts").delete().eq("id", id.data).select("slug, cover_path, video_path, gallery").maybeSingle();
  if (error) return dbError(error);
  if (!row) return fail("News post not found.");
  const files = [row.cover_path, row.video_path, ...row.gallery].filter((p): p is string => !!p && (IMG.test(p) || VID.test(p)));
  if (files.length) await supabase.storage.from(BUCKET).remove(files);
  revalidateNews(row.slug);
  return ok("News post deleted.");
}
