import type ExcelJS from "exceljs";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const EXCEL_DATE = "dd.mm.yyyy";
export const EXCEL_DATE_TIME = "dd.mm.yyyy hh:mm";

/**
 * Every Excel download writes dates as 22.09.2026 (times 22.09.2026 14:05), whatever Excel's language: date cells get
 * that number format, and text cells that hold a plain day (2026-09-22) become real dates in the same format.
 * Called just before each workbook is written.
 */
export function excelDates(wb: ExcelJS.Workbook): ExcelJS.Workbook {
  wb.eachSheet((ws) => {
    ws.eachRow((row, n) => {
      if (n === 1) return;
      row.eachCell((c) => {
        const v = c.value;
        if (v instanceof Date && !Number.isNaN(v.getTime())) {
          const fmt = c.numFmt ?? "";
          if (fmt === EXCEL_DATE || fmt === EXCEL_DATE_TIME) return;
          const timed = /h/.test(fmt) || v.getUTCHours() !== 0 || v.getUTCMinutes() !== 0;
          c.numFmt = timed ? EXCEL_DATE_TIME : EXCEL_DATE;
        } else if (typeof v === "string" && DAY.test(v)) {
          const d = new Date(`${v}T00:00:00Z`);
          if (!Number.isNaN(d.getTime())) { c.value = d; c.numFmt = EXCEL_DATE; }
        }
      });
    });
  });
  return wb;
}
