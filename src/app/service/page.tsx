import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader, Panel, StatCard } from "@/components/admin/ui";
import { RecordList } from "@/components/service/record-list";
import { buttonVariants } from "@/components/ui/button";
import { redirect } from "next/navigation";
import { requireAdmin, requirePermission } from "@/lib/auth/guards";
import { SERVICE_ANY_OF } from "@/lib/auth/permissions";
import type { ServiceRow } from "@/lib/service/service";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Dashboard" };

/** Service portal home (0177): my work, the team's open work, overdue records and changes waiting for approval. */
export default async function ServiceDashboard() {
  // Staff without ticket permissions use the portal for Team chat only (0186).
  const who = await requireAdmin();
  if (!SERVICE_ANY_OF.some((p) => who.permissions.has(p))) redirect("/service/chat");
  const ctx = await requirePermission(...SERVICE_ANY_OF);
  const supabase = await createSupabaseServerClient();
  const [open, mine] = await Promise.all([
    supabase.rpc("service_list", { p_state: "active", p_scope: "all", p_limit: 1000 }),
    supabase.rpc("service_list", { p_state: "active", p_scope: "opened_by_me", p_limit: 50 }),
  ]);
  const rows = (open.data ?? []) as ServiceRow[];
  const assigned = rows.filter((r) => r.assignee_id === ctx.userId);
  const count = (f: (r: ServiceRow) => boolean) => rows.filter(f).length;
  const approvals = rows.filter((r) => r.record_type === "change" && r.phase === "authorize");
  return (
    <>
      <PageHeader title="Service desk" description={`Hello ${ctx.fullName.split(" ")[0] ?? ""}. Incidents (INC), requests (REQ) and changes (CHG) in one place.`}
        actions={ctx.permissions.has("internal_tickets.create") ? <Link href="/service/new" className={buttonVariants({ size: "sm" })} data-testid="service-create">Create new</Link> : undefined} />
      <div className="mb-6 grid gap-3 sm:grid-cols-3 lg:grid-cols-6" data-testid="service-stats">
        <StatCard label="Assigned to me" value={assigned.length} href="/service/requests?scope=mine" strong />
        <StatCard label="Open incidents" value={count((r) => r.record_type === "incident")} href="/service/incidents" tone={count((r) => r.record_type === "incident" && r.priority === 1) ? "danger" : undefined} />
        <StatCard label="Open requests" value={count((r) => r.record_type === "request")} href="/service/requests" />
        <StatCard label="Open changes" value={count((r) => r.record_type === "change")} href="/service/changes" />
        <StatCard label="Unassigned" value={count((r) => !r.assignee_id)} href="/service/requests?scope=unassigned" tone={count((r) => !r.assignee_id) ? "warning" : undefined} />
        <StatCard label="Overdue" value={count((r) => r.breached)} hint="Past the resolution target" tone={count((r) => r.breached) ? "danger" : undefined} />
      </div>
      <div className="space-y-6">
        <Panel title={`My work (${assigned.length})`}>
          <RecordList rows={assigned} showType empty="Nothing assigned to you." height="40vh" />
        </Panel>
        {ctx.permissions.has("changes.approve") && approvals.length > 0 && (
          <Panel title={`Changes waiting for my approval (${approvals.length})`}>
            <RecordList rows={approvals} showType empty="" height="30vh" />
          </Panel>
        )}
        <Panel title={`Opened by me (${(mine.data ?? []).length})`}>
          <RecordList rows={(mine.data ?? []) as ServiceRow[]} showType empty="You have no open tickets." height="30vh" />
        </Panel>
      </div>
    </>
  );
}
