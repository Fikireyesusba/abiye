"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/lib/auth/guards";
import { fromZoneInput } from "@/lib/datetime";
import { publicImageUrl } from "@/lib/storage";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AD_MAX_BYTES, AD_TYPES, validateUpload } from "@/lib/validation/upload";
import { dbError, fail, formObject, ok, type ActionResult } from "./result";

/**
 * Home page advertisements (Admin → Advertisements, permission ads.manage).
 * The browser uploads the file straight to Storage (site-ads/ads/<uuid>.<ext>, allowed only with ads.manage);
 * here the file's real content is checked (picture, GIF or video by its first bytes, and its size) before the ad is saved.
 * A file that fails the check is deleted again.
 */
const AD_PATH = /^ads\/[0-9a-f-]{36}\.(jpg|png|webp|gif|mp4|webm)$/;
const LINK = /^(\/[A-Za-z0-9/_?=&.%-]*|https:\/\/[A-Za-z0-9.-]+\.[A-Za-z]{2,}(\/[A-Za-z0-9/_?=&.%+~#-]*)?)?$/;

const adSchema = z.object({
  id: z.union([z.literal(""), z.guid()]),
  title: z.string().trim().min(2, "Title: at least 2 characters").max(120),
  link_href: z.string().trim().max(300).regex(LINK, "Link: a page on this website starting with / (e.g. /shop) or a full https:// address").transform((v) => v || null),
  // Priority: 1 shows first; when it ends (or a visitor closes it) the next one follows.
  sort_order: z.coerce.number({ message: "Priority: a number, 1 = shown first" }).int("Priority: a whole number").min(1, "Priority: 1 or more (1 = shown first)").max(1000, "Priority: at most 1000"),
  starts_at: z.string().optional(),
  ends_at: z.string().optional(),
  is_active: z.literal("on").optional().transform(Boolean),
  media_path: z.string().regex(AD_PATH).or(z.literal("")),
});

type Kind = "image" | "gif" | "video";

/** Reads the first bytes and the size of the uploaded file (public bucket, range request) and checks what it really is. */
async function checkFile(path: string): Promise<{ ok: true; kind: Kind } | { ok: false; error: string }> {
  const url = publicImageUrl("site-ads", path);
  const bad = { ok: false as const, error: "That file is not a picture (JPG, PNG, WebP), GIF or video (MP4, WebM)." };
  if (!url) return bad;
  let head: Uint8Array;
  let size: number;
  try {
    const res = await fetch(url, { headers: { Range: "bytes=0-127" }, cache: "no-store" });
    if (!res.ok) return bad;
    head = new Uint8Array(await res.arrayBuffer()).subarray(0, 128);
    size = Number(res.headers.get("content-range")?.split("/")[1] ?? res.headers.get("content-length") ?? NaN);
  } catch {
    return { ok: false, error: "The file could not be checked. Please try again." };
  }
  if (!Number.isFinite(size) || size <= 0) return bad;
  const check = validateUpload(head, { allowed: AD_TYPES, maxBytes: Infinity });
  if (!check.ok) return bad;
  const kind: Kind = check.type.startsWith("video/") ? "video" : check.type === "image/gif" ? "gif" : "image";
  if (size > AD_MAX_BYTES[kind]) return { ok: false, error: `Too big: pictures up to 10 MB, GIFs up to 20 MB, videos up to 50 MB.` };
  // The name's ending must match the content (a WebM named .mp4 would not play everywhere).
  if (!path.endsWith(`.${check.extension}`)) return bad;
  return { ok: true, kind };
}

export async function saveAd(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requirePermission("ads.manage");
  const parsed = adSchema.safeParse(formObject(fd));
  const supabase = await createSupabaseServerClient();
  const bucket = supabase.storage.from("site-ads");
  if (!parsed.success) {
    // The file was already uploaded: do not leave it behind.
    const uploaded = String(fd.get("media_path") ?? "");
    if (AD_PATH.test(uploaded)) await bucket.remove([uploaded]);
    return fail(parsed.error.issues.find((i) => i.message.includes(":"))?.message ?? "Please check the values.");
  }
  const v = parsed.data;
  const { data: current } = v.id ? await supabase.from("site_ads").select("media_path, kind").eq("id", v.id).maybeSingle() : { data: null };
  if (v.id && !current) return fail("Advertisement not found.");
  const mediaPath = v.media_path || current?.media_path || "";
  if (!mediaPath) return fail("Choose a picture, GIF or video.");

  let kind = current?.kind as Kind | undefined;
  if (v.media_path && v.media_path !== current?.media_path) {
    const check = await checkFile(v.media_path);
    if (!check.ok) {
      await bucket.remove([v.media_path]);
      return fail(check.error);
    }
    kind = check.kind;
  }
  const starts = fromZoneInput(v.starts_at);
  const ends = fromZoneInput(v.ends_at);
  if (starts && ends && ends <= starts) return fail("The end must be after the start.");
  const row = { title: v.title, link_href: v.link_href, sort_order: v.sort_order, starts_at: starts, ends_at: ends, is_active: v.is_active, media_path: mediaPath, kind: kind! };
  const { error } = v.id ? await supabase.from("site_ads").update(row).eq("id", v.id) : await supabase.from("site_ads").insert(row);
  if (error) {
    if (v.media_path && v.media_path !== current?.media_path) await bucket.remove([v.media_path]);
    return dbError(error);
  }
  if (current?.media_path && current.media_path !== mediaPath && AD_PATH.test(current.media_path)) await bucket.remove([current.media_path]);
  revalidatePath("/admin/ads");
  revalidatePath("/", "layout");
  return ok(v.id ? "Advertisement saved." : "Advertisement added.");
}

/** Show / hide without deleting. */
export async function toggleAd(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requirePermission("ads.manage");
  const parsed = z.object({ id: z.guid(), show: z.enum(["1", "0"]) }).safeParse(formObject(fd));
  if (!parsed.success) return fail("Invalid request.");
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.from("site_ads").update({ is_active: parsed.data.show === "1" }).eq("id", parsed.data.id).select("id").maybeSingle();
  if (error) return dbError(error);
  if (!data) return fail("Advertisement not found.");
  revalidatePath("/admin/ads");
  revalidatePath("/", "layout");
  return ok(parsed.data.show === "1" ? "The ad is showing on the home page." : "The ad is hidden.");
}

export async function deleteAd(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requirePermission("ads.manage");
  const id = z.guid().safeParse(fd.get("id"));
  if (!id.success) return fail("Invalid request.");
  const supabase = await createSupabaseServerClient();
  const { data: row, error } = await supabase.from("site_ads").delete().eq("id", id.data).select("media_path").maybeSingle();
  if (error) return dbError(error);
  if (!row) return fail("Advertisement not found.");
  if (AD_PATH.test(row.media_path)) await supabase.storage.from("site-ads").remove([row.media_path]);
  revalidatePath("/admin/ads");
  revalidatePath("/", "layout");
  return ok("Advertisement deleted.");
}
