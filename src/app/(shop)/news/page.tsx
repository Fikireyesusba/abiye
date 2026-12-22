import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { NewsCards } from "@/components/shop/news-cards";
import { getNewsList } from "@/lib/news/news";

export const revalidate = 60;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("news");
  return { title: t("title") };
}

/** News: every published post, pinned first, then the newest (Admin → News). */
export default async function NewsPage() {
  const [t, locale, posts] = await Promise.all([getTranslations("news"), getLocale(), getNewsList()]);
  const lang = locale === "am" ? "am" : "en";
  return (
    <div className="app-surface flex flex-1 flex-col">
      <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-12 lg:px-8">
        <h1 className="mb-6 text-2xl font-semibold tracking-tight sm:text-3xl">{t("title")}</h1>
        {posts.length === 0
          ? <p className="rounded-2xl border bg-card p-6 text-muted-foreground" data-testid="news-none">{t("none")}</p>
          : <NewsCards posts={posts} locale={lang} labels={{ video: t("video"), pinned: t("pinned"), readMore: t("readMore") }} />}
      </div>
    </div>
  );
}
