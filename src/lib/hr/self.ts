import "server-only";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/** HR self-service (0178): labels and helpers shared by the employee pages and the HR pages. */
export type MyEmployee = {
  id: string; employee_no: string | null; full_name: string; work_email: string | null; personal_email: string | null; phone: string | null;
  job_title: string | null; level: string | null; team: string | null; manager: string | null; employment_type: string | null;
  start_date: string | null; end_date: string | null; work_schedule: string | null; weekly_hours: number | null; location: string | null;
  linkedin_url: string | null; about: string | null; status: string; annual_leave_days: number; member_id: string | null; reports: number; photo_path: string | null;
};

/** The signed-in person's employee record, or null (not an employee). */
export async function myEmployee(): Promise<MyEmployee | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("my_employee");
  return error || !data ? null : (data as unknown as MyEmployee);
}

export const LEAVE_KINDS = { holiday: "Holiday (annual leave)", day_off: "Day off", sick: "Sick leave", unpaid: "Unpaid leave", other: "Other" } as const;
export type LeaveKind = keyof typeof LEAVE_KINDS;
export const LEAVE_STATUS: Record<string, { label: string; variant: "warning" | "info" | "success" | "destructive" | "secondary" }> = {
  pending_manager: { label: "Waiting for manager", variant: "warning" },
  pending_hr: { label: "Waiting for HR", variant: "info" },
  approved: { label: "Approved", variant: "success" },
  rejected: { label: "Not approved", variant: "destructive" },
  cancelled: { label: "Cancelled", variant: "secondary" },
};
export const COURSE_STATUS: Record<string, { label: string; variant: "warning" | "info" | "success" }> = {
  assigned: { label: "Not started", variant: "warning" },
  in_progress: { label: "In progress", variant: "info" },
  completed: { label: "Completed", variant: "success" },
};
