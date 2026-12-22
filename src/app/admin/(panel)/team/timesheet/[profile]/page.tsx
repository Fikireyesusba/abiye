import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/admin/ui";
import { TimesheetView, WeekNav } from "@/components/timesheet/timesheet-view";
import { requireSupervisor } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { weekParam, type TsWeek } from "@/lib/timesheets/timesheet";

export const metadata: Metadata = { title: "Timesheet" };

/** Manager: one agent's week — approve it or send it back with a note. */
export default async function AgentTimesheetPage({ params, searchParams }: PageProps<"/admin/team/timesheet/[profile]">) {
  await requireSupervisor();
  const { profile } = await params;
  if (!/^[0-9a-f-]{36}$/.test(profile)) notFound();
  const week = weekParam((await searchParams).week);
  const { data, error } = await (await createSupabaseServerClient()).rpc("timesheet_week", { p_profile: profile, p_week: week });
  if (error || !data) notFound();
  const ts = data as unknown as TsWeek;
  return (
    <>
      <PageHeader title={`Timesheet: ${ts.full_name}`} actions={<Link href={`/admin/team?tab=timesheets&week=${week}`} className="text-sm font-medium text-white/90 hover:underline">← My team</Link>} />
      <WeekNav week={week} href={(w) => `/admin/team/timesheet/${profile}?week=${w}`} />
      <TimesheetView ts={ts} />
    </>
  );
}
