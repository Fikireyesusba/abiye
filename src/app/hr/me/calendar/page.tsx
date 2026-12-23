import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CalendarView } from "@/components/calendar/calendar-view";
import { requireAdmin } from "@/lib/auth/guards";
import { myEmployee } from "@/lib/hr/self";

export const metadata: Metadata = { title: "Calendar" };

/** The same shared calendar as in the service portal, for every employee (0179). */
export default async function HrCalendar({ searchParams }: PageProps<"/hr/me/calendar">) {
  const ctx = await requireAdmin();
  if (!(await myEmployee()) && !ctx.permissions.has("hr.manage")) notFound();
  return <CalendarView base="/hr/me/calendar" searchParams={await searchParams} />;
}
