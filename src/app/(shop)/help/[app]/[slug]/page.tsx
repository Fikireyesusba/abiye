import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getLocale } from "next-intl/server";
import { KbArticleView } from "@/components/kb/kb-views";
import { getKbArticle } from "@/lib/fikir/kb-pages";
import { kbPlaceholders } from "@/lib/fikir/load";
import { makeT } from "@/lib/i18n/app-text";
import { appKbLabels } from "@/lib/fikir/app-kb-labels";
import { helpApp } from "../help-app";

export async function generateMetadata({ params }: PageProps<"/help/[app]/[slug]">): Promise<Metadata> {
  const p = await params;
  const app = helpApp(p.app);
  const found = app ? await getKbArticle(app.key, p.slug) : null;
  if (!found) return {};
  const am = (await getLocale()) === "am";
  return { title: (am && found.article.title_am) || found.article.title_en };
}

export default async function HelpArticlePage({ params }: PageProps<"/help/[app]/[slug]">) {
  const p = await params;
  const app = helpApp(p.app);
  if (!app) notFound();
  const lang = (await getLocale()) === "am" ? "am" : "en";
  const found = await getKbArticle(app.key, p.slug);
  if (!found) notFound();
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:py-12">
      <KbArticleView app={app.key} lang={lang} article={found.article} related={found.related} placeholders={await kbPlaceholders(lang)} labels={appKbLabels(makeT(lang), "")} />
    </div>
  );
}
