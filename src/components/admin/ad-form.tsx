"use client";
import { ActionForm } from "@/components/admin/action-form";
import { Field, fieldClass } from "@/components/admin/ui";
import { saveAd } from "@/lib/admin/ad-actions";
import type { ActionResult } from "@/lib/admin/result";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";

const EXT: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "video/mp4": "mp4", "video/webm": "webm",
};
const MAX_MB = (type: string) => (type.startsWith("video/") ? 50 : type === "image/gif" ? 20 : 10);
export const AD_ACCEPT = Object.keys(EXT).join(",");

export interface AdValues {
  id: string; title: string; link_href: string | null; sort_order: number; is_active: boolean; starts: string; ends: string;
}

/** Uploads the chosen file straight to Storage (only with ads.manage), then saves; the server checks the file's real content. */
async function submitAd(prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const file = fd.get("media");
  fd.delete("media");
  fd.set("media_path", "");
  if (file instanceof File && file.size > 0) {
    const ext = EXT[file.type];
    if (!ext) return { ok: false, error: "Use a picture (JPG, PNG, WebP), a GIF or a video (MP4, WebM)." };
    if (file.size > MAX_MB(file.type) * 1024 * 1024) return { ok: false, error: `Too big: at most ${MAX_MB(file.type)} MB for this kind of file.` };
    const path = `ads/${crypto.randomUUID()}.${ext}`;
    const { error } = await createSupabaseBrowserClient().storage.from("site-ads").upload(path, file, { contentType: file.type, cacheControl: "31536000" });
    if (error) return { ok: false, error: "Upload failed. Check your connection and try again." };
    fd.set("media_path", path);
  }
  return saveAd(prev, fd);
}

/** `nextPriority`: suggested priority for a new ad (after the existing ones). */
export function AdForm({ a, nextPriority = 1 }: { a?: AdValues; nextPriority?: number }) {
  const id = a?.id ?? "new";
  return (
    <ActionForm action={submitAd} hidden={{ id: a?.id ?? "" }} submitLabel={a ? "Save advertisement" : "Add advertisement"} resetOnSuccess={!a}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={a ? "Replace the file (optional)" : "Picture, GIF or video"} htmlFor={`am-${id}`}
          hint="Pictures (JPG, PNG, WebP) up to 10 MB · GIF up to 20 MB · video (MP4, WebM) with sound up to 50 MB. Square or 4:5 works best.">
          <input id={`am-${id}`} name="media" type="file" accept={AD_ACCEPT} required={!a} className="text-sm" data-testid="ad-file" />
        </Field>
        <Field label="Title" htmlFor={`at-${id}`} hint="Not shown on the ad; read aloud by screen readers and shown in this list.">
          <input id={`at-${id}`} name="title" required minLength={2} maxLength={120} defaultValue={a?.title} className={fieldClass} data-testid="ad-title" />
        </Field>
        <Field label="Link (optional)" htmlFor={`al-${id}`} hint="Where a tap on the ad goes: a page here (/shop) or another website (https://…).">
          <input id={`al-${id}`} name="link_href" maxLength={300} defaultValue={a?.link_href ?? ""} placeholder="/shop" className={fieldClass} data-testid="ad-link" />
        </Field>
        <Field label="Priority" htmlFor={`ao-${id}`} hint="1 = shown first. When it ends, or a visitor closes it, priority 2 follows (two minutes after closing), and so on.">
          <input id={`ao-${id}`} name="sort_order" type="number" required min={1} max={1000} defaultValue={a?.sort_order || nextPriority} className={fieldClass} data-testid="ad-priority" />
        </Field>
        <Field label="Show from (optional)" htmlFor={`af-${id}`}><input id={`af-${id}`} name="starts_at" type="datetime-local" defaultValue={a?.starts} className={fieldClass} /></Field>
        <Field label="Show until (optional)" htmlFor={`au-${id}`}><input id={`au-${id}`} name="ends_at" type="datetime-local" defaultValue={a?.ends} className={fieldClass} /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="is_active" defaultChecked={a?.is_active ?? true} className="size-4 accent-[var(--primary)]" /> Show on the home page</label>
      </div>
    </ActionForm>
  );
}
