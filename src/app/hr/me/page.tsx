import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ExternalLink, Pin } from "lucide-react";
import { ActionForm } from "@/components/admin/action-form";
import { PageHeader, Panel, StatCard } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { requireAdmin } from "@/lib/auth/guards";
import { formatDate, formatDateTime } from "@/lib/datetime";
import { myEmployee } from "@/lib/hr/self";
import { ackNews } from "@/lib/hr/self-actions";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Home" };

/** Employee home (0178): company news, what is waiting for me (courses, leave, my team's requests). */
export default async function MyHome() {
  const ctx = await requireAdmin();
  const me = await myEmployee();
  if (!me) notFound();
  const supabase = await createSupabaseServerClient();
  const [{ data: news }, { data: reads }, { data: courses }, leave, team] = await Promise.all([
    supabase.from("hr_news").select("id, title, body, link_url, pinned, needs_ack, published_at").order("pinned", { ascending: false }).order("published_at", { ascending: false }).limit(30),
    supabase.from("hr_news_reads").select("news_id").eq("profile_id", ctx.userId),
    supabase.from("hr_course_assignments").select("id, status, due_on, course:hr_courses(title)").eq("profile_id", ctx.userId).neq("status", "completed").order("due_on", { nullsFirst: false }),
    supabase.from("hr_leave_requests").select("id", { count: "exact", head: true }).eq("profile_id", ctx.userId).in("status", ["pending_manager", "pending_hr"]),
    supabase.from("hr_leave_requests").select("id", { count: "exact", head: true }).eq("manager_id", ctx.userId).eq("status", "pending_manager"),
  ]);
  const read = new Set((reads ?? []).map((r) => r.news_id));
  const today = new Date().toISOString().slice(0, 10);
  return (
    <>
      <PageHeader title={`Hello ${me.full_name.split(" ")[0]}`} description={[me.job_title, me.team].filter(Boolean).join(" · ") || undefined} />
      <div className="mb-6 grid gap-3 sm:grid-cols-3" data-testid="me-stats">
        <StatCard label="Courses to do" value={(courses ?? []).length} href="/hr/me/learning" tone={(courses ?? []).some((c) => c.due_on && c.due_on < today) ? "danger" : (courses ?? []).length ? "warning" : undefined} />
        <StatCard label="My leave requests waiting" value={leave.count ?? 0} href="/hr/me/leave" />
        {(team.count ?? 0) > 0 && <StatCard label="My team: leave to approve" value={team.count ?? 0} href="/hr/me/leave?tab=team" tone="warning" strong />}
      </div>
      <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <Panel title="Company news">
          <ul className="space-y-4" data-testid="news-feed">
            {(news ?? []).length === 0 && <li className="text-sm text-muted-foreground">No news yet.</li>}
            {(news ?? []).map((n) => (
              <li key={n.id} className="rounded-xl border bg-card p-4" data-testid="news-item">
                <div className="mb-1 flex items-start gap-2">
                  {n.pinned && <Pin className="mt-1 size-4 text-primary" aria-label="Pinned" />}
                  <h2 className="flex-1 font-semibold">{n.title}</h2>
                  <span className="text-xs whitespace-nowrap text-muted-foreground">{formatDateTime(n.published_at)}</span>
                </div>
                <p className="text-sm whitespace-pre-wrap">{n.body}</p>
                {n.link_url && <a href={n.link_url} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex items-center gap-1 text-sm text-primary underline">Open link <ExternalLink className="size-3" /></a>}
                {n.needs_ack && (read.has(n.id)
                  ? <p className="mt-2 text-xs text-muted-foreground" data-testid="news-read">✓ You confirmed you read this.</p>
                  : <ActionForm action={ackNews} hidden={{ id: n.id }} submitLabel="I have read this" size="sm" className="mt-3" />)}
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title="My courses">
          <ul className="space-y-2 text-sm">
            {(courses ?? []).length === 0 && <li className="text-muted-foreground">Nothing to do.</li>}
            {(courses ?? []).map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-2">
                <Link href={`/hr/me/learning/${c.id}`} className="text-primary hover:underline">{(c.course as { title: string } | null)?.title}</Link>
                {c.due_on && <Badge variant={c.due_on < today ? "destructive" : "secondary"}>due {formatDate(c.due_on)}</Badge>}
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </>
  );
}
