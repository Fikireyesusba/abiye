import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/admin/ui";
import { TimesheetView, WeekNav } from "@/components/timesheet/timesheet-view";
import { requirePermission } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { weekParam, type TsWeek } from "@/lib/timesheets/timesheet";

export const metadata: Metadata = { title: "Timesheet" };

/** HR: one employee's week (read only; the manager approves in the admin portal). */
export default async function HrTimesheetPage({ params, searchParams }: PageProps<"/hr/timesheets/[profile]">) {
  await requirePermission("hr.manage");
  const { profile } = await params;
  if (!/^[0-9a-f-]{36}$/.test(profile)) notFound();
  const week = weekParam((await searchParams).week);
  const { data, error } = await (await createSupabaseServerClient()).rpc("timesheet_week", { p_profile: profile, p_week: week });
  if (error || !data) notFound();
  const ts = data as unknown as TsWeek;
  return (
    <>
      <PageHeader title={`Timesheet: ${ts.full_name}`} actions={<Link href={`/hr/timesheets?week=${week}`} className="text-sm font-medium text-white/90 hover:underline">← Timesheets</Link>} />
      <WeekNav week={week} href={(w) => `/hr/timesheets/${profile}?week=${w}`} />
      <TimesheetView ts={{ ...ts, can_edit: false }} />
    </>
  );
}
