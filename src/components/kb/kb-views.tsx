import Link from "next/link";
import { ArrowLeft, BookOpen, ChevronRight, CreditCard, LifeBuoy, Search, ShoppingBag, Sparkles, Tag, Truck, UserRound, Wallet, type LucideIcon } from "lucide-react";
import { InfoHero } from "@/components/shop/info-hero";
import { fillPlaceholders, parseKbBody } from "@/lib/fikir/body";
import type { FikirApp, Lang } from "@/lib/fikir/engine";
import type { KbSearchHit } from "@/lib/fikir/kb-search";
import { KB_BASE, kbHref } from "@/lib/fikir/links";

export interface KbLabels {
  title: string; intro: string; search: string; searchButton: string; results: string; noResults: string;
  limited: string; back: string; all: string; askFikir: string; related: string; empty: string;
}
export interface KbListItem {
  id: string; slug: string; category: string; title_en: string; title_am: string; summary_en: string; summary_am: string; sort_order: number;
  /** From the category list: Amharic name ("" = use English) and the category's place. */
  category_am?: string; category_order?: number;
}
export interface KbFullArticle extends KbListItem { body_en: string; body_am: string; updated_at: string }

/** Category name in the visitor's language (Amharic from the category list; English when it has none). */
export const kbCategory = (c: string, lang: Lang, am?: string) => (lang === "am" && am?.trim()) || c;
const pick = (en: string, am: string, lang: Lang) => (lang === "am" && am.trim()) || en;

/** A picture for each topic (by its English name), so the topics are easy to tell apart. */
const TOPIC_LOOK: [RegExp, LucideIcon, string][] = [
  [/start|welcome|basic/i, Sparkles, "bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"],
  [/shop|product|cart|browse/i, ShoppingBag, "bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300"],
  [/pay|order|checkout|money/i, CreditCard, "bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300"],
  [/deliver|pick|courier|ship/i, Truck, "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"],
  [/offer|promo|discount|code/i, Tag, "bg-fuchsia-100 text-fuchsia-700 dark:bg-fuchsia-500/15 dark:text-fuchsia-300"],
  [/wallet|balance|credit|earn/i, Wallet, "bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300"],
  [/support|help|ticket|contact|return/i, LifeBuoy, "bg-orange-100 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300"],
  [/account|profile|sign|login|security/i, UserRound, "bg-teal-100 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300"],
];
const topicLook = (category: string) => TOPIC_LOOK.find(([re]) => re.test(category)) ?? [null, BookOpen, "bg-primary/10 text-primary"] as const;

/**
 * Knowledge base home: a green banner with the search box, then the articles by topic (a card per topic with its picture
 * and the number of articles). `children` is shown under the topics (install the app, contact us).
 */
export function KbHome({ app, lang, items, q, hits, labels, children, placeholders = {} }: {
  app: FikirApp; lang: Lang; items: KbListItem[]; q: string; hits: KbSearchHit[] | null | undefined; labels: KbLabels & { eyebrow?: string; browse?: string };
  children?: React.ReactNode;
  /** {name} and the like in titles and summaries (as on the article pages). */ placeholders?: Record<string, string>;
}) {
  const fill = (text: string) => fillPlaceholders(text, placeholders);
  const groups = new Map<string, KbListItem[]>();
  const am = new Map(items.map((a) => [a.category, a.category_am ?? ""]));
  const byCategory = (x: KbListItem, y: KbListItem) => (x.category_order ?? 10000) - (y.category_order ?? 10000) || x.category.localeCompare(y.category) || x.sort_order - y.sort_order;
  for (const a of [...items].sort(byCategory)) groups.set(a.category, [...(groups.get(a.category) ?? []), a]);
  return (
    <div className="flex flex-1 flex-col" data-testid="kb-home">
      <InfoHero eyebrow={labels.eyebrow} title={labels.title} intro={labels.intro} icon={<BookOpen />}>
        <form role="search" action={KB_BASE[app]} className="mt-6 flex max-w-2xl gap-2 rounded-2xl bg-white/10 p-1.5 ring-1 ring-white/15 backdrop-blur-md">
          <label className="relative flex-1">
            <span className="sr-only">{labels.search}</span>
            <Search className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <input type="search" name="q" defaultValue={q} maxLength={200} placeholder={labels.search} data-testid="kb-search"
              className="h-12 w-full rounded-xl border-0 bg-white pr-3 pl-11 text-base text-foreground shadow-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-[#d4a23c]" />
          </label>
          <button type="submit" className="h-12 rounded-xl bg-[#d4a23c] px-5 text-sm font-semibold text-[#1d1405] transition hover:bg-[#e2b24d]">{labels.searchButton}</button>
        </form>
      </InfoHero>

      <div className="app-surface flex-1">
        <div className="relative mx-auto w-full max-w-5xl space-y-10 px-4 pt-8 pb-14 sm:px-6 sm:pt-10 lg:px-8">
          {q && (
            <section aria-labelledby="kb-results" className="space-y-3 rounded-2xl border bg-card p-5 shadow-sm sm:p-6" data-testid="kb-results">
              <h2 id="kb-results" className="text-lg font-semibold">{labels.results}</h2>
              {hits === null ? <p className="text-sm text-destructive">{labels.limited}</p>
                : !hits?.length ? <p className="text-sm text-muted-foreground" data-testid="kb-no-results">{labels.noResults}</p>
                : (
                  <ul className="divide-y">
                    {hits.map((h) => (
                      <li key={h.articleId} className="py-3 first:pt-0">
                        <Link href={kbHref(app, h.slug)} className="group inline-flex items-center gap-1 font-medium text-primary" data-testid="kb-hit">
                          <span className="group-hover:underline">{fill(h.title)}</span><ChevronRight className="size-4 transition group-hover:translate-x-0.5" aria-hidden />
                        </Link>
                        {h.heading && <p className="text-sm font-medium">{h.heading}</p>}
                        <p className="mt-1 line-clamp-3 text-sm whitespace-pre-line text-muted-foreground">{fill(h.snippet)}</p>
                      </li>
                    ))}
                  </ul>
                )}
              <Link href={KB_BASE[app]} className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"><ArrowLeft className="size-4" aria-hidden />{labels.all}</Link>
            </section>
          )}

          {!q && (items.length === 0 ? <p className="rounded-2xl border bg-card p-6 text-muted-foreground shadow-sm">{labels.empty}</p> : (
            <div className="space-y-4">
              {labels.browse && <p className="sr-only">{labels.browse}</p>}
              <div className="grid gap-4 sm:grid-cols-2">
                {[...groups].map(([cat, list]) => {
                  const [, Icon, tone] = topicLook(cat);
                  const name = kbCategory(cat, lang, am.get(cat));
                  return (
                    <section key={cat} className="flex flex-col rounded-2xl border bg-card p-5 shadow-sm transition hover:shadow-md" aria-label={name}>
                      <div className="mb-3 flex items-center gap-3">
                        <span className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${tone}`}><Icon className="size-5" aria-hidden /></span>
                        <h2 className="flex-1 font-semibold">{name}</h2>
                        <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground tabular-nums">{list.length}</span>
                      </div>
                      <ul className="-mx-2 space-y-0.5">
                        {list.map((a) => (
                          <li key={a.id}>
                            <Link href={kbHref(app, a.slug)} className="group flex items-start gap-2 rounded-xl px-2 py-2 transition hover:bg-muted" data-testid="kb-article-link">
                              <span className="min-w-0 flex-1">
                                <span className="block font-medium group-hover:text-primary">{fill(pick(a.title_en, a.title_am, lang))}</span>
                                {pick(a.summary_en, a.summary_am, lang) && <span className="mt-0.5 line-clamp-2 block text-sm text-muted-foreground">{fill(pick(a.summary_en, a.summary_am, lang))}</span>}
                              </span>
                              <ChevronRight className="mt-0.5 size-4 shrink-0 text-muted-foreground transition group-hover:translate-x-0.5 group-hover:text-primary" aria-hidden />
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </section>
                  );
                })}
              </div>
            </div>
          ))}
          {children}
        </div>
      </div>
    </div>
  );
}

/** One article: the green banner (topic, title, summary) and the body's "## headings", "- bullets" and "1. steps" as plain text (never HTML). */
export function KbArticleView({ app, lang, article, related, placeholders, labels }: {
  app: FikirApp; lang: Lang; article: KbFullArticle; related: KbListItem[]; placeholders: Record<string, string>; labels: KbLabels;
}) {
  const fill = (text: string) => fillPlaceholders(text, placeholders);
  const body = fill(pick(article.body_en, article.body_am, lang));
  const sections = parseKbBody(body);
  const [, Icon] = topicLook(article.category);
  return (
    <article className="flex flex-1 flex-col" data-testid="kb-article">
      <InfoHero eyebrow={kbCategory(article.category, lang, article.category_am)} title={fill(pick(article.title_en, article.title_am, lang))}
        intro={pick(article.summary_en, article.summary_am, lang) ? fill(pick(article.summary_en, article.summary_am, lang)) : null} icon={<Icon />} inner="max-w-4xl">
        <Link href={KB_BASE[app]} className="mt-5 inline-flex items-center gap-1 rounded-full bg-white/10 px-3 py-1.5 text-sm text-white/90 ring-1 ring-white/15 transition hover:bg-white/20">
          <ArrowLeft className="size-4" aria-hidden />{labels.back}
        </Link>
      </InfoHero>
      <div className="app-surface flex-1">
        <div className="relative mx-auto w-full max-w-4xl space-y-6 px-4 pt-8 pb-14 sm:px-6 sm:pt-10 lg:px-8">
          <div className="space-y-7 rounded-2xl border bg-card p-6 text-[17px] shadow-sm sm:p-10">
            {sections.map((s, i) => (
              <section key={i} className="space-y-3">
                {s.heading && <h2 className="flex items-center gap-2 text-xl font-semibold"><span className="h-5 w-1 rounded-full bg-[#d4a23c]" aria-hidden />{s.heading}</h2>}
                {s.blocks.map((b, j) => b.kind === "p" ? <p key={j} className="leading-relaxed whitespace-pre-line">{b.text}</p>
                  : b.kind === "ul" ? <ul key={j} className="list-disc space-y-1.5 pl-5 leading-relaxed marker:text-primary">{b.items.map((x, k) => <li key={k}>{x}</li>)}</ul>
                  : (
                    <ol key={j} className="space-y-2.5">
                      {b.items.map((x, k) => (
                        <li key={k} className="flex gap-3 leading-relaxed">
                          <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground tabular-nums">{k + 1}</span>
                          <span className="pt-0.5">{x}</span>
                        </li>
                      ))}
                    </ol>
                  ))}
              </section>
            ))}
          </div>
          {related.length > 0 && (
            <aside className="space-y-3">
              <h2 className="text-lg font-semibold">{labels.related}</h2>
              <ul className="grid gap-3 sm:grid-cols-2">
                {related.map((r) => (
                  <li key={r.id}>
                    <Link href={kbHref(app, r.slug)} className="group flex h-full items-center gap-3 rounded-2xl border bg-card p-4 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
                      <span className="min-w-0 flex-1 font-medium group-hover:text-primary">{fill(pick(r.title_en, r.title_am, lang))}</span>
                      <ChevronRight className="size-4 shrink-0 text-muted-foreground transition group-hover:translate-x-0.5 group-hover:text-primary" aria-hidden />
                    </Link>
                  </li>
                ))}
              </ul>
            </aside>
          )}
          {labels.askFikir && <p className="flex items-center gap-2 rounded-2xl border border-primary/20 bg-primary/5 p-4 text-sm text-muted-foreground"><LifeBuoy className="size-5 shrink-0 text-primary" aria-hidden />{labels.askFikir}</p>}
        </div>
      </div>
    </article>
  );
}
