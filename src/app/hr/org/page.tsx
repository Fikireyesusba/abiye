import type { Metadata } from "next";
import Link from "next/link";
import { Avatar } from "@/components/hr/avatar";
import { PageHeader } from "@/components/admin/ui";
import { requirePermission } from "@/lib/auth/guards";
import { photoUrls } from "@/lib/hr/photos";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Org chart" };

type Node = { id: string; full_name: string; job_title: string; manager_id: string | null; photo_path: string | null; status: string; team: string | null };

function Branch({ n, depth, kids, photos }: { n: Node; depth: number; kids: Map<string, Node[]>; photos: Map<string, string> }) {
  const under = kids.get(n.id) ?? [];
  return (
    <li className="relative">
      <Link href={`/hr/employees/${n.id}`} className="inline-flex items-center gap-3 rounded-xl border bg-card px-3 py-2 shadow-sm transition hover:border-primary/40" data-testid="org-node">
        <Avatar name={n.full_name} src={n.photo_path ? photos.get(n.photo_path) : null} size="sm" />
        <span className="leading-tight">
          <span className="block text-sm font-medium">{n.full_name}{n.status === "on_leave" && <span className="ml-1 text-xs text-muted-foreground">(on leave)</span>}</span>
          <span className="block text-xs text-muted-foreground">{n.job_title}{n.team ? ` · ${n.team}` : ""}{under.length ? ` · ${under.length} report${under.length > 1 ? "s" : ""}` : ""}</span>
        </span>
      </Link>
      {under.length > 0 && depth < 12 && (
        <ul className="mt-2 ml-5 space-y-2 border-l-2 border-primary/20 pl-5">
          {under.map((c) => <Branch key={c.id} n={c} depth={depth + 1} kids={kids} photos={photos} />)}
        </ul>
      )}
    </li>
  );
}

/** Who reports to whom (everyone who has not left), from the top down. */
export default async function OrgPage() {
  await requirePermission("hr.manage");
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.from("employees").select("id, full_name, job_title, manager_id, photo_path, status, team:staff_teams(name)").neq("status", "terminated").order("full_name");
  const rows: Node[] = (data ?? []).map((e) => ({ ...e, team: (e.team as { name?: string } | null)?.name ?? null }));
  const photos = await photoUrls(rows.map((r) => r.photo_path));
  const ids = new Set(rows.map((r) => r.id));
  const kids = new Map<string, Node[]>();
  for (const r of rows) if (r.manager_id && ids.has(r.manager_id)) kids.set(r.manager_id, [...(kids.get(r.manager_id) ?? []), r]);
  const roots = rows.filter((r) => !r.manager_id || !ids.has(r.manager_id)).sort((a, b) => (kids.get(b.id)?.length ?? 0) - (kids.get(a.id)?.length ?? 0));


  return (
    <>
      <PageHeader title="Org chart" />
      <div className="overflow-x-auto rounded-2xl border bg-muted/30 p-4">
        {roots.length === 0 ? <p className="text-sm text-muted-foreground">No employees yet.</p> : (
          <ul className="space-y-3" data-testid="org-chart">{roots.map((r) => <Branch key={r.id} n={r} depth={0} kids={kids} photos={photos} />)}</ul>
        )}
      </div>
    </>
  );
}
