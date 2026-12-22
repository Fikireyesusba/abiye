import Image from "next/image";
import Link from "next/link";
import { Pin, PlayCircle } from "lucide-react";
import { formatDate } from "@/lib/datetime";
import { pickLang, type NewsCard } from "@/lib/news/news";
import { publicImageUrl } from "@/lib/storage";

/** News cards (home page strip and the News page): cover, date, title and summary; the whole card opens the post. */
export function NewsCards({ posts, locale, labels, size = "grid" }: { posts: NewsCard[]; locale: "en" | "am"; labels: { video: string; pinned: string; readMore: string }; size?: "grid" | "strip" }) {
  return (
    <ul className={size === "strip" ? "-mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 lg:grid-cols-3" : "grid gap-5 sm:grid-cols-2 lg:grid-cols-3"} data-testid="news-cards">
      {posts.map((p) => {
        const cover = publicImageUrl("site-news", p.cover_path);
        return (
          <li key={p.id} className={size === "strip" ? "w-[80vw] max-w-sm shrink-0 snap-start sm:w-auto sm:max-w-none" : ""}>
            <Link href={`/news/${p.slug}`} className="group flex h-full flex-col overflow-hidden rounded-2xl border bg-card shadow-sm transition hover:-translate-y-0.5 hover:shadow-md" data-testid="news-card">
              <div className="relative aspect-[16/9] overflow-hidden bg-muted">
                {cover && <Image src={cover} alt="" fill sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 80vw" className="object-cover transition duration-500 group-hover:scale-105" />}
                {(p.video_path || p.video_url) && (
                  <span className="absolute right-3 bottom-3 inline-flex items-center gap-1 rounded-full bg-black/65 px-2.5 py-1 text-xs font-medium text-white backdrop-blur-sm"><PlayCircle className="size-3.5" aria-hidden /> {labels.video}</span>
                )}
                {p.is_pinned && <span className="absolute top-3 left-3 inline-flex items-center gap-1 rounded-full bg-accent px-2.5 py-1 text-xs font-medium text-accent-foreground"><Pin className="size-3" aria-hidden /> {labels.pinned}</span>}
              </div>
              <div className="flex flex-1 flex-col gap-2 p-4">
                <time dateTime={p.published_at} className="text-xs text-muted-foreground">{formatDate(p.published_at, locale)}</time>
                <h3 className="line-clamp-2 font-semibold leading-snug group-hover:text-primary">{pickLang(p, "title", locale)}</h3>
                <p className="line-clamp-3 text-sm text-muted-foreground">{pickLang(p, "summary", locale)}</p>
                <span className="mt-auto pt-1 text-sm font-medium text-primary">{labels.readMore} →</span>
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
