import type { Metadata } from "next";
import { ActionForm } from "@/components/admin/action-form";
import { DatabaseUpdateNeeded, PageHeader, SubTabs, Table, Td, isMissingDbFunction, pickTab } from "@/components/admin/ui";
import { UserIdLink } from "@/components/admin/user-id";
import { Badge } from "@/components/ui/badge";
import { setPersonDuty } from "@/lib/admin/duty-actions";
import { requirePermission } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/datetime";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { WorkHoursView, hoursFilter } from "@/components/admin/work-hours-view";
import { STATUS_LABEL, type WorkStatus } from "@/lib/admin/work-hours";

export const metadata: Metadata = { title: "Duty board" };

/** Who is on duty right now (employees and couriers); people with this permission can switch them on / off. */
export default async function DutyBoardPage({ searchParams }: PageProps<"/admin/duty">) {
  const ctx = await requirePermission("staff.duty_manage");
  const sp = await searchParams;
  const supabase = await createSupabaseServerClient();
  await supabase.rpc("staff_heartbeat"); // also sets idle staff (3 hours without activity) off duty first
  const { data, error } = await supabase.rpc("admin_duty_board");
  if (isMissingDbFunction(error)) return <DatabaseUpdateNeeded title="Duty board" migration="20261209000094_duty_board_courier_push.sql" />;
  const rows = data ?? [];
  const staff = rows.filter((r) => !r.is_courier);
  const couriers = rows.filter((r) => r.is_courier);
  const tabs = [
    { key: "staff", label: "Employees", count: staff.filter((r) => r.on_duty).length },
    { key: "couriers", label: "Couriers", count: couriers.filter((r) => r.on_duty).length },
    { key: "hours", label: "Working hours" },
  ];
  const tab = pickTab(tabs, sp.tab);
  // Employees' status while on duty (Available / Break / Meeting / Lunch) and since when.
  const { data: st } = await supabase.from("profiles").select("id, work_status, work_status_since").in("id", staff.map((r) => r.id));
  const status = new Map((st ?? []).map((p) => [p.id, p]));
  if (tab === "hours") {
    return (
      <>
        <PageHeader title="Duty board" />
        <SubTabs base="/admin/duty" tabs={tabs} active={tab} />
        <WorkHoursView filter={hoursFilter(sp)} base="/admin/duty" excel={ctx.role === "super_admin"}
          people={staff.map((r) => ({ id: r.id, name: `${r.full_name} (${r.user_id})` })).sort((a, b) => a.name.localeCompare(b.name))} />
      </>
    );
  }
  const list = tab === "couriers" ? couriers : staff;
  return (
    <>
      <PageHeader title="Duty board" />
      <SubTabs base="/admin/duty" tabs={tabs} active={tab} />
      <Table scroll head={["Person", tab === "couriers" ? "Cities" : "Team", "Status", "Open work", ""]} empty="Nobody here.">
        {list.map((r) => (
          <tr key={r.id} data-row data-testid={`duty-${r.user_id}`}>
            <Td><span className="font-medium">{r.full_name}</span> <UserIdLink id={r.user_id} /><span className="block text-xs text-muted-foreground">{r.role_name}</span></Td>
            <Td className="text-xs">{(r.is_courier ? r.cities : r.team) || "—"}</Td>
            <Td>
              {(() => {
                const ws = (status.get(r.id)?.work_status ?? "available") as WorkStatus;
                if (!r.on_duty) return <Badge variant="secondary">Off duty</Badge>;
                if (r.is_courier || ws === "available") return <Badge variant="success">● On duty</Badge>;
                return <Badge variant="warning" data-testid="duty-paused">{STATUS_LABEL[ws]}</Badge>;
              })()}
              {r.on_duty && r.on_duty_since && <span className="block text-xs text-muted-foreground">on duty since {formatDateTime(r.on_duty_since, "en")}</span>}
              {r.on_duty && !r.is_courier && status.get(r.id)?.work_status && status.get(r.id)?.work_status !== "available" && status.get(r.id)?.work_status_since &&
                <span className="block text-xs text-muted-foreground">{STATUS_LABEL[status.get(r.id)!.work_status as WorkStatus]} since {formatDateTime(status.get(r.id)!.work_status_since!, "en")}</span>}
            </Td>
            <Td className="text-xs tabular-nums">{r.open_orders} order(s){r.is_courier ? "" : ` · ${r.open_tickets} ticket(s)`}</Td>
            <Td>
              <ActionForm action={setPersonDuty} hidden={{ userId: r.id, on: String(!r.on_duty) }} submitLabel={r.on_duty ? "Set off duty" : "Set on duty"}
                size="sm" variant={r.on_duty ? "outline" : "default"} className="space-y-0"
                confirm={r.on_duty ? `Set ${r.full_name} off duty? Nothing new will be given to them.` : undefined} />
            </Td>
          </tr>
        ))}
      </Table>
    </>
  );
}
