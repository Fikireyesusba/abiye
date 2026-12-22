import "server-only";
import ExcelJS from "exceljs";
import { wallClock } from "@/lib/datetime";
import { excelDates } from "./excel-dates";

export type Sheet = { name: string; columns: { header: string; width: number }[]; rows: unknown[][] };

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const MAX_CELL = 32000;
function cell(v: unknown): unknown {
  if (v === null || v === undefined) return "";
  if (typeof v === "boolean") return v ? "yes" : "no";
  if (typeof v === "number") return v;
  if (typeof v === "string") {
    if (ISO.test(v)) return wallClock(v) ?? v; // times in Warsaw time, like every export
    return v.length > MAX_CELL ? `${v.slice(0, MAX_CELL)}…` : v;
  }
  const s = JSON.stringify(v);
  return s.length > MAX_CELL ? `${s.slice(0, MAX_CELL)}…` : s;
}

/** Excel sheet names: at most 31 characters, none of : \ / ? * [ ]. */
export const sheetName = (name: string) => name.replace(/[:\\/?*[\]]/g, " ").slice(0, 31) || "Sheet";

/** A sheet from rows whose keys are the column names (in order), as public.admin_feature_export returns them. */
export function jsonSheet(name: string, rows: Record<string, unknown>[]): Sheet {
  const headers = rows.length ? Object.keys(rows[0]) : ["Nothing to export"];
  const body = rows.map((r) => headers.map((h) => cell(r[h])));
  const columns = headers.map((h, i) => {
    const longest = body.slice(0, 200).reduce((m, r) => Math.max(m, String(r[i] ?? "").length), h.length);
    return { header: h, width: Math.min(60, Math.max(8, longest + 2)) };
  });
  return { name: sheetName(name), columns, rows: body };
}

/** The workbook: bold green header row, frozen, with filters — the same look as every Abiye export. */
export async function buildWorkbook(sheets: Sheet[], creator: string): Promise<{ file: Uint8Array<ArrayBuffer>; rows: number }> {
  const wb = new ExcelJS.Workbook();
  wb.creator = creator;
  let total = 0;
  const used = new Set<string>();
  for (const sh of sheets) {
    let name = sheetName(sh.name);
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${sheetName(sh.name).slice(0, 27)} (${n})`;
    used.add(name.toLowerCase());
    const ws = wb.addWorksheet(name);
    ws.columns = sh.columns;
    for (const r of sh.rows) ws.addRow(r);
    total += sh.rows.length;
    const head = ws.getRow(1);
    head.font = { bold: true, color: { argb: "FFFFFFFF" } };
    head.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF14523F" } };
    ws.views = [{ state: "frozen", ySplit: 1 }];
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: sh.columns.length } };
  }
  return { file: new Uint8Array((await excelDates(wb).xlsx.writeBuffer()) as ArrayBuffer), rows: total };
}

export const XLSX_HEADERS = (name: string) => ({
  "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "Content-Disposition": `attachment; filename="${name}"`,
  "Cache-Control": "private, no-store",
});
