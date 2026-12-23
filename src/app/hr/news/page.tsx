import type { Metadata } from "next";
import { ActionForm } from "@/components/admin/action-form";
import { Field, PageHeader, Panel, fieldClass } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { requirePermission } from "@/lib/auth/guards";
import { formatDateTime, zoneStamp } from "@/lib/datetime";
import { deleteNews, saveNews } from "@/lib/hr/self-actions";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "News" };

type News = { id: string; title: string; body: string; link_url: string | null; pinned: boolean; needs_ack: boolean; published_at: string };

function NewsFields({ n }: { n?: News }) {
  return (
    <div className="space-y-3">
      <Field label="Title" htmlFor={`title-${n?.id ?? "new"}`}><input id={`title-${n?.id ?? "new"}`} name="title" required minLength={3} maxLength={160} defaultValue={n?.title} className={fieldClass} data-testid="news-title" /></Field>
      <Field label="Text" htmlFor={`body-${n?.id ?? "new"}`}><textarea id={`body-${n?.id ?? "new"}`} name="body" required maxLength={8000} rows={5} defaultValue={n?.body} className={`${fieldClass} h-auto py-2`} data-testid="news-body" /></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Link (optional)" htmlFor={`link-${n?.id ?? "new"}`}><input id={`link-${n?.id ?? "new"}`} name="link_url" type="url" placeholder="https://…" maxLength={500} defaultValue={n?.link_url ?? ""} className={fieldClass} /></Field>
        <Field label="Publish at (Warsaw time, empty = now)" htmlFor={`pub-${n?.id ?? "new"}`}><input id={`pub-${n?.id ?? "new"}`} name="publish_at" type="datetime-local" defaultValue={n ? zoneStamp(n.published_at).replace(" ", "T") : ""} className={fieldClass} /></Field>
      </div>
      <div className="flex flex-wrap gap-4 text-sm">
        <label className="flex items-center gap-2"><input type="checkbox" name="pinned" defaultChecked={n?.pinned} /> Pin to the top</label>
        <label className="flex items-center gap-2"><input type="checkbox" name="needs_ack" defaultChecked={n?.needs_ack} data-testid="news-ack" /> Employees must confirm they read it</label>
      </div>
    </div>
  );
}

/** Company news for employees (0178): shown on every employee's HR portal home. */
export default async function HrNews() {
  await requirePermission("hr.manage");
  const supabase = await createSupabaseServerClient();
  const [{ data: news }, { data: reads }, { count: staff }] = await Promise.all([
    supabase.from("hr_news").select("id, title, body, link_url, pinned, needs_ack, published_at").order("published_at", { ascending: false }).limit(200),
    supabase.from("hr_news_reads").select("news_id"),
    supabase.from("employees").select("id", { count: "exact", head: true }).not("profile_id", "is", null).neq("status", "terminated"),
  ]);
  const readCount = new Map<string, number>();
  for (const r of reads ?? []) readCount.set(r.news_id, (readCount.get(r.news_id) ?? 0) + 1);
  const now = new Date().toISOString();
  return (
    <>
      <PageHeader title="Company news" description="Everyone with an employee record sees it on their HR portal home." />
      <div className="grid gap-6 lg:grid-cols-[1fr_1fr]">
        <Panel title="New post">
          <ActionForm action={saveNews} hidden={{ id: "" }} submitLabel="Publish" resetOnSuccess><NewsFields /></ActionForm>
        </Panel>
        <div className="space-y-4" data-testid="hr-news-list">
          {(news ?? []).length === 0 && <p className="text-sm text-muted-foreground">No news yet.</p>}
          {((news ?? []) as News[]).map((n) => (
            <Panel key={n.id} title={n.title} actions={<div className="flex gap-1">
              {n.pinned && <Badge variant="info">Pinned</Badge>}
              {n.published_at > now ? <Badge variant="warning">Scheduled</Badge> : null}
              {n.needs_ack && <Badge variant="secondary" data-testid="news-read-count">Read by {readCount.get(n.id) ?? 0} of {staff ?? 0}</Badge>}
            </div>}>
              <p className="mb-3 text-xs text-muted-foreground">{formatDateTime(n.published_at)}</p>
              <details>
                <summary className="cursor-pointer text-sm text-primary">Edit</summary>
                <ActionForm action={saveNews} hidden={{ id: n.id }} submitLabel="Save" locked={false} className="mt-3"><NewsFields n={n} /></ActionForm>
                <ActionForm action={deleteNews} hidden={{ id: n.id }} submitLabel="Delete" variant="destructive" size="sm" confirm="Delete this news post?" className="mt-3" />
              </details>
            </Panel>
          ))}
        </div>
      </div>
    </>
  );
}
