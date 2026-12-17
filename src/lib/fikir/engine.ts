/**
 * Fiki — the knowledge base assistant. A self-contained search engine over the published articles of ONE app
 * (customer website, courier app or Business app). No outside AI: answers are always excerpts of real articles,
 * never invented text.
 *
 *   buildIndex()  articles → sections (per language) with weighted fields (title, tags, heading, category, summary, text)
 *   search()      query → words (stemmed, stop words removed) + synonyms + typo tolerance → a confidence 0–1 per article
 *   respond()     small talk / intents / search → an answer, a clarifying question, or "no reliable answer" + ticket offer
 *
 * The Retriever interface keeps the search part replaceable (e.g. semantic search later) without changing respond().
 */
import { fillPlaceholders, parseKbBody, sectionText, type Placeholders } from "./body";
import { normalize, terms, wordMatch, words } from "./text";

export const FIKIR_APPS = ["customer", "courier", "shop"] as const;
export type FikirApp = (typeof FIKIR_APPS)[number];
export type Lang = "en" | "am";
type L = { en: string; am: string };

export interface KbArticle {
  id: string; app: FikirApp; slug: string; category: string; tags: string[]; sort_order: number;
  title_en: string; title_am: string; summary_en: string; summary_am: string; body_en: string; body_am: string;
}
export interface FikirSynonym { app: FikirApp | null; term: string; synonyms: string[] }
export interface FikirIntent { id: string; app: FikirApp; name: string; phrases: string[]; article_id: string | null; reply_en: string; reply_am: string; is_active: boolean }
export interface FikirConfig {
  min_score: number; related_score: number; clarify_gap: number;
  templates: Partial<Record<TemplateKey, L>>;
}
export type TemplateKey = "answer" | "clarify" | "no_answer" | "related" | "greeting" | "thanks" | "ticket_offer";
export type Outcome = "answer" | "intent" | "clarify" | "no_answer" | "greeting" | "thanks";

export const DEFAULT_TEMPLATES: Record<TemplateKey, L> = {
  answer: { en: "Here is what our article \"{title}\" says:", am: "«{title}» የሚለው ጽሑፋችን እንዲህ ይላል፦" },
  clarify: { en: "I found a few topics. Which one do you mean?", am: "ጥቂት ርዕሶች አግኝቻለሁ። የትኛውን ማለትዎ ነው?" },
  no_answer: { en: "Sorry, I could not find a reliable answer to that in our knowledge base.", am: "ይቅርታ፣ ለዚያ አስተማማኝ መልስ በእውቀት ማዕከላችን ውስጥ አላገኘሁም።" },
  related: { en: "These articles might be related:", am: "እነዚህ ጽሑፎች ሊዛመዱ ይችላሉ፦" },
  greeting: { en: "Hello! What would you like to know?", am: "ሰላም! ምን ማወቅ ይፈልጋሉ?" },
  thanks: { en: "You're welcome! Anything else?", am: "ምንም አይደለም! ሌላ ነገር አለ?" },
  ticket_offer: { en: "Would you like to send this question to our team as a support ticket?", am: "ይህን ጥያቄ እንደ የድጋፍ ቲኬት ለቡድናችን መላክ ይፈልጋሉ?" },
};

// ------------------------------------------------------------------ index

const FIELD = { title: 1, tags: 0.95, heading: 0.95, category: 0.8, summary: 0.8, text: 0.7 } as const;

interface SectionDoc {
  articleId: string; lang: Lang; idx: number; heading: string | null; text: string;
  /** indexed term → best field weight in this section (article fields included) */
  fields: Map<string, number>;
}
export interface KbIndex {
  articles: Map<string, KbArticle>;
  docs: SectionDoc[];
  docsByArticle: Map<string, SectionDoc[]>;
  /** term → number of articles containing it (for word weights) */
  df: Map<string, number>;
  vocab: string[];
  articleCount: number;
  sectionCount: number;
}

function addTerms(map: Map<string, number>, text: string, weight: number) {
  for (const t of terms(text)) if ((map.get(t) ?? 0) < weight) map.set(t, weight);
}

export function buildIndex(articles: KbArticle[]): KbIndex {
  const docs: SectionDoc[] = [];
  const docsByArticle = new Map<string, SectionDoc[]>();
  const df = new Map<string, number>();
  for (const a of articles) {
    const base = new Map<string, number>();
    addTerms(base, `${a.title_en} ${a.title_am}`, FIELD.title);
    addTerms(base, a.tags.join(" "), FIELD.tags);
    addTerms(base, a.category, FIELD.category);
    addTerms(base, `${a.summary_en} ${a.summary_am}`, FIELD.summary);
    const mine: SectionDoc[] = [];
    for (const lang of ["en", "am"] as const) {
      const body = lang === "en" ? a.body_en : a.body_am;
      if (!body.trim()) continue;
      parseKbBody(body).forEach((s, idx) => {
        const fields = new Map(base);
        if (s.heading) addTerms(fields, s.heading, FIELD.heading);
        const text = sectionText(s);
        addTerms(fields, text, FIELD.text);
        mine.push({ articleId: a.id, lang, idx, heading: s.heading, text, fields });
      });
    }
    if (!mine.length) continue;
    docs.push(...mine);
    docsByArticle.set(a.id, mine);
    const seen = new Set<string>();
    for (const d of mine) for (const t of d.fields.keys()) seen.add(t);
    for (const t of seen) df.set(t, (df.get(t) ?? 0) + 1);
  }
  return {
    articles: new Map(articles.filter((a) => docsByArticle.has(a.id)).map((a) => [a.id, a])),
    docs, docsByArticle, df, vocab: [...df.keys()], articleCount: docsByArticle.size, sectionCount: docs.length,
  };
}

// ------------------------------------------------------------------ query

interface Slot { weight: number; candidates: { term: string; w: number }[] }

/** Synonym groups that apply to this app: every member (word or phrase) stands for the others. */
function synonymGroups(synonyms: FikirSynonym[]): string[][] {
  return synonyms.map((s) => [s.term, ...s.synonyms].map(normalize).filter(Boolean));
}

/** The query as slots: each meaningful word, with its synonyms as alternatives. */
export function parseQuery(query: string, synonyms: FikirSynonym[], weight = 1): Slot[] {
  const q = ` ${normalize(query)} `;
  const qTerms = [...new Set(terms(query))];
  const slots: Slot[] = qTerms.map((t) => ({ weight, candidates: [{ term: t, w: 1 }] }));
  for (const group of synonymGroups(synonyms)) {
    // Which slots does this group touch? A member phrase in the query, or a member word ≈ a query word.
    const touched = new Set<number>();
    for (const member of group) {
      const mTerms = terms(member);
      if (!mTerms.length) continue;
      if (member.includes(" ") && q.includes(` ${member} `)) {
        mTerms.forEach((mt) => { const i = qTerms.indexOf(mt); if (i >= 0) touched.add(i); });
        if (!mTerms.some((mt) => qTerms.includes(mt)) && qTerms.length) touched.add(0);
      } else if (mTerms.length === 1) {
        qTerms.forEach((qt, i) => { if (wordMatch(qt, mTerms[0]) >= 0.85) touched.add(i); });
      }
    }
    if (!touched.size) continue;
    // Words that are already in the question are not alternatives for each other ("promo code" → not code for promo).
    const alt = group.flatMap((m) => terms(m)).filter((t) => !qTerms.includes(t));
    for (const i of touched) {
      for (const t of alt) if (!slots[i].candidates.some((c) => c.term === t)) slots[i].candidates.push({ term: t, w: 0.75 });
    }
  }
  return slots;
}

// ------------------------------------------------------------------ retrieval

export interface ArticleHit { articleId: string; confidence: number; doc: SectionDoc }
export interface Retriever { search(index: KbIndex, slots: Slot[], lang: Lang): ArticleHit[] }

/** Lexical retriever: weighted word coverage with typo tolerance (the default). */
export const lexicalRetriever: Retriever = {
  search(index, slots, lang) {
    if (!slots.length || !index.docs.length) return [];
    const n = index.articleCount;
    const idf = (t: string) => Math.log(1 + (n + 0.5) / ((index.df.get(t) ?? 0) + 0.5));
    const maxIdf = Math.log(1 + (n + 0.5) / 0.5);
    // Each candidate word → the indexed words it matches (exact, typo, prefix).
    const matches = slots.map((s) => s.candidates.map((c) => {
      const out: { term: string; q: number }[] = [];
      if (index.df.has(c.term)) out.push({ term: c.term, q: c.w });
      for (const v of index.vocab) {
        if (v === c.term) continue;
        const m = wordMatch(c.term, v);
        if (m > 0) out.push({ term: v, q: m * c.w });
      }
      return out;
    }).flat());
    // Word weight = how rare the best matching word is; a word found nowhere still counts (lowers confidence).
    // Very short words found nowhere ("hw", "u") are noise and are left out.
    const slotW = slots.map((s, i) => s.weight * (matches[i].length ? Math.max(...matches[i].map((m) => idf(m.term) * m.q)) : s.candidates[0].term.length <= 2 ? 0 : maxIdf * 0.5));
    const total = slotW.reduce((a, b) => a + b, 0) || 1;
    const scoreDoc = (fields: Map<string, number>) => slots.reduce((sum, _s, i) => {
      let best = 0;
      for (const m of matches[i]) { const f = fields.get(m.term); if (f && m.q * f > best) best = m.q * f; }
      return sum + slotW[i] * best;
    }, 0) / total;

    const hits: ArticleHit[] = [];
    for (const [articleId, docs] of index.docsByArticle) {
      let bestDoc = docs[0];
      let bestConf = -1;
      const union = new Map<string, number>();
      for (const d of docs) {
        const c = scoreDoc(d.fields) + (d.lang === lang ? 0.001 : 0);
        if (c > bestConf) { bestConf = c; bestDoc = d; }
        for (const [t, w] of d.fields) if ((union.get(t) ?? 0) < w) union.set(t, w);
      }
      // A question spread over several sections still finds the article (slightly lower than one section answering it all).
      const confidence = Math.min(1, Math.max(bestConf, scoreDoc(union) * 0.95));
      if (confidence > 0) hits.push({ articleId, confidence, doc: bestDoc });
    }
    return hits.sort((a, b) => b.confidence - a.confidence || index.articles.get(a.articleId)!.sort_order - index.articles.get(b.articleId)!.sort_order);
  },
};

// ------------------------------------------------------------------ answering

export interface ArticleRef { articleId: string; slug: string; title: string }
export interface FikirReply {
  outcome: Outcome;
  confidence: number;
  text: string;
  answer?: ArticleRef & { heading: string | null; excerpt: string; truncated: boolean };
  options?: ArticleRef[];
  related?: ArticleRef[];
  offerTicket: boolean;
  articleIds: string[];
}
export interface FikirContext { prevQuery?: string; prevArticleIds?: string[] }
export interface RespondInput {
  query: string;
  /** The user picked an article from a clarifying question. */
  choose?: string;
  lang: Lang;
  context?: FikirContext;
}

const GREETINGS = new Set(["hi", "hello", "hey", "hiya", "selam", "salam", "good", "morning", "afternoon", "evening", "ሰላም", "ጤና", "ይስጥልኝ", "እንደምን", "አደሩ", "ዋሉ", "አመሹ", "there", "fiki", "fikir", "ፊኪ", "ፍቅር"]);
const THANKS = new Set(["thanks", "thank", "you", "thx", "ty", "ok", "okay", "great", "cool", "nice", "perfect", "good", "got", "it", "አመሰግናለሁ", "እናመሰግናለን", "እሺ", "ጥሩ", "በጣም", "አመሰግናለው"]);
const HUMAN = ["talk to a person", "talk to a human", "real person", "speak to someone", "human agent", "customer service", "open a ticket", "create a ticket", "support ticket", "contact support", "ሰው ማነጋገር", "ቲኬት መክፈት"];
const FOLLOW_UP = /^(and|also|what about|how about|then|so|and if|what if|but|or)\b|\b(it|that|this|they|them|those|there)\b|^(እና|ታዲያ|ስለ|እሱ|ያ)/;

export function tpl(cfg: FikirConfig, key: TemplateKey, lang: Lang, vars: Record<string, string> = {}): string {
  const t = cfg.templates[key];
  const text = (t && (t[lang] || t.en)) || DEFAULT_TEMPLATES[key][lang] || DEFAULT_TEMPLATES[key].en;
  return text.replace(/\{(\w+)\}/g, (m, k: string) => vars[k] ?? m);
}

export const articleTitle = (a: KbArticle, lang: Lang) => (lang === "am" && a.title_am) || a.title_en;
const ref = (a: KbArticle, lang: Lang): ArticleRef => ({ articleId: a.id, slug: a.slug, title: articleTitle(a, lang) });

/** Cut long text at a line or sentence end — the words themselves are never changed. */
export function excerpt(text: string, max = 900): { text: string; truncated: boolean } {
  if (text.length <= max) return { text, truncated: false };
  const cut = text.slice(0, max);
  const at = Math.max(cut.lastIndexOf("\n"), cut.lastIndexOf(". "), cut.lastIndexOf("። "));
  return { text: `${(at > max * 0.5 ? cut.slice(0, at + 1) : cut.replace(/\s+\S*$/, "")).trim()} …`, truncated: true };
}

/** The section to show, in the user's language when the article has it. */
export function sectionFor(index: KbIndex, doc: SectionDoc, lang: Lang): SectionDoc {
  if (doc.lang === lang) return doc;
  const docs = index.docsByArticle.get(doc.articleId) ?? [];
  const own = docs.filter((d) => d.lang === lang);
  const other = docs.filter((d) => d.lang === doc.lang);
  // Same position in the other language when both have the same sections.
  return own.length && own.length === other.length ? own[doc.idx] ?? doc : doc;
}

function bestSection(index: KbIndex, articleId: string, slots: Slot[], lang: Lang): SectionDoc | undefined {
  const sub: KbIndex = { ...index, docsByArticle: new Map([[articleId, index.docsByArticle.get(articleId) ?? []]]) };
  return slots.length ? lexicalRetriever.search(sub, slots, lang)[0]?.doc : (index.docsByArticle.get(articleId) ?? []).find((d) => d.lang === lang) ?? index.docsByArticle.get(articleId)?.[0];
}

function answerFrom(index: KbIndex, cfg: FikirConfig, articleId: string, doc: SectionDoc | undefined, lang: Lang, ph: Placeholders, outcome: Outcome, confidence: number, related: ArticleRef[]): FikirReply {
  const a = index.articles.get(articleId)!;
  const d = sectionFor(index, doc ?? index.docsByArticle.get(articleId)![0], lang);
  const ex = excerpt(fillPlaceholders(d.text, ph));
  const title = articleTitle(a, lang);
  return {
    outcome, confidence, text: tpl(cfg, "answer", lang, { title }),
    answer: { ...ref(a, lang), heading: d.heading ? fillPlaceholders(d.heading, ph) : null, excerpt: ex.text, truncated: ex.truncated },
    related, offerTicket: false, articleIds: [articleId, ...related.map((r) => r.articleId)],
  };
}

function intentScore(query: string, phrase: string): number {
  const nq = ` ${normalize(query)} `;
  const np = normalize(phrase);
  if (!np) return 0;
  if (nq.includes(` ${np} `)) return 1;
  const pt = terms(phrase);
  const qt = terms(query);
  if (!pt.length || !qt.length) return 0;
  const covered = pt.filter((p) => qt.some((q) => wordMatch(q, p) >= 0.85)).length / pt.length;
  const precise = qt.filter((q) => pt.some((p) => wordMatch(q, p) >= 0.85)).length / qt.length;
  return covered * (0.5 + 0.5 * precise);
}

export function respond(input: RespondInput, index: KbIndex, cfg: FikirConfig, synonyms: FikirSynonym[], intents: FikirIntent[], ph: Placeholders = {}): FikirReply {
  const { lang } = input;
  const none = (outcome: Outcome, text: string, offerTicket = false): FikirReply => ({ outcome, confidence: 0, text, offerTicket, articleIds: [] });

  // 1. The user picked one of the suggested topics.
  if (input.choose && index.articles.has(input.choose)) {
    const slots = parseQuery(input.context?.prevQuery ?? "", synonyms);
    return answerFrom(index, cfg, input.choose, bestSection(index, input.choose, slots, lang), lang, ph, "answer", 1, []);
  }

  const all = words(input.query);
  if (!all.length) return none("greeting", tpl(cfg, "greeting", lang));
  // 2. Small talk and "I want a person".
  if (all.every((w) => GREETINGS.has(w))) return none("greeting", tpl(cfg, "greeting", lang));
  if (all.every((w) => THANKS.has(w)) && all.some((w) => /^(thank|thanks|thx|ty|አመሰግናለሁ|እናመሰግናለን|አመሰግናለው)$/.test(w) || all.length === 1)) return none("thanks", tpl(cfg, "thanks", lang));
  const nq = ` ${normalize(input.query)} `;
  if (HUMAN.some((h) => nq.includes(` ${h} `))) return { ...none("intent", tpl(cfg, "ticket_offer", lang), true), confidence: 1 };

  // 3. Intents (phrases set in the admin) → their article or fixed reply.
  let bestIntent: { intent: FikirIntent; score: number } | null = null;
  for (const it of intents) {
    if (!it.is_active) continue;
    for (const p of it.phrases) {
      const s = intentScore(input.query, p);
      if (s > (bestIntent?.score ?? 0)) bestIntent = { intent: it, score: s };
    }
  }
  const slots = parseQuery(input.query, synonyms);
  if (bestIntent && bestIntent.score >= 0.85) {
    const it = bestIntent.intent;
    if (it.article_id && index.articles.has(it.article_id)) {
      return answerFrom(index, cfg, it.article_id, bestSection(index, it.article_id, slots, lang), lang, ph, "intent", bestIntent.score, []);
    }
    const reply = (lang === "am" && it.reply_am) || it.reply_en;
    if (reply) return { ...none("intent", fillPlaceholders(reply, ph)), confidence: bestIntent.score };
  }

  // 4. Search. A short or "it / that / what about…" question continues the previous one.
  //    Used when it starts like a follow-up, or when a very short question alone finds nothing reliable.
  const ctx = input.context;
  let hits = lexicalRetriever.search(index, slots, lang);
  const weak = (hits[0]?.confidence ?? 0) < cfg.min_score;
  if (ctx?.prevQuery && (FOLLOW_UP.test(normalize(input.query)) || (weak && terms(input.query).length <= 2))) {
    const allSlots = [...slots, ...parseQuery(ctx.prevQuery, synonyms, 0.5).filter((s) => !slots.some((x) => x.candidates[0].term === s.candidates[0].term))];
    const withCtx = lexicalRetriever.search(index, allSlots, lang)
      .map((h) => (ctx.prevArticleIds?.includes(h.articleId) ? { ...h, confidence: Math.min(1, h.confidence + 0.05) } : h))
      .sort((a, b) => b.confidence - a.confidence);
    if ((withCtx[0]?.confidence ?? 0) >= (hits[0]?.confidence ?? 0)) hits = withCtx;
  }
  const top = hits[0];
  const relatedOf = (list: ArticleHit[]) => list.filter((h) => h.confidence >= cfg.related_score).slice(0, 3).map((h) => ref(index.articles.get(h.articleId)!, lang));

  if (!top || top.confidence < cfg.min_score) {
    const related = relatedOf(hits);
    return {
      outcome: "no_answer", confidence: top?.confidence ?? 0,
      text: `${tpl(cfg, "no_answer", lang)}${related.length ? `\n${tpl(cfg, "related", lang)}` : ""}\n${tpl(cfg, "ticket_offer", lang)}`,
      related, offerTicket: true, articleIds: related.map((r) => r.articleId),
    };
  }
  const close = hits.filter((h) => h.confidence >= cfg.min_score && top.confidence - h.confidence < cfg.clarify_gap).slice(0, 3);
  if (close.length >= 2) {
    const options = close.map((h) => ref(index.articles.get(h.articleId)!, lang));
    return { outcome: "clarify", confidence: top.confidence, text: tpl(cfg, "clarify", lang), options, offerTicket: false, articleIds: options.map((o) => o.articleId) };
  }
  return answerFrom(index, cfg, top.articleId, top.doc, lang, ph, "answer", top.confidence, relatedOf(hits.slice(1)));
}

/** Search for the knowledge base pages: articles above the "related" level, best first. */
export function searchArticles(query: string, index: KbIndex, synonyms: FikirSynonym[], cfg: Pick<FikirConfig, "related_score">, lang: Lang, limit = 20): ArticleHit[] {
  return lexicalRetriever.search(index, parseQuery(query, synonyms), lang).filter((h) => h.confidence >= cfg.related_score).slice(0, limit);
}

