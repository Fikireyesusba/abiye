import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/admin/action-form";
import { PageHeader, SubTabs, Table, Td, fieldClass, pickTab } from "@/components/admin/ui";
import { WeekNav } from "@/components/timesheet/timesheet-view";
import { Badge } from "@/components/ui/badge";
import { DateInput } from "@/components/ui/date-input";
import { Button } from "@/components/ui/button";
import { requireSupervisor } from "@/lib/auth/guards";
import { first } from "@/lib/catalog/search";
import { formatDateTime, formatTime, zoneToday } from "@/lib/datetime";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { setAgentStatus } from "@/lib/timesheets/actions";
import { AGENT_STATUS_LABEL, AGENT_STATUS_TONE, TS_STATUS_LABEL, TS_STATUS_TONE, addDays, fmtMin, weekParam, type TsStatus } from "@/lib/timesheets/timesheet";

export const metadata: Metadata = { title: "My team" };

const day = (v: string | undefined, d: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : d);

/** Managers: their agents live (status, tickets, today's hours), their timesheets to approve, and their performance. */
export default async function TeamPage({ searchParams }: PageProps<"/admin/team">) {
  const ctx = await requireSupervisor();
  const sp = await searchParams;
  const supabase = await createSupabaseServerClient();
  const { data: board } = await supabase.rpc("team_board");
  const agents = board ?? [];
  const waiting = agents.reduce((a, r) => a + Number(r.waiting_timesheets ?? 0), 0);
  const TABS = [
    { key: "board", label: "Team board", count: agents.filter((a) => a.on_duty).length },
    { key: "timesheets", label: "Timesheets", count: waiting, alert: waiting > 0 },
    { key: "performance", label: "Performance" },
  ];
  const tab = pickTab(TABS, sp.tab);
  const header = <><PageHeader title="My team" description={ctx.role === "super_admin" ? "Every employee (Super Admin)." : `The ${agents.length} people you manage.`} /><SubTabs base="/admin/team" tabs={TABS} active={tab} /></>;

  if (tab === "timesheets") {
    const week = weekParam(sp.week);
    const { data } = await supabase.rpc("timesheet_list", { p_week: week, p_scope: "team" });
    return (
      <>
        {header}
        <WeekNav week={week} href={(w) => `/admin/team?tab=timesheets&week=${w}`} />
        <Table scroll dates={false} head={["Employee", "Status", "Worked", "Corrections", "Total", "Break + lunch", "Submitted", ""]} empty="Nobody in your team.">
          {(data ?? []).map((r) => (
            <tr key={r.profile_id} className="border-t" data-testid="team-ts-row">
              <Td className="font-medium">{r.full_name}</Td>
              <Td><Badge variant={TS_STATUS_TONE[r.status as TsStatus]}>{TS_STATUS_LABEL[r.status as TsStatus]}</Badge></Td>
              <Td className="tabular-nums">{fmtMin(r.worked)}</Td>
              <Td className="tabular-nums">{r.adjust ? fmtMin(r.adjust) : "—"}</Td>
              <Td className="font-semibold tabular-nums">{fmtMin((r.worked ?? 0) + (r.adjust ?? 0))}</Td>
              <Td className="tabular-nums">{fmtMin(r.on_break)}</Td>
              <Td>{r.submitted_at ? formatDateTime(r.submitted_at) : "—"}</Td>
              <Td><Button asChild size="sm" variant={r.status === "submitted" ? "default" : "outline"}><Link href={`/admin/team/timesheet/${r.profile_id}?week=${week}`} data-testid="team-ts-open">{r.status === "submitted" ? "Review" : "Open"}</Link></Button></Td>
            </tr>
          ))}
        </Table>
      </>
    );
  }

  if (tab === "performance") {
    const to = day(first(sp.to), zoneToday());
    const from = day(first(sp.from), addDays(to, -6));
    const { data, error } = await supabase.rpc("team_performance", { p_from: from, p_to: to });
    return (
      <>
        {header}
        <form method="get" className="mb-4 flex flex-wrap items-end gap-3" data-testid="perf-filter">
          <input type="hidden" name="tab" value="performance" />
          <label className="text-sm">From<DateInput name="from" defaultValue={from} className={`${fieldClass} mt-1 block`} /></label>
          <label className="text-sm">To<DateInput name="to" defaultValue={to} className={`${fieldClass} mt-1 block`} /></label>
          <Button type="submit" variant="outline">Show</Button>
        </form>
        {error ? <p className="text-sm text-destructive">Choose at most 3 months.</p> : (
          <Table scroll dates={false} head={["Employee", "Worked", "Break", "Lunch", "Meetings", "Tickets solved", "Replies", "Rating", "Orders completed", "Payments checked"]} empty="Nobody in your team.">
            {(data ?? []).map((r) => (
              <tr key={r.profile_id} className="border-t" data-testid="perf-row">
                <Td className="font-medium">{r.full_name}</Td>
                <Td className="font-semibold tabular-nums">{fmtMin(r.worked)}</Td>
                <Td className="tabular-nums">{fmtMin(r.on_break)}</Td>
                <Td className="tabular-nums">{fmtMin(r.lunch)}</Td>
                <Td className="tabular-nums">{fmtMin(r.meeting)}</Td>
                <Td className="tabular-nums">{r.tickets_resolved}</Td>
                <Td className="tabular-nums">{r.replies}</Td>
                <Td className="tabular-nums">{r.rating ?? "—"}</Td>
                <Td className="tabular-nums">{r.orders_completed}</Td>
                <Td className="tabular-nums">{r.payments_reviewed}</Td>
              </tr>
            ))}
          </Table>
        )}
      </>
    );
  }

  return (
    <>
      {header}
      <Table scroll dates={false} head={["Employee", "Now", "Since", "Today", "Open tickets", "Last active", "Change status"]} empty="Nobody in your team yet. Managers are set on the Staff page or in HR.">
        {agents.map((a) => (
          <tr key={a.profile_id} className="border-t" data-testid="team-row">
            <Td><span className="font-medium">{a.full_name}</span><span className="block text-xs text-muted-foreground">{[a.role_name, a.team].filter(Boolean).join(" · ")}{!a.is_active ? " · account off" : ""}</span></Td>
            <Td><Badge variant={AGENT_STATUS_TONE[a.work_status] ?? "secondary"} data-testid="team-status">{AGENT_STATUS_LABEL[a.work_status] ?? a.work_status}</Badge></Td>
            <Td>{a.status_since ? formatTime(a.status_since) : "—"}</Td>
            <Td className="tabular-nums">{fmtMin(a.today_minutes)}</Td>
            <Td className="tabular-nums">{a.open_tickets}</Td>
            <Td>{a.last_active_at ? formatDateTime(a.last_active_at) : "—"}</Td>
            <Td>
              {a.is_active && (
                <ActionForm action={setAgentStatus} hidden={{ agent: a.profile_id }} submitLabel="Set" size="sm" variant="outline" className="flex items-center gap-2">
                  <select name="status" defaultValue={a.work_status} aria-label={`Status of ${a.full_name}`} className={`${fieldClass} h-8 w-auto`} data-testid="team-status-select">
                    {Object.entries(AGENT_STATUS_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                  </select>
                </ActionForm>
              )}
            </Td>
          </tr>
        ))}
      </Table>
    </>
  );
}
