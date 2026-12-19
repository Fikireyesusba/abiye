import "server-only";
import type { KbFullArticle, KbListItem } from "@/components/kb/kb-views";
import { getSiteSettings } from "@/lib/catalog/settings";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { FikirApp } from "./engine";
import { kbVisible } from "./links";

const LIST = "id, slug, category, title_en, title_am, summary_en, summary_am, sort_order, cat:kb_categories(name_am, sort_order)";
type Row = Omit<KbListItem, "category_am" | "category_order"> & { cat: { name_am: string; sort_order: number } | null };
/** The category's Amharic name and place in the list (Admin → Knowledge base → Categories) go with each article. */
const withCategory = <T extends Row>({ cat, ...a }: T) => ({ ...a, category_am: cat?.name_am ?? "", category_order: cat?.sort_order ?? 10000 });
const SLUG = /^[a-z0-9][a-z0-9-]{0,79}$/;

/**
 * Published articles of one app, read as the visitor (RLS: customer articles are public; courier and shop
 * articles only for that app's users). Articles about a switched-off service are hidden.
 */
export async function listKbArticles(app: FikirApp): Promise<KbListItem[]> {
  const [{ data }, s] = await Promise.all([
    (await createSupabaseServerClient()).from("kb_articles").select(LIST).eq("app", app).eq("status", "published").order("sort_order").limit(500),
    getSiteSettings(),
  ]);
  return ((data ?? []) as unknown as Row[]).map(withCategory).filter((a) => kbVisible(app, a.slug, s.services));
}

/** One published article + up to 4 others of the same category. */
export async function getKbArticle(app: FikirApp, slug: string): Promise<{ article: KbFullArticle; related: KbListItem[] } | null> {
  if (!SLUG.test(slug)) return null;
  const s = await getSiteSettings();
  if (!kbVisible(app, slug, s.services)) return null;
  const db = await createSupabaseServerClient();
  const { data } = await db.from("kb_articles").select(`${LIST}, body_en, body_am, updated_at`).eq("app", app).eq("slug", slug).eq("status", "published").maybeSingle();
  if (!data) return null;
  const { data: rel } = await db.from("kb_articles").select(LIST).eq("app", app).eq("status", "published").eq("category", data.category).neq("id", data.id).order("sort_order").limit(4);
  return { article: withCategory(data as unknown as Row & Omit<KbFullArticle, "category_am" | "category_order">), related: ((rel ?? []) as unknown as Row[]).map(withCategory).filter((a) => kbVisible(app, a.slug, s.services)) };
}
