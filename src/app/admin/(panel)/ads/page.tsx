import type { Metadata } from "next";
import Image from "next/image";
import { ActionForm } from "@/components/admin/action-form";
import { AdForm } from "@/components/admin/ad-form";
import { PageHeader, Panel, SubTabs, pickTab } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { deleteAd, toggleAd } from "@/lib/admin/ad-actions";
import { requirePermission } from "@/lib/auth/guards";
import { formatDateTime, toZoneInput } from "@/lib/datetime";
import { publicImageUrl } from "@/lib/storage";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Advertisements" };

const KIND_LABEL = { image: "Picture", gif: "GIF", video: "Video" } as const;

function timeWindow(start: string | null, end: string | null) {
  if (!start && !end) return "Always";
  return `${start ? formatDateTime(start, "en") : "now"} → ${end ? formatDateTime(end, "en") : "no end"}`;
}

/** Admin → Advertisements: pictures, GIFs and videos shown on the right of the home page's top banner (ads.manage). */
export default async function AdsPage({ searchParams }: PageProps<"/admin/ads">) {
  await requirePermission("ads.manage");
  const supabase = await createSupabaseServerClient();
  const { data: ads } = await supabase.from("site_ads").select("*").order("sort_order").order("created_at");
  const now = new Date().getTime();
  const live = (a: { is_active: boolean; starts_at: string | null; ends_at: string | null }) =>
    a.is_active && (!a.starts_at || Date.parse(a.starts_at) <= now) && (!a.ends_at || Date.parse(a.ends_at) > now);
  // Visitors see the live ad with the lowest priority number first; the others wait their turn.
  const liveAds = (ads ?? []).filter(live);
  const firstLive = liveAds[0]?.id;
  const nextPriority = Math.min(1000, Math.max(0, ...(ads ?? []).map((a) => a.sort_order)) + 1);
  const samePriority = (a: { id: string; sort_order: number }) => (ads ?? []).some((b) => b.id !== a.id && b.sort_order === a.sort_order);
  const ended = (a: { ends_at: string | null }) => Boolean(a.ends_at && Date.parse(a.ends_at) <= now);
  const status = (a: { id: string; is_active: boolean; starts_at: string | null; ends_at: string | null }) =>
    a.id === firstLive ? <Badge variant="success">Showing first</Badge>
      : live(a) ? <Badge variant="info">Waiting — #{liveAds.findIndex((x) => x.id === a.id) + 1} in line</Badge>
      : !a.is_active ? <Badge variant="secondary">Hidden</Badge>
      : ended(a) ? <Badge variant="secondary">Ended</Badge>
      : <Badge variant="warning">Starts {a.starts_at ? formatDateTime(a.starts_at, "en") : ""}</Badge>;
  const TABS = [
    { key: "list", label: "Advertisements", count: (ads ?? []).length },
    { key: "new", label: "Add advertisement" },
  ] as const;
  const tab = pickTab(TABS, (await searchParams).tab);

  return (
    <>
      <PageHeader title="Advertisements"
        description="Pictures, GIFs and videos shown on the right side of the home page's top banner (visitors who are not signed in). One ad shows at a time, by priority: priority 1 first. When it ends, priority 2 takes over, and so on. A visitor can close the ad; two minutes later the next one by priority appears. Videos play muted until the visitor taps the sound button. Times are Warsaw time." />
      <SubTabs base="/admin/ads" tabs={TABS} active={tab} />

      {tab === "new" && <Panel title="Add advertisement"><AdForm nextPriority={nextPriority} /></Panel>}
      {tab === "list" && (
        <section className="space-y-4" data-testid="ads-list">
          {(ads ?? []).length === 0 && <p className="text-sm text-muted-foreground">No advertisements yet. Use “Add advertisement”.</p>}
          <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {(ads ?? []).map((a) => {
              const src = publicImageUrl("site-ads", a.media_path);
              return (
                <li key={a.id} className="overflow-hidden rounded-lg border bg-card" data-testid="ad-row" data-status={a.id === firstLive ? "first" : live(a) ? "waiting" : "off"}>
                  <div className="relative aspect-[4/5] bg-muted">
                    {src && (a.kind === "video"
                      ? <video src={src} controls playsInline preload="metadata" className="absolute inset-0 size-full object-cover" />
                      : <Image src={src} alt={a.title} fill unoptimized={a.kind === "gif"} sizes="(min-width: 1280px) 30vw, (min-width: 768px) 45vw, 90vw" className="object-cover" />)}
                  </div>
                  <div className="space-y-2 p-4">
                    <p className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground" title="Priority" data-testid="ad-row-priority">P{a.sort_order}</span>
                      <span className="font-medium" data-testid="ad-row-title">{a.title}</span>
                      <Badge variant="outline">{KIND_LABEL[a.kind as keyof typeof KIND_LABEL] ?? a.kind}</Badge>
                      {status(a)}
                    </p>
                    <p className="text-xs break-all text-muted-foreground">{timeWindow(a.starts_at, a.ends_at)}{a.link_href ? ` · links to ${a.link_href}` : ""}</p>
                    {samePriority(a) && <p className="rounded bg-warning/20 px-2 py-1 text-xs" data-testid="ad-same-priority">Another ad has the same priority — the older one shows first. Give each ad its own number.</p>}
                    <div className="flex flex-wrap gap-2">
                      <ActionForm action={toggleAd} hidden={{ id: a.id, show: a.is_active ? "0" : "1" }} submitLabel={a.is_active ? "Hide" : "Show"} variant="outline" size="sm" />
                      <ActionForm action={deleteAd} hidden={{ id: a.id }} submitLabel="Delete" variant="outline" size="sm" confirm={`Delete “${a.title}”? The file is removed too.`} />
                    </div>
                    <details>
                      <summary className="cursor-pointer text-sm text-primary">Edit</summary>
                      <div className="mt-3"><AdForm a={{ ...a, starts: toZoneInput(a.starts_at), ends: toZoneInput(a.ends_at) }} /></div>
                    </details>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </>
  );
}
