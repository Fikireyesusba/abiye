/** Timesheets (0175): weeks run Monday–Sunday in the site time zone. */
import { zoneToday } from "@/lib/datetime";

export type TsDay = { day: string; worked: number; break: number; lunch: number; meeting: number; adjust: number };
export type TsAdjustment = { id: number; day: string; minutes: number; reason: string };
export type TsWeek = {
  profile_id: string; full_name: string; user_id: string | null; week_start: string; status: TsStatus; note: string | null;
  submitted_at: string | null; decided_at: string | null; decided_by: string | null; decision_note: string | null;
  days: TsDay[]; adjustments: TsAdjustment[]; can_edit: boolean; can_decide: boolean;
};
export type TsStatus = "draft" | "submitted" | "approved" | "returned";

export const TS_STATUS_LABEL: Record<TsStatus, string> = { draft: "Not submitted", submitted: "Waiting for approval", approved: "Approved", returned: "Sent back" };
export const TS_STATUS_TONE: Record<TsStatus, "secondary" | "info" | "success" | "warning"> = { draft: "secondary", submitted: "info", approved: "success", returned: "warning" };
export const AGENT_STATUS_LABEL: Record<string, string> = { off: "Off duty", available: "Available", break: "Break", meeting: "Meeting", lunch: "Lunch" };
export const AGENT_STATUS_TONE: Record<string, "secondary" | "success" | "warning" | "info"> = { off: "secondary", available: "success", break: "warning", meeting: "info", lunch: "warning" };

const iso = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (day: string, n: number) => { const d = new Date(`${day}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
export function mondayOf(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  return addDays(day, -((d.getUTCDay() + 6) % 7));
}
/** ?week=2026-12-14 (any day of the week) → its Monday; default: this week. */
export function weekParam(v: string | string[] | undefined): string {
  const s = Array.isArray(v) ? v[0] : v;
  return mondayOf(s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) ? s : zoneToday());
}
/** 450 → "7 h 30 min", −60 → "−1 h". */
export function fmtMin(m: number | null | undefined): string {
  const v = Math.round(Number(m) || 0);
  const sign = v < 0 ? "−" : "", a = Math.abs(v), h = Math.floor(a / 60), r = a % 60;
  if (!h && !r) return "0";
  return `${sign}${h ? `${h} h` : ""}${h && r ? " " : ""}${r ? `${r} min` : ""}`;
}
export const WEEKDAY = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
