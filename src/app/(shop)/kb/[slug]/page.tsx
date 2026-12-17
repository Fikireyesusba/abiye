import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getLocale } from "next-intl/server";
import { KbArticleView } from "@/components/kb/kb-views";
import { getCustomerUser } from "@/lib/account/session";
import { getKbArticle } from "@/lib/fikir/kb-pages";
import { kbPlaceholders } from "@/lib/fikir/load";
import { customerKbLabels } from "../labels";
import { VisitorFiki } from "@/components/fikir/visitor-fiki";

export async function generateMetadata({ params }: PageProps<"/kb/[slug]">): Promise<Metadata> {
  const [{ slug }, locale] = await Promise.all([params, getLocale()]);
  const found = await getKbArticle("customer", slug);
  if (!found) return {};
  const a = found.article;
  return { title: (locale === "am" && a.title_am) || a.title_en, description: (locale === "am" && a.summary_am) || a.summary_en || undefined };
}

export default async function KnowledgeBaseArticlePage({ params }: PageProps<"/kb/[slug]">) {
  const { slug } = await params;
  const [found, locale, viewer] = await Promise.all([getKbArticle("customer", slug), getLocale(), getCustomerUser()]);
  if (!found) notFound();
  const lang = locale === "am" ? "am" : "en";
  const [ph, labels] = await Promise.all([kbPlaceholders(lang), customerKbLabels(!!viewer)]);
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:py-12">
      <KbArticleView app="customer" lang={lang} article={found.article} related={found.related} placeholders={ph} labels={labels} />
      <VisitorFiki next="/support" className="mt-8" />
    </div>
  );
}
