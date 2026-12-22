import { getSupabasePublic } from "@/lib/supabase/public";
import type { Database } from "@/lib/supabase/database.types";

export type NewsPost = Database["public"]["Tables"]["news_posts"]["Row"];
export type NewsCard = Pick<NewsPost, "id" | "slug" | "title_en" | "title_am" | "summary_en" | "summary_am" | "cover_path" | "published_at" | "is_pinned" | "video_path" | "video_url">;

const CARD = "id, slug, title_en, title_am, summary_en, summary_am, cover_path, published_at, is_pinned, video_path, video_url";

/** Published news (RLS: published and its time has come): pinned first, then the newest. */
export async function getNewsList(limit = 60): Promise<NewsCard[]> {
  const { data, error } = await getSupabasePublic().from("news_posts").select(CARD)
    .order("is_pinned", { ascending: false }).order("published_at", { ascending: false }).limit(limit);
  // Before migration 0171 is run the table does not exist yet: no news rather than a broken page.
  return error ? [] : (data as NewsCard[]);
}

export async function getNewsPost(slug: string): Promise<NewsPost | null> {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || slug.length > 100) return null;
  const { data, error } = await getSupabasePublic().from("news_posts").select("*").eq("slug", slug).maybeSingle();
  return error ? null : data;
}

/** The 11-character video id of a YouTube address (watch?v=…, youtu.be/…, shorts/…), or null. */
export function youTubeId(url: string | null | undefined): string | null {
  if (!url) return null;
  const m = /^https:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?v=|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{11})(?:[?&][A-Za-z0-9_=&.-]*)?$/.exec(url.trim());
  return m ? m[1] : null;
}

/** "Some title!" → "some-title" (latin letters / digits; Amharic-only titles fall back to "news"). */
export function slugify(title: string): string {
  const s = title.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80).replace(/-+$/, "");
  return s.length >= 3 ? s : "news";
}

/** The text in the visitor's language (Amharic when written, otherwise English). */
export function pickLang<T extends Record<string, unknown>>(row: T, field: "title" | "summary" | "body", locale: string): string {
  const am = row[`${field}_am`];
  return String(locale === "am" && typeof am === "string" && am.trim() ? am : row[`${field}_en`] ?? "");
}
