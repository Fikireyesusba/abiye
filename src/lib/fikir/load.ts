import "server-only";
import { getSiteSettings } from "@/lib/catalog/settings";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { RECEIPT_MAX_BYTES } from "@/lib/validation/upload";
import type { Placeholders } from "./body";
import { kbVisible } from "./links";
import { buildIndex, type FikirApp, type FikirConfig, type FikirIntent, type FikirSynonym, type KbArticle, type KbIndex, type Lang, type TemplateKey } from "./engine";

/**
 * Loads what Fiki needs for one app with the privileged client. Callers must have checked who is asking
 * (signed-in user of that app, or a rate-limited public knowledge base search for the customer app).
 * The search index is kept in memory per server instance and rebuilt when an article is added, changed,
 * published, archived or deleted (checked on every request by the articles' ids + updated_at).
 */

export interface FikirSettings extends FikirConfig {
  enabled: boolean; name: string; avatar: string; welcome_en: string; welcome_am: string;
  suggestions: Partial<Record<FikirApp, { en: string; am: string }[]>>;
  daily_limit: number; retention_days: number;
}

/** Common questions of one app (Admin → Knowledge base → Fiki → Suggested questions) in the reader's language. */
export const fikirSuggestions = (s: FikirSettings, app: FikirApp, lang: Lang): string[] =>
  (s.suggestions[app] ?? []).map((x) => (lang === "am" && x.am) || x.en).filter(Boolean);

const ARTICLE_FIELDS = "id, app, slug, category, tags, sort_order, title_en, title_am, summary_en, summary_am, body_en, body_am";
const cache = new Map<FikirApp, { stamp: string; index: KbIndex }>();

export async function getFikirSettings(): Promise<FikirSettings | null> {
  const { data } = await getSupabaseAdmin().from("fikir_settings").select("*").eq("id", true).maybeSingle();
  if (!data) return null;
  return {
    enabled: data.enabled, name: data.name, avatar: data.avatar, welcome_en: data.welcome_en, welcome_am: data.welcome_am,
    suggestions: (data.suggestions ?? {}) as FikirSettings["suggestions"],
    templates: (data.templates ?? {}) as Partial<Record<TemplateKey, { en: string; am: string }>>,
    min_score: data.min_score, related_score: data.related_score, clarify_gap: data.clarify_gap,
    daily_limit: data.daily_limit, retention_days: data.retention_days,
  };
}

/** The search index of the app's published articles (rebuilt only when they changed). */
export async function getKbIndex(app: FikirApp): Promise<KbIndex> {
  const db = getSupabaseAdmin();
  const [{ data: heads }, settings] = await Promise.all([
    db.from("kb_articles").select("id, updated_at").eq("app", app).eq("status", "published").order("id"),
    getSiteSettings(),
  ]);
  const services = settings.services;
  const stamp = `${services.shop}${services.wallet}|` + (heads ?? []).map((h) => `${h.id}:${h.updated_at}`).join("|");
  const hit = cache.get(app);
  if (hit && hit.stamp === stamp) return hit.index;
  const { data } = await db.from("kb_articles").select(ARTICLE_FIELDS).eq("app", app).eq("status", "published");
  // A switched-off service (Admin → Manage services) is not answered about either.
  const index = buildIndex(((data ?? []) as KbArticle[]).filter((a) => kbVisible(app, a.slug, services)));
  cache.set(app, { stamp, index });
  return index;
}

/** Admin "Rebuild search index": forget this server's copy and build it again now. */
export async function rebuildKbIndex(app: FikirApp): Promise<KbIndex> {
  cache.delete(app);
  return getKbIndex(app);
}

export async function getFikirRules(app: FikirApp): Promise<{ synonyms: FikirSynonym[]; intents: FikirIntent[] }> {
  const db = getSupabaseAdmin();
  const [syn, int] = await Promise.all([
    db.from("fikir_synonyms").select("app, term, synonyms").or(`app.is.null,app.eq.${app}`),
    db.from("fikir_intents").select("id, app, name, phrases, article_id, reply_en, reply_am, is_active").eq("app", app).eq("is_active", true),
  ]);
  return { synonyms: (syn.data ?? []) as FikirSynonym[], intents: (int.data ?? []) as FikirIntent[] };
}

/** {name}, {minutes}, {receiptMb} in article texts, from the live settings. */
export async function kbPlaceholders(lang: Lang): Promise<Placeholders> {
  const s = await getSiteSettings();
  return {
    name: s.business.name[lang] || s.business.name.en,
    minutes: String(s.delivery.payment_window_minutes ?? 30),
    receiptMb: String(RECEIPT_MAX_BYTES / 1024 / 1024),
  };
}

/** Daily (cron): delete Fiki conversations not used for longer than the retention period (their messages go with them). */
export async function purgeOldFikirChats(): Promise<number> {
  const s = await getFikirSettings();
  if (!s) return 0;
  const before = new Date(Date.now() - s.retention_days * 86400_000).toISOString();
  const { count } = await getSupabaseAdmin().from("fikir_conversations").delete({ count: "exact" }).lt("last_message_at", before);
  return count ?? 0;
}
