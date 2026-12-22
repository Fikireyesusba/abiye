import ExcelJS from "exceljs";
import { NextResponse } from "next/server";
import { hoursFilter } from "@/components/admin/work-hours-view";
import { getAdminContext } from "@/lib/auth/guards";
import { dailyTotals, LOG_LABEL, type LogStatus, type WorkRow } from "@/lib/admin/work-hours";
import { wallClock } from "@/lib/datetime";
import { rateLimit } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { sendExportCopy } from "@/lib/telegram/export-copy";
import { excelDates } from "@/lib/admin/excel-dates";

export const maxDuration = 60;

/**
 * Working hours → Excel (Super Admin with staff.duty_manage, like every Excel file). Same filters as the Duty board's
 * Working hours tab. Sheet 1: one line per person per day; sheet 2: every status period. Both have Excel filters.
 */
export async function GET(request: Request) {
  const ctx = await getAdminContext();
  if (!ctx || ctx.role !== "super_admin" || !ctx.permissions.has("staff.duty_manage")) return new NextResponse("Not found", { status: 404 });
  if (!(await rateLimit(`export:work_hours:${ctx.userId}`, 30, 3600))) return new NextResponse("Too many exports. Try again later.", { status: 429 });
  const f = hoursFilter(Object.fromEntries(new URL(request.url).searchParams));
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("staff_work_report", { p_from: f.from, p_to: f.to, p_user: f.user || undefined, p_status: f.status || undefined });
  if (error) return new NextResponse(error.message === "invalid_request" ? "Choose at most one year." : "Could not export the working hours.", { status: 400 });
  const rows = ((data ?? []) as WorkRow[]).filter((r) => !f.team || r.team === f.team);
  const days = dailyTotals(rows).sort((a, b) => a.day.localeCompare(b.day) || a.full_name.localeCompare(b.full_name));
  const h = (m: number) => Math.round((m / 60) * 100) / 100;

  const wb = new ExcelJS.Workbook();
  wb.creator = ctx.fullName;
  const style = (ws: ExcelJS.Worksheet, cols: number) => {
    const head = ws.getRow(1);
    head.font = { bold: true, color: { argb: "FFFFFFFF" } };
    head.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF14523F" } };
    ws.views = [{ state: "frozen", ySplit: 1 }];
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols } };
  };
  const d = wb.addWorksheet("Per day");
  d.columns = [
    { header: "Day", width: 12 }, { header: "User ID", width: 11 }, { header: "Name", width: 26 }, { header: "Team", width: 18 },
    { header: "Started", width: 17 }, { header: "Ended", width: 17 }, { header: "Working (h)", width: 12 }, { header: "Break (h)", width: 10 },
    { header: "Meeting (h)", width: 11 }, { header: "Lunch (h)", width: 10 }, { header: "Total on duty (h)", width: 15 }, { header: "Still on duty", width: 12 },
  ];
  for (const t of days) d.addRow([t.day, t.user_id, t.full_name, t.team ?? "", wallClock(t.first), t.open ? null : wallClock(t.last),
    h(t.minutes.on_duty), h(t.minutes.break), h(t.minutes.meeting), h(t.minutes.lunch), h(t.total), t.open ? "Yes" : ""]);
  style(d, 12);
  for (const c of [5, 6]) d.getColumn(c).numFmt = "dd.mm.yyyy hh:mm";
  for (const c of [7, 8, 9, 10, 11]) d.getColumn(c).numFmt = "0.00";

  const p = wb.addWorksheet("Every status change");
  p.columns = [
    { header: "Day", width: 12 }, { header: "User ID", width: 11 }, { header: "Name", width: 26 }, { header: "Role", width: 16 }, { header: "Team", width: 18 },
    { header: "Status", width: 11 }, { header: "From", width: 17 }, { header: "To", width: 17 }, { header: "Minutes", width: 10 }, { header: "Set by", width: 12 },
  ];
  for (const r of rows) p.addRow([r.day, r.user_id, r.full_name, r.role_name ?? "", r.team ?? "", LOG_LABEL[r.status as LogStatus] ?? r.status,
    wallClock(r.started_at), r.ended_at ? wallClock(r.ended_at) : null, Number(r.minutes), r.set_by === "self" ? "Themselves" : r.set_by === "manager" ? "Manager" : "Automatic"]);
  style(p, 10);
  for (const c of [7, 8]) p.getColumn(c).numFmt = "dd.mm.yyyy hh:mm";

  await supabase.rpc("admin_log_export", { p_kind: "work_hours", p_metadata: { from: f.from, to: f.to, status: f.status || "all", team: f.team || "all", person: f.user ? "one" : "all", rows: rows.length } });
  const name = `working-hours-${f.from}_to_${f.to}.xlsx`;
  const file = await excelDates(wb).xlsx.writeBuffer();
  sendExportCopy(file as ArrayBuffer | Uint8Array, name, "Working hours", ctx.userId, rows.length);
  return new NextResponse(new Uint8Array(file as ArrayBuffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
