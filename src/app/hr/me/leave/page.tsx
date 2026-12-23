import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/admin/action-form";
import { Field, PageHeader, Panel, StatCard, SubTabs, Table, Td, fieldClass, pickTab } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { DateInput } from "@/components/ui/date-input";
import { requireAdmin } from "@/lib/auth/guards";
import { formatDate, formatDateTime, zoneToday } from "@/lib/datetime";
import { LEAVE_KINDS, LEAVE_STATUS, myEmployee, type LeaveKind } from "@/lib/hr/self";
import { cancelLeave, managerDecideLeave, requestLeave } from "@/lib/hr/self-actions";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Leave" };
const fmtDays = (d: number) => `${Number(d)} ${Number(d) === 1 ? "day" : "days"}`;

/** Leave / holiday (0178): ask (→ my manager → HR), my requests, and — for managers — my team's requests. */
export default async function MyLeave({ searchParams }: PageProps<"/hr/me/leave">) {
  const ctx = await requireAdmin();
  if (!(await myEmployee())) notFound();
  const supabase = await createSupabaseServerClient();
  const [{ data: summary }, { data: mine }, { data: team }] = await Promise.all([
    supabase.rpc("my_leave_summary"),
    supabase.from("hr_leave_requests").select("*").eq("profile_id", ctx.userId).order("start_date", { ascending: false }).limit(200),
    supabase.from("hr_leave_requests").select("*").eq("manager_id", ctx.userId).order("created_at", { ascending: false }).limit(300),
  ]);
  const s = summary as { year: number; allowance: number; used: number; waiting: number; manager: string | null } | null;
  const teamRows = team ?? [];
  const TABS = [{ key: "mine", label: "My leave" }, ...(teamRows.length ? [{ key: "team", label: "My team", count: teamRows.filter((r) => r.status === "pending_manager").length, alert: true }] : [])];
  const tab = pickTab(TABS, (await searchParams).tab);
  const today = zoneToday();
  return (
    <>
      <PageHeader title="Leave" description={s?.manager ? `Requests go to ${s.manager} (your manager), then to HR.` : "Requests go to HR."} />
      <SubTabs base="/hr/me/leave" tabs={TABS} active={tab} />
      {tab === "team" ? (
        <Table dates={false} head={["Employee", "Type", "Dates", "Days", "Reason", "Status", ""]} empty="No requests from your team.">
          {teamRows.map((r) => (
            <tr key={r.id} data-row data-testid="team-leave-row">
              <Td className="font-medium">{r.full_name}</Td>
              <Td>{LEAVE_KINDS[r.kind as LeaveKind] ?? r.kind}</Td>
              <Td className="whitespace-nowrap">{formatDate(r.start_date)}{r.end_date !== r.start_date ? ` – ${formatDate(r.end_date)}` : ""}</Td>
              <Td>{fmtDays(r.days)}</Td>
              <Td className="max-w-64">{r.reason ?? "—"}</Td>
              <Td><Badge variant={LEAVE_STATUS[r.status]?.variant ?? "secondary"}>{LEAVE_STATUS[r.status]?.label ?? r.status}</Badge></Td>
              <Td>{r.status === "pending_manager" && (
                <div className="flex min-w-72 flex-col gap-2">
                  <ActionForm action={managerDecideLeave} hidden={{ id: r.id, decision: "approve" }} submitLabel="Approve" size="sm" />
                  <ActionForm action={managerDecideLeave} hidden={{ id: r.id, decision: "reject" }} submitLabel="Not approve" variant="destructive" size="sm" className="flex gap-2">
                    <input name="note" required minLength={3} maxLength={1000} placeholder="Why (required)" className={fieldClass} data-testid="team-reject-note" />
                  </ActionForm>
                </div>
              )}</Td>
            </tr>
          ))}
        </Table>
      ) : (
        <>
          <div className="mb-4 grid gap-3 sm:grid-cols-3" data-testid="leave-summary">
            <StatCard label={`Holiday ${s?.year ?? ""}`} value={fmtDays(s?.allowance ?? 0)} hint="your yearly allowance" />
            <StatCard label="Used" value={fmtDays(s?.used ?? 0)} hint={s?.waiting ? `${fmtDays(s.waiting)} waiting for approval` : undefined} />
            <StatCard label="Left" value={fmtDays(Math.max(0, (s?.allowance ?? 0) - (s?.used ?? 0)))} strong />
          </div>
          <div className="grid gap-4 lg:grid-cols-[1fr_2fr]">
            <Panel title="Ask for leave">
              <ActionForm action={requestLeave} submitLabel="Send request" resetOnSuccess className="space-y-3">
                <Field label="Type" htmlFor="kind">
                  <select id="kind" name="kind" required defaultValue="holiday" className={fieldClass} data-testid="leave-kind">
                    {Object.entries(LEAVE_KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                  </select>
                </Field>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="First day" htmlFor="start_date"><DateInput id="start_date" name="start_date" required min={today} className="w-full" data-testid="leave-start" /></Field>
                  <Field label="Last day" htmlFor="end_date"><DateInput id="end_date" name="end_date" min={today} className="w-full" data-testid="leave-end" /></Field>
                </div>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="half_day" /> Half a day (one day only)</label>
                <Field label="Reason (optional, required for Other)" htmlFor="reason">
                  <textarea id="reason" name="reason" maxLength={1000} rows={2} className={`${fieldClass} h-auto py-2`} data-testid="leave-reason" />
                </Field>
                <p className="text-xs text-muted-foreground">Only working days (Monday–Friday) are counted.</p>
              </ActionForm>
            </Panel>
            <Panel title="My requests">
              <Table dates={false} search={false} head={["Type", "Dates", "Days", "Status", "Answer", ""]} empty="No requests yet.">
                {(mine ?? []).map((r) => (
                  <tr key={r.id} data-row data-testid="my-leave-row">
                    <Td>{LEAVE_KINDS[r.kind as LeaveKind] ?? r.kind}</Td>
                    <Td className="whitespace-nowrap">{formatDate(r.start_date)}{r.end_date !== r.start_date ? ` – ${formatDate(r.end_date)}` : ""}</Td>
                    <Td>{fmtDays(r.days)}</Td>
                    <Td><Badge variant={LEAVE_STATUS[r.status]?.variant ?? "secondary"} data-testid="my-leave-status">{LEAVE_STATUS[r.status]?.label ?? r.status}</Badge></Td>
                    <Td className="max-w-64 text-xs">{[r.manager_note && `Manager: ${r.manager_note}`, r.hr_note && `HR: ${r.hr_note}`].filter(Boolean).join(" · ") || (r.hr_at ? formatDateTime(r.hr_at) : "—")}</Td>
                    <Td>{(["pending_manager", "pending_hr"].includes(r.status) || (r.status === "approved" && r.start_date > today)) && (
                      <ActionForm action={cancelLeave} hidden={{ id: r.id }} submitLabel="Cancel" variant="outline" size="sm" confirm="Cancel this request?" />
                    )}</Td>
                  </tr>
                ))}
              </Table>
            </Panel>
          </div>
        </>
      )}
    </>
  );
}
