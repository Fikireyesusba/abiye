import type { Metadata } from "next";
import { PageHeader } from "@/components/admin/ui";
import { WorkHoursView, hoursFilter } from "@/components/admin/work-hours-view";
import { requireAdmin } from "@/lib/auth/guards";

export const metadata: Metadata = { title: "My working hours" };

/** Every employee: their own time on duty, breaks, meetings and lunch, per day. */
export default async function MyHoursPage({ searchParams }: PageProps<"/admin/account/hours">) {
  const ctx = await requireAdmin();
  const filter = hoursFilter(await searchParams);
  return (
    <>
      <PageHeader title="My working hours" />
      <WorkHoursView filter={filter} self={ctx.userId} base="/admin/account/hours" excel={false} />
    </>
  );
}
