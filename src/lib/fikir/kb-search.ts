import "server-only";
import { clientIpKey, rateLimit } from "@/lib/security/rate-limit";
import { fillPlaceholders } from "./body";
import { articleTitle, excerpt, searchArticles, sectionFor, type FikirApp, type Lang } from "./engine";
import { getFikirRules, getFikirSettings, getKbIndex, kbPlaceholders } from "./load";

export interface KbSearchHit { articleId: string; slug: string; title: string; heading: string | null; snippet: string }

/**
 * Knowledge base search box (the same engine as Fikir, without the chat). Public for the customer app,
 * so it is limited per IP (30 searches a minute) before the privileged client is used.
 * Returns null when the limit is reached.
 */
export async function searchKb(app: FikirApp, query: string, lang: Lang): Promise<KbSearchHit[] | null> {
  const q = query.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 200);
  if (q.length < 2) return [];
  if (!(await rateLimit(`kb-search:${await clientIpKey()}`, 30, 60))) return null;
  const [index, rules, settings, ph] = await Promise.all([getKbIndex(app), getFikirRules(app), getFikirSettings(), kbPlaceholders(lang)]);
  const hits = searchArticles(q, index, rules.synonyms, { related_score: settings?.related_score ?? 0.2 }, lang, 12);
  return hits.flatMap((h) => {
    const a = index.articles.get(h.articleId);
    if (!a) return [];
    const doc = sectionFor(index, h.doc, lang);
    return [{ articleId: a.id, slug: a.slug, title: articleTitle(a, lang), heading: doc.heading, snippet: excerpt(fillPlaceholders(doc.text, ph), 220).text }];
  });
}
