/** Working hours (0163): staff status while on duty, and the daily totals built from the logged periods. */
export const WORK_STATUSES = ["available", "break", "meeting", "lunch"] as const;
export type WorkStatus = (typeof WORK_STATUSES)[number];
/** Log statuses: "on_duty" = working (Available); the others are pauses during the duty. */
export const LOG_STATUSES = ["on_duty", "break", "meeting", "lunch"] as const;
export type LogStatus = (typeof LOG_STATUSES)[number];
export const LOG_LABEL: Record<LogStatus, string> = { on_duty: "Working", break: "Break", meeting: "Meeting", lunch: "Lunch" };
export const STATUS_LABEL: Record<WorkStatus | "off", string> = { available: "On duty", break: "Break", meeting: "Meeting", lunch: "Lunch", off: "Off duty" };

export type WorkRow = {
  log_id: number; profile_id: string; user_id: string; full_name: string; role_name: string | null; team: string | null;
  status: string; started_at: string; ended_at: string | null; minutes: number; day: string; set_by: string;
};
export type DayTotal = {
  day: string; profile_id: string; user_id: string; full_name: string; team: string | null;
  minutes: Record<LogStatus, number>; total: number; first: string; last: string | null; open: boolean;
};

/** One line per person per day: minutes working / on break / in meetings / at lunch, first start and last end. */
export function dailyTotals(rows: WorkRow[]): DayTotal[] {
  const map = new Map<string, DayTotal>();
  for (const r of rows) {
    const k = `${r.day}|${r.profile_id}`;
    let t = map.get(k);
    if (!t) {
      t = { day: r.day, profile_id: r.profile_id, user_id: r.user_id, full_name: r.full_name, team: r.team,
        minutes: { on_duty: 0, break: 0, meeting: 0, lunch: 0 }, total: 0, first: r.started_at, last: r.ended_at, open: false };
      map.set(k, t);
    }
    const s = (LOG_STATUSES as readonly string[]).includes(r.status) ? (r.status as LogStatus) : "on_duty";
    t.minutes[s] += Number(r.minutes) || 0;
    t.total += Number(r.minutes) || 0;
    if (r.started_at < t.first) t.first = r.started_at;
    if (!r.ended_at) t.open = true;
    else if (!t.last || r.ended_at > t.last) t.last = r.ended_at;
  }
  return [...map.values()].sort((a, b) => b.day.localeCompare(a.day) || a.full_name.localeCompare(b.full_name));
}

/** 135 → "2h 15m"; 0 → "—". */
export function hm(minutes: number): string {
  const m = Math.round(minutes);
  if (m <= 0) return "—";
  return m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m` : `${m}m`;
}
