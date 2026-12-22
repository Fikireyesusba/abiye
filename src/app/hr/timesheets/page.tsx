import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader, Table, Td } from "@/components/admin/ui";
import { WeekNav } from "@/components/timesheet/timesheet-view";
import { Badge } from "@/components/ui/badge";
import { requirePermission } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/datetime";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { TS_STATUS_LABEL, TS_STATUS_TONE, fmtMin, weekParam, type TsStatus } from "@/lib/timesheets/timesheet";

export const metadata: Metadata = { title: "Timesheets" };

/** HR: every employee's week — status (not submitted / waiting / approved / sent back), hours and corrections. */
export default async function HrTimesheetsPage({ searchParams }: PageProps<"/hr/timesheets">) {
  await requirePermission("hr.manage");
  const week = weekParam((await searchParams).week);
  const { data } = await (await createSupabaseServerClient()).rpc("timesheet_list", { p_week: week, p_scope: "all" });
  const rows = data ?? [];
  const count = (s: string) => rows.filter((r) => r.status === s).length;
  return (
    <>
      <PageHeader title="Timesheets" />
      <WeekNav week={week} href={(w) => `/hr/timesheets?week=${w}`} />
      <div className="mb-4 flex flex-wrap gap-2 text-sm" data-testid="hr-ts-counts">
        {(["approved", "submitted", "returned", "draft"] as TsStatus[]).map((s) => <Badge key={s} variant={TS_STATUS_TONE[s]}>{TS_STATUS_LABEL[s]}: {count(s)}</Badge>)}
      </div>
      <Table scroll dates={false} head={["Employee", "Department", "Manager", "Status", "Worked", "Corrections", "Total", "Break + lunch", "Approved"]} empty="No staff.">
        {rows.map((r) => (
          <tr key={r.profile_id} className="border-t" data-testid="hr-ts-row">
            <Td><Link href={`/hr/timesheets/${r.profile_id}?week=${week}`} className="font-medium text-primary hover:underline">{r.full_name}</Link></Td>
            <Td>{r.team ?? "—"}</Td>
            <Td>{r.manager_name ?? "—"}</Td>
            <Td><Badge variant={TS_STATUS_TONE[r.status as TsStatus]}>{TS_STATUS_LABEL[r.status as TsStatus]}</Badge></Td>
            <Td className="tabular-nums">{fmtMin(r.worked)}</Td>
            <Td className="tabular-nums">{r.adjust ? fmtMin(r.adjust) : "—"}</Td>
            <Td className="font-semibold tabular-nums">{fmtMin((r.worked ?? 0) + (r.adjust ?? 0))}</Td>
            <Td className="tabular-nums">{fmtMin(r.on_break)}</Td>
            <Td>{r.decided_at && r.status === "approved" ? formatDateTime(r.decided_at) : "—"}</Td>
          </tr>
        ))}
      </Table>
    </>
  );
}
