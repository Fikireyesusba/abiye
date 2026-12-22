/** HR portal (hr.abiye.site, 0174): shared labels for employees. */
export const EMPLOYMENT_TYPES = ["permanent", "temporary", "contract", "intern"] as const;
export const LEVELS = ["L1", "L2", "L3", "L4", "L5", "L6", "L7", "L8"] as const;
export const LEAVE_KINDS = ["maternity", "paternity", "sick", "annual", "unpaid", "other"] as const;
export const TERMINATION_KINDS = ["resignation", "dismissal", "end_of_contract", "other"] as const;
export const HR_TEMPLATE_KEYS = ["onboarding", "offboarding", "leave", "return"] as const;

export const TYPE_LABEL: Record<string, string> = { permanent: "Permanent", temporary: "Temporary", contract: "Contract", intern: "Intern" };
export const STATUS_LABEL: Record<string, string> = { onboarding: "Onboarding", active: "Active", on_leave: "On leave", terminated: "Left" };
export const STATUS_TONE: Record<string, "info" | "success" | "warning" | "destructive"> = { onboarding: "info", active: "success", on_leave: "warning", terminated: "destructive" };
export const LEAVE_LABEL: Record<string, string> = { maternity: "Maternity leave", paternity: "Paternity leave", sick: "Sick leave", annual: "Annual leave", unpaid: "Unpaid leave", other: "Other leave" };
export const TERMINATION_LABEL: Record<string, string> = { resignation: "Resignation", dismissal: "Dismissal", end_of_contract: "End of contract", other: "Other" };
export const LEVEL_LABEL: Record<string, string> = { L1: "L1 · Entry", L2: "L2 · Junior", L3: "L3 · Intermediate", L4: "L4 · Senior", L5: "L5 · Lead", L6: "L6 · Manager", L7: "L7 · Head", L8: "L8 · Director" };
export const TEMPLATE_LABEL: Record<string, string> = { onboarding: "Onboarding", offboarding: "Offboarding (termination)", leave: "Leave starts", return: "Back from leave" };
export const PLACEHOLDERS = ["name", "employee_no", "user_id", "job_title", "department", "manager", "level", "type", "start_date", "end_date",
  "last_day", "reason", "leave_kind", "leave_from", "leave_until", "work_email", "phone", "location"] as const;

export const EVENT_LABEL: Record<string, string> = {
  onboarded: "Onboarding started", added: "Added", updated: "Details changed", linked: "Sign-in account", started: "First day", leave: "Leave",
  returned: "Back from leave", terminated: "Employment ended", termination_cancelled: "Termination cancelled", access_removed: "Access removed",
  access_restored: "Access given back", photo: "Photo",
};

/** "Hana Bekele" → "HB". */
export const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("");

/** Years and months since the start date ("2 yrs 3 mos"). */
export function tenure(start: string, until?: string | null): string {
  const a = new Date(`${start}T00:00:00Z`), b = until ? new Date(`${until}T00:00:00Z`) : new Date();
  let m = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + (b.getUTCMonth() - a.getUTCMonth());
  if (b.getUTCDate() < a.getUTCDate()) m--;
  if (m < 0) return "Not started";
  const y = Math.floor(m / 12), r = m % 12;
  return [y ? `${y} yr${y > 1 ? "s" : ""}` : "", r || !y ? `${r} mo${r === 1 ? "" : "s"}` : ""].filter(Boolean).join(" ");
}
