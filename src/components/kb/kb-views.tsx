import Link from "next/link";
import { ArrowLeft, BookOpen, Search } from "lucide-react";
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

/** Knowledge base home: search box + articles by category. */
export function KbHome({ app, lang, items, q, hits, labels, compact }: {
  app: FikirApp; lang: Lang; items: KbListItem[]; q: string; hits: KbSearchHit[] | null | undefined; labels: KbLabels; compact?: boolean;
}) {
  const groups = new Map<string, KbListItem[]>();
  const am = new Map(items.map((a) => [a.category, a.category_am ?? ""]));
  const byCategory = (x: KbListItem, y: KbListItem) => (x.category_order ?? 10000) - (y.category_order ?? 10000) || x.category.localeCompare(y.category) || x.sort_order - y.sort_order;
  for (const a of [...items].sort(byCategory)) groups.set(a.category, [...(groups.get(a.category) ?? []), a]);
  return (
    <div className="space-y-6" data-testid="kb-home">
      <header className="space-y-2">
        <h1 className={compact ? "flex items-center gap-2 text-xl font-semibold" : "flex items-center gap-3 text-2xl font-semibold tracking-tight sm:text-3xl"}>
          <BookOpen className="size-6 text-primary" aria-hidden />{labels.title}
        </h1>
        {labels.intro && <p className="text-muted-foreground">{labels.intro}</p>}
      </header>
      <form role="search" action={KB_BASE[app]} className="flex gap-2">
        <label className="relative flex-1">
          <span className="sr-only">{labels.search}</span>
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input type="search" name="q" defaultValue={q} maxLength={200} placeholder={labels.search} data-testid="kb-search"
            className="h-10 w-full rounded-lg border bg-background pr-3 pl-9 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" />
        </label>
        <button type="submit" className="h-10 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:opacity-90">{labels.searchButton}</button>
      </form>

      {q && (
        <section aria-labelledby="kb-results" className="space-y-3" data-testid="kb-results">
          <h2 id="kb-results" className="font-semibold">{labels.results}</h2>
          {hits === null ? <p className="text-sm text-destructive">{labels.limited}</p>
            : !hits?.length ? <p className="text-sm text-muted-foreground" data-testid="kb-no-results">{labels.noResults}</p>
            : (
              <ul className="space-y-2">
                {hits.map((h) => (
                  <li key={h.articleId} className="rounded-xl border bg-card p-4">
                    <Link href={kbHref(app, h.slug)} className="font-medium text-primary hover:underline" data-testid="kb-hit">{h.title}</Link>
                    {h.heading && <p className="text-sm font-medium">{h.heading}</p>}
                    <p className="mt-1 line-clamp-3 text-sm whitespace-pre-line text-muted-foreground">{h.snippet}</p>
                  </li>
                ))}
              </ul>
            )}
          <Link href={KB_BASE[app]} className="inline-block text-sm text-primary underline">{labels.all}</Link>
        </section>
      )}

      {!q && (items.length === 0 ? <p className="text-muted-foreground">{labels.empty}</p> : (
        <div className="grid gap-4 sm:grid-cols-2">
          {[...groups].map(([cat, list]) => (
            <section key={cat} className="rounded-xl border bg-card p-4" aria-label={kbCategory(cat, lang, am.get(cat))}>
              <h2 className="mb-2 text-sm font-semibold tracking-wide text-muted-foreground uppercase">{kbCategory(cat, lang, am.get(cat))}</h2>
              <ul className="space-y-2">
                {list.map((a) => (
                  <li key={a.id}>
                    <Link href={kbHref(app, a.slug)} className="font-medium text-primary hover:underline" data-testid="kb-article-link">{pick(a.title_en, a.title_am, lang)}</Link>
                    {pick(a.summary_en, a.summary_am, lang) && <p className="text-sm text-muted-foreground">{pick(a.summary_en, a.summary_am, lang)}</p>}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      ))}
    </div>
  );
}

/** One article: the body's "## headings", "- bullets" and "1. steps" as plain text (never HTML). */
export function KbArticleView({ app, lang, article, related, placeholders, labels }: {
  app: FikirApp; lang: Lang; article: KbFullArticle; related: KbListItem[]; placeholders: Record<string, string>; labels: KbLabels;
}) {
  const body = fillPlaceholders(pick(article.body_en, article.body_am, lang), placeholders);
  const sections = parseKbBody(body);
  return (
    <article className="space-y-6" data-testid="kb-article">
      <Link href={KB_BASE[app]} className="inline-flex items-center gap-1 text-sm text-primary hover:underline"><ArrowLeft className="size-4" aria-hidden />{labels.back}</Link>
      <header className="space-y-1">
        <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{kbCategory(article.category, lang, article.category_am)}</p>
        <h1 className="text-2xl font-semibold tracking-tight">{pick(article.title_en, article.title_am, lang)}</h1>
        {pick(article.summary_en, article.summary_am, lang) && <p className="text-muted-foreground">{fillPlaceholders(pick(article.summary_en, article.summary_am, lang), placeholders)}</p>}
      </header>
      <div className="space-y-6">
        {sections.map((s, i) => (
          <section key={i} className="space-y-3">
            {s.heading && <h2 className="text-lg font-semibold">{s.heading}</h2>}
            {s.blocks.map((b, j) => b.kind === "p" ? <p key={j} className="leading-relaxed whitespace-pre-line">{b.text}</p>
              : b.kind === "ul" ? <ul key={j} className="list-disc space-y-1.5 pl-5 leading-relaxed">{b.items.map((x, k) => <li key={k}>{x}</li>)}</ul>
              : <ol key={j} className="list-decimal space-y-1.5 pl-5 leading-relaxed">{b.items.map((x, k) => <li key={k}>{x}</li>)}</ol>)}
          </section>
        ))}
      </div>
      {related.length > 0 && (
        <aside className="rounded-xl border bg-card p-4">
          <h2 className="mb-2 text-sm font-semibold">{labels.related}</h2>
          <ul className="space-y-1.5">{related.map((r) => <li key={r.id}><Link href={kbHref(app, r.slug)} className="text-primary hover:underline">{pick(r.title_en, r.title_am, lang)}</Link></li>)}</ul>
        </aside>
      )}
      {labels.askFikir && <p className="text-sm text-muted-foreground">{labels.askFikir}</p>}
    </article>
  );
}
