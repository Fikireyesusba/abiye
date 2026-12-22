import type { Metadata } from "next";
import { Searchable } from "@/components/admin/searchable";
import Image from "next/image";
import Link from "next/link";
import { ExternalLink, Pin, PlayCircle } from "lucide-react";
import { ActionForm } from "@/components/admin/action-form";
import { NewsForm } from "@/components/admin/news-form";
import { PageHeader, Panel, SubTabs, pickTab } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { deleteNews, setNewsFlag } from "@/lib/admin/news-actions";
import { requirePermission } from "@/lib/auth/guards";
import { formatDateTime, toZoneInput } from "@/lib/datetime";
import { publicImageUrl } from "@/lib/storage";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "News" };

/** Admin → News: news posts for website visitors (text, cover, photos, video or YouTube link) (news.manage). */
export default async function NewsAdminPage({ searchParams }: PageProps<"/admin/news">) {
  await requirePermission("news.manage");
  const supabase = await createSupabaseServerClient();
  const { data: posts } = await supabase.from("news_posts").select("*")
    .order("is_pinned", { ascending: false }).order("published_at", { ascending: false }).limit(300);
  const now = new Date().getTime();
  const TABS = [
    { key: "list", label: "News posts", count: (posts ?? []).length },
    { key: "new", label: "Write news" },
  ] as const;
  const tab = pickTab(TABS, (await searchParams).tab);
  const status = (p: { is_published: boolean; published_at: string }) =>
    !p.is_published ? <Badge variant="secondary">Draft / hidden</Badge>
      : Date.parse(p.published_at) > now ? <Badge variant="warning">Scheduled {formatDateTime(p.published_at, "en")}</Badge>
      : <Badge variant="success">Published</Badge>;

  return (
    <>
      <PageHeader title="News" />
      <SubTabs base="/admin/news" tabs={TABS} active={tab} />

      {tab === "new" && <Panel title="Write news"><NewsForm /></Panel>}
      {tab === "list" && (
        <section className="space-y-4" data-testid="news-list">
          {(posts ?? []).length === 0 && <p className="text-sm text-muted-foreground">No news yet. Use “Write news”.</p>}
          <Searchable>
          <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {(posts ?? []).map((p) => {
              const cover = publicImageUrl("site-news", p.cover_path);
              const live = p.is_published && Date.parse(p.published_at) <= now;
              return (
                <li key={p.id} className="overflow-hidden rounded-lg border bg-card" data-row data-testid="news-row" data-status={live ? "live" : p.is_published ? "scheduled" : "draft"}>
                  <div className="relative aspect-[16/9] bg-muted">
                    {cover && <Image src={cover} alt="" fill sizes="(min-width: 1280px) 30vw, (min-width: 768px) 45vw, 90vw" className="object-cover" />}
                    {(p.video_path || p.video_url) && <span className="absolute right-2 bottom-2 inline-flex items-center gap-1 rounded-full bg-black/70 px-2 py-0.5 text-xs text-white"><PlayCircle className="size-3.5" /> Video</span>}
                  </div>
                  <div className="space-y-2 p-4">
                    <p className="flex flex-wrap items-center gap-2">
                      {p.is_pinned && <Pin className="size-4 text-primary" aria-label="Pinned" />}
                      <span className="font-medium" data-testid="news-row-title">{p.title_en}</span>
                      {status(p)}
                    </p>
                    <p className="line-clamp-2 text-sm text-muted-foreground">{p.summary_en}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatDateTime(p.published_at, "en")} · {p.gallery.length} photo{p.gallery.length === 1 ? "" : "s"}{p.title_am ? " · Amharic ✓" : ""}
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <ActionForm action={setNewsFlag} hidden={{ id: p.id, field: "is_published", on: p.is_published ? "0" : "1" }} submitLabel={p.is_published ? "Hide" : "Publish"} variant="outline" size="sm" />
                      <ActionForm action={setNewsFlag} hidden={{ id: p.id, field: "is_pinned", on: p.is_pinned ? "0" : "1" }} submitLabel={p.is_pinned ? "Unpin" : "Pin to top"} variant="outline" size="sm" />
                      <ActionForm action={deleteNews} hidden={{ id: p.id }} submitLabel="Delete" variant="outline" size="sm" confirm={`Delete “${p.title_en}”? Its pictures and video are removed too.`} />
                      {live && <Link href={`/news/${p.slug}`} target="_blank" className="inline-flex items-center gap-1 text-sm text-primary hover:underline">View <ExternalLink className="size-3.5" /></Link>}
                    </div>
                    <details>
                      <summary className="cursor-pointer text-sm text-primary">Edit</summary>
                      <div className="mt-3">
                        <NewsForm n={{ ...p, has_video: !!p.video_path, published: toZoneInput(p.published_at),
                          gallery: p.gallery.map((g) => ({ path: g, url: publicImageUrl("site-news", g) ?? "" })) }} />
                      </div>
                    </details>
                  </div>
                </li>
              );
            })}
          </ul>
          </Searchable>
        </section>
      )}
    </>
  );
}
