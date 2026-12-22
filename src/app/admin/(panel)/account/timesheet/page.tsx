import type { Metadata } from "next";
import { PageHeader } from "@/components/admin/ui";
import { TimesheetView, WeekNav } from "@/components/timesheet/timesheet-view";
import { requireAdmin } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { weekParam, type TsWeek } from "@/lib/timesheets/timesheet";

export const metadata: Metadata = { title: "My timesheet" };

/** Every employee: their week from duty time, corrections with a reason, and submitting it to their manager. */
export default async function MyTimesheetPage({ searchParams }: PageProps<"/admin/account/timesheet">) {
  const ctx = await requireAdmin();
  const week = weekParam((await searchParams).week);
  const { data, error } = await (await createSupabaseServerClient()).rpc("timesheet_week", { p_profile: ctx.userId, p_week: week });
  return (
    <>
      <PageHeader title="My timesheet" />
      <WeekNav week={week} href={(w) => `/admin/account/timesheet?week=${w}`} />
      {error || !data ? <p className="text-sm text-destructive">The timesheet could not be loaded.</p> : <TimesheetView ts={data as unknown as TsWeek} />}
    </>
  );
}
