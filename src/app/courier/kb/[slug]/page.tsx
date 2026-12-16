import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { KbArticleView } from "@/components/kb/kb-views";
import { requirePermission } from "@/lib/auth/guards";
import { getKbArticle } from "@/lib/fikir/kb-pages";
import { kbPlaceholders } from "@/lib/fikir/load";
import { getAppLang } from "@/lib/i18n/app-lang";
import { makeT } from "@/lib/i18n/app-text";
import { appKbLabels } from "@/app/courier/kb/labels";

export const metadata: Metadata = { title: "Knowledge base" };

export default async function CourierKbArticlePage({ params }: PageProps<"/courier/kb/[slug]">) {
  await requirePermission("deliveries.own");
  const { slug } = await params;
  const [found, lang] = await Promise.all([getKbArticle("courier", slug), getAppLang()]);
  if (!found) notFound();
  const t = makeT(lang);
  return <KbArticleView app="courier" lang={lang} article={found.article} related={found.related} placeholders={await kbPlaceholders(lang)} labels={appKbLabels(t, "")} />;
}
