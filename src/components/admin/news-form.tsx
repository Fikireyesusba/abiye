"use client";
import { useState } from "react";
import { X } from "lucide-react";
import { ActionForm } from "@/components/admin/action-form";
import { Field, fieldClass } from "@/components/admin/ui";
import { DateInput } from "@/components/ui/date-input";
import { saveNews } from "@/lib/admin/news-actions";
import type { ActionResult } from "@/lib/admin/result";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";

const IMAGE_EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const VIDEO_EXT: Record<string, string> = { "video/mp4": "mp4", "video/webm": "webm" };

export interface NewsValues {
  id: string; title_en: string; title_am: string | null; summary_en: string; summary_am: string | null; body_en: string; body_am: string | null;
  video_url: string | null; has_video: boolean; is_published: boolean; is_pinned: boolean; published: string;
  gallery: { path: string; url: string }[];
}

async function upload(file: File, ext: string): Promise<string | null> {
  const path = `news/${crypto.randomUUID()}.${ext}`;
  const { error } = await createSupabaseBrowserClient().storage.from("site-news").upload(path, file, { contentType: file.type, cacheControl: "31536000" });
  return error ? null : path;
}

/** Uploads the chosen files straight to Storage (only with news.manage), then saves; the server checks each file's real content. */
async function submitNews(prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const cover = fd.get("cover");
  const video = fd.get("video");
  const photos = fd.getAll("photos").filter((f): f is File => f instanceof File && f.size > 0);
  for (const k of ["cover", "video", "photos"]) fd.delete(k);
  fd.set("cover_path", "");
  fd.set("video_path", "");
  fd.set("gallery_add", "");
  const kept = String(fd.get("gallery_keep") ?? "").split(",").filter(Boolean).length;
  if (kept + photos.length > 12) return { ok: false, error: "Photos: at most 12 in one post." };
  const done: string[] = [];
  const cleanup = async () => { if (done.length) await createSupabaseBrowserClient().storage.from("site-news").remove(done); };
  const put = async (file: File, kind: "image" | "video") => {
    const ext = (kind === "image" ? IMAGE_EXT : VIDEO_EXT)[file.type];
    if (!ext) return { error: kind === "image" ? "Photos: JPG, PNG or WebP only." : "Video: MP4 or WebM only (or paste a YouTube link)." };
    if (file.size > (kind === "image" ? 10 : 50) * 1024 * 1024) return { error: kind === "image" ? "A photo is too big (at most 10 MB)." : "The video is too big (at most 50 MB; use a YouTube link for longer videos)." };
    const path = await upload(file, ext);
    if (!path) return { error: "Upload failed. Check your connection and try again." };
    done.push(path);
    return { path };
  };
  if (cover instanceof File && cover.size > 0) {
    const r = await put(cover, "image");
    if (r.error) { await cleanup(); return { ok: false, error: r.error }; }
    fd.set("cover_path", r.path!);
  }
  if (video instanceof File && video.size > 0) {
    const r = await put(video, "video");
    if (r.error) { await cleanup(); return { ok: false, error: r.error }; }
    fd.set("video_path", r.path!);
  }
  const added: string[] = [];
  for (const p of photos) {
    const r = await put(p, "image");
    if (r.error) { await cleanup(); return { ok: false, error: r.error }; }
    added.push(r.path!);
  }
  fd.set("gallery_add", added.join(","));
  return saveNews(prev, fd);
}

export function NewsForm({ n }: { n?: NewsValues }) {
  const id = n?.id ?? "new";
  const [keep, setKeep] = useState(n?.gallery ?? []);
  return (
    <ActionForm action={submitNews} hidden={{ id: n?.id ?? "", gallery_keep: keep.map((g) => g.path).join(",") }}
      submitLabel="Save news post" locked={n ? undefined : false} resetOnSuccess={!n}>
      <div className="grid gap-3 lg:grid-cols-2">
        <Field label="Title" htmlFor={`nt-${id}`}>
          <input id={`nt-${id}`} name="title_en" required minLength={3} maxLength={160} defaultValue={n?.title_en} className={fieldClass} data-testid="news-title" />
        </Field>
        <Field label="Title in Amharic (optional)" htmlFor={`nta-${id}`}>
          <input id={`nta-${id}`} name="title_am" maxLength={160} defaultValue={n?.title_am ?? ""} className={fieldClass} lang="am" />
        </Field>
        <Field label="Short summary (shown on the cards)" htmlFor={`ns-${id}`}>
          <textarea id={`ns-${id}`} name="summary_en" required minLength={10} maxLength={300} rows={3} defaultValue={n?.summary_en} className={fieldClass} data-testid="news-summary" />
        </Field>
        <Field label="Summary in Amharic (optional)" htmlFor={`nsa-${id}`}>
          <textarea id={`nsa-${id}`} name="summary_am" maxLength={300} rows={3} defaultValue={n?.summary_am ?? ""} className={fieldClass} lang="am" />
        </Field>
        <Field label="Full text (an empty line starts a new paragraph)" htmlFor={`nb-${id}`}>
          <textarea id={`nb-${id}`} name="body_en" required minLength={20} maxLength={20000} rows={10} defaultValue={n?.body_en} className={fieldClass} data-testid="news-body" />
        </Field>
        <Field label="Full text in Amharic (optional)" htmlFor={`nba-${id}`}>
          <textarea id={`nba-${id}`} name="body_am" maxLength={20000} rows={10} defaultValue={n?.body_am ?? ""} className={fieldClass} lang="am" />
        </Field>

        <Field label={n ? "Replace the cover picture (optional)" : "Cover picture (JPG, PNG or WebP, up to 10 MB)"} htmlFor={`nc-${id}`}>
          <input id={`nc-${id}`} name="cover" type="file" accept="image/jpeg,image/png,image/webp" required={!n} className="text-sm" data-testid="news-cover" />
        </Field>
        <Field label="More photos (optional, up to 12)" htmlFor={`np-${id}`}>
          <input id={`np-${id}`} name="photos" type="file" multiple accept="image/jpeg,image/png,image/webp" className="text-sm" data-testid="news-photos" />
        </Field>
        <Field label={n?.has_video ? "Replace the video (optional)" : "Video file (optional, MP4 or WebM, up to 50 MB)"} htmlFor={`nv-${id}`}>
          <input id={`nv-${id}`} name="video" type="file" accept="video/mp4,video/webm" className="text-sm" data-testid="news-video" />
          {n?.has_video && <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" name="remove_video" className="size-4" /> Remove the current video</label>}
        </Field>
        <Field label="YouTube link (optional, for longer videos)" htmlFor={`ny-${id}`}>
          <input id={`ny-${id}`} name="video_url" maxLength={300} defaultValue={n?.video_url ?? ""} placeholder="https://www.youtube.com/watch?v=…" className={fieldClass} data-testid="news-youtube" />
        </Field>
        <Field label="Publish time (empty = now; a later time = scheduled)" htmlFor={`nd-${id}`}>
          <DateInput kind="datetime" id={`nd-${id}`} name="published_at" defaultValue={n?.published} className={fieldClass} />
        </Field>
        <div className="flex flex-col justify-end gap-2 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" name="is_published" defaultChecked={n?.is_published ?? true} className="size-4 accent-[var(--primary)]" data-testid="news-published" /> Published (visitors can see it)</label>
          <label className="flex items-center gap-2"><input type="checkbox" name="is_pinned" defaultChecked={n?.is_pinned ?? false} className="size-4 accent-[var(--primary)]" /> Pin to the top</label>
        </div>
      </div>
      {keep.length > 0 && (
        <div className="mt-3">
          <p className="mb-1.5 text-sm font-medium">Photos in this post</p>
          <ul className="flex flex-wrap gap-2">
            {keep.map((g) => (
              <li key={g.path} className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element -- small admin preview */}
                <img src={g.url} alt="" className="size-20 rounded-md border object-cover" />
                <button type="button" onClick={() => setKeep((k) => k.filter((x) => x.path !== g.path))} aria-label="Remove this photo"
                  className="absolute -top-2 -right-2 flex size-6 items-center justify-center rounded-full border bg-background shadow-sm hover:bg-destructive hover:text-white">
                  <X className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </ActionForm>
  );
}
