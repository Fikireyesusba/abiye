import type { Metadata } from "next";
import { CalendarView } from "@/components/calendar/calendar-view";
import { requirePermission } from "@/lib/auth/guards";
import { SERVICE_ANY_OF } from "@/lib/auth/permissions";

export const metadata: Metadata = { title: "Calendar" };

/** Shared calendar (0179): change windows, staff events and who is away. */
export default async function ServiceCalendar({ searchParams }: PageProps<"/service/calendar">) {
  await requirePermission(...SERVICE_ANY_OF);
  return <CalendarView base="/service/calendar" searchParams={await searchParams} />;
}
