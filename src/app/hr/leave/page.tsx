import type { Metadata } from "next";
import { ActionForm } from "@/components/admin/action-form";
import { PageHeader, SubTabs, Table, Td, fieldClass, pickTab } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { requirePermission } from "@/lib/auth/guards";
import { formatDate, formatDateTime } from "@/lib/datetime";
import { LEAVE_KINDS, LEAVE_STATUS, type LeaveKind } from "@/lib/hr/self";
import { hrDecideLeave, setLeaveAllowance } from "@/lib/hr/self-actions";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Leave requests" };
const fmtDays = (d: number) => `${Number(d)} ${Number(d) === 1 ? "day" : "days"}`;

/** HR (0178): requests the manager approved (or with no manager) wait here for the final answer; allowances per employee. */
export default async function HrLeave({ searchParams }: PageProps<"/hr/leave">) {
  const ctx = await requirePermission("hr.manage");
  const supabase = await createSupabaseServerClient();
  const year = new Date().getUTCFullYear();
  const [{ data: rows }, { data: people }] = await Promise.all([
    supabase.from("hr_leave_requests").select("*").order("created_at", { ascending: false }).limit(1000),
    supabase.from("employees").select("id, full_name, profile_id, job_title, annual_leave_days, status").neq("status", "terminated").order("full_name"),
  ]);
  const all = rows ?? [];
  const TABS = [
    { key: "hr", label: "Waiting for HR", count: all.filter((r) => r.status === "pending_hr").length, alert: true },
    { key: "manager", label: "Waiting for manager", count: all.filter((r) => r.status === "pending_manager").length },
    { key: "all", label: "All requests" },
    { key: "allowance", label: "Allowances" },
  ];
  const tab = pickTab(TABS, (await searchParams).tab);
  const used = new Map<string, number>();
  for (const r of all) if (r.status === "approved" && ["holiday", "day_off"].includes(r.kind) && r.start_date.startsWith(String(year))) used.set(r.profile_id, (used.get(r.profile_id) ?? 0) + Number(r.days));
  const list = tab === "hr" ? all.filter((r) => r.status === "pending_hr") : tab === "manager" ? all.filter((r) => r.status === "pending_manager") : all;
  return (
    <>
      <PageHeader title="Leave requests" description="Employee → manager → HR. You give the final answer; a request still waiting for a manager can be decided here too." />
      <SubTabs base="/hr/leave" tabs={TABS} active={tab} />
      {tab === "allowance" ? (
        <Table dates={false} head={["Employee", "Job title", `Used ${year}`, "Holiday days a year"]} empty="No employees.">
          {(people ?? []).map((p) => (
            <tr key={p.id} data-row>
              <Td className="font-medium">{p.full_name}</Td>
              <Td>{p.job_title ?? "—"}</Td>
              <Td>{fmtDays(p.profile_id ? used.get(p.profile_id) ?? 0 : 0)}</Td>
              <Td>
                <ActionForm action={setLeaveAllowance} hidden={{ id: p.id }} submitLabel="Save" size="sm" locked={false} className="flex items-center gap-2 space-y-0">
                  <input name="days" type="number" min={0} max={365} step={0.5} defaultValue={Number(p.annual_leave_days)} className={`${fieldClass} w-24`} aria-label="Days" />
                </ActionForm>
              </Td>
            </tr>
          ))}
        </Table>
      ) : (
        <Table dates={false} head={["Employee", "Type", "Dates", "Days", "Reason", "Status", "Manager", ""]} empty="Nothing here.">
          {list.map((r) => (
            <tr key={r.id} data-row data-testid="hr-leave-row">
              <Td className="font-medium">{r.full_name}</Td>
              <Td>{LEAVE_KINDS[r.kind as LeaveKind] ?? r.kind}</Td>
              <Td className="whitespace-nowrap">{formatDate(r.start_date)}{r.end_date !== r.start_date ? ` – ${formatDate(r.end_date)}` : ""}</Td>
              <Td>{fmtDays(r.days)}</Td>
              <Td className="max-w-56">{r.reason ?? "—"}</Td>
              <Td><Badge variant={LEAVE_STATUS[r.status]?.variant ?? "secondary"}>{LEAVE_STATUS[r.status]?.label ?? r.status}</Badge></Td>
              <Td className="text-xs">{r.manager_at ? `Approved ${formatDateTime(r.manager_at)}${r.manager_note ? ` · “${r.manager_note}”` : ""}` : r.manager_id ? "—" : "No manager"}</Td>
              <Td>{["pending_hr", "pending_manager"].includes(r.status) && r.profile_id !== ctx.userId && (
                <div className="flex min-w-72 flex-col gap-2">
                  <ActionForm action={hrDecideLeave} hidden={{ id: r.id, decision: "approve" }} submitLabel="Approve" size="sm" />
                  <ActionForm action={hrDecideLeave} hidden={{ id: r.id, decision: "reject" }} submitLabel="Not approve" variant="destructive" size="sm" className="flex gap-2">
                    <input name="note" required minLength={3} maxLength={1000} placeholder="Why (required)" className={fieldClass} />
                  </ActionForm>
                </div>
              )}</Td>
            </tr>
          ))}
        </Table>
      )}
    </>
  );
}
