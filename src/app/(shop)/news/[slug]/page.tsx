import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { ArrowLeft } from "lucide-react";
import { NewsCards } from "@/components/shop/news-cards";
import { formatDate } from "@/lib/datetime";
import { getNewsList, getNewsPost, pickLang, youTubeId } from "@/lib/news/news";
import { publicImageUrl } from "@/lib/storage";

export const revalidate = 60;

export async function generateMetadata({ params }: PageProps<"/news/[slug]">): Promise<Metadata> {
  const [post, locale] = await Promise.all([getNewsPost((await params).slug), getLocale()]);
  if (!post) return { title: "News" };
  const cover = publicImageUrl("site-news", post.cover_path);
  const title = pickLang(post, "title", locale);
  const description = pickLang(post, "summary", locale);
  return { title, description, openGraph: { title, description, type: "article", publishedTime: post.published_at, images: cover ? [cover] : [] } };
}

/** One news post, full page: cover, title, date, video (uploaded or YouTube), the full text and the photos. */
export default async function NewsPostPage({ params }: PageProps<"/news/[slug]">) {
  const [post, t, locale] = await Promise.all([getNewsPost((await params).slug), getTranslations("news"), getLocale()]);
  if (!post) notFound();
  const lang = locale === "am" ? "am" : "en";
  const cover = publicImageUrl("site-news", post.cover_path);
  const video = publicImageUrl("site-news", post.video_path);
  const yt = youTubeId(post.video_url);
  const title = pickLang(post, "title", lang);
  // Plain text only (no HTML): an empty line starts a new paragraph, single line breaks are kept.
  const paragraphs = pickLang(post, "body", lang).split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const more = (await getNewsList(4)).filter((p) => p.id !== post.id).slice(0, 3);
  return (
    <article className="app-surface flex flex-1 flex-col" data-testid="news-post">
      <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6 sm:py-10">
        <Link href="/news" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> {t("back")}</Link>
        <header className="mt-4 space-y-3">
          <time dateTime={post.published_at} className="text-sm text-muted-foreground">{formatDate(post.published_at, lang)}</time>
          <h1 className="text-2xl leading-tight font-semibold tracking-tight text-balance sm:text-4xl" data-testid="news-post-title">{title}</h1>
          <p className="text-lg text-muted-foreground">{pickLang(post, "summary", lang)}</p>
        </header>
        {cover && (
          <div className="relative mt-6 aspect-[16/9] overflow-hidden rounded-2xl border bg-muted">
            <Image src={cover} alt="" fill priority sizes="(min-width: 768px) 768px, 100vw" className="object-cover" />
          </div>
        )}
        <div className="mt-8 space-y-5 text-base leading-relaxed whitespace-pre-line sm:text-lg" data-testid="news-post-body">
          {paragraphs.map((p, i) => <p key={i}>{p}</p>)}
        </div>
        {(video || yt) && (
          <section className="mt-8 space-y-4" aria-label={t("video")}>
            {video && <video src={video} controls playsInline preload="metadata" poster={cover ?? undefined} className="w-full rounded-2xl border bg-black" data-testid="news-post-video" />}
            {yt && (
              <div className="relative aspect-video overflow-hidden rounded-2xl border bg-black">
                <iframe src={`https://www.youtube-nocookie.com/embed/${yt}`} title={title} loading="lazy" allowFullScreen
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  referrerPolicy="strict-origin-when-cross-origin" className="absolute inset-0 size-full" data-testid="news-post-youtube" />
              </div>
            )}
          </section>
        )}
        {post.gallery.length > 0 && (
          <section className="mt-8" aria-label={t("photos")}>
            <h2 className="mb-3 text-lg font-semibold">{t("photos")}</h2>
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3" data-testid="news-post-photos">
              {post.gallery.map((g) => {
                const src = publicImageUrl("site-news", g);
                return src && (
                  <li key={g}>
                    <a href={src} target="_blank" rel="noopener" className="relative block aspect-square overflow-hidden rounded-xl border bg-muted">
                      <Image src={src} alt="" fill sizes="(min-width: 640px) 250px, 50vw" className="object-cover transition hover:scale-105" />
                    </a>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </div>
      {more.length > 0 && (
        <section className="mx-auto w-full max-w-6xl px-4 pb-12 sm:px-6 lg:px-8">
          <div className="mb-4 flex items-end justify-between">
            <h2 className="text-xl font-semibold">{t("latest")}</h2>
            <Link href="/news" className="text-sm font-medium text-primary hover:underline">{t("allNews")} →</Link>
          </div>
          <NewsCards posts={more} locale={lang} labels={{ video: t("video"), pinned: t("pinned"), readMore: t("readMore") }} />
        </section>
      )}
    </article>
  );
}
