import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader, Table, Td } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { requireAdmin } from "@/lib/auth/guards";
import { formatDate, formatDateTime } from "@/lib/datetime";
import { COURSE_STATUS, myEmployee } from "@/lib/hr/self";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "My learning" };

export default async function MyLearning() {
  const ctx = await requireAdmin();
  if (!(await myEmployee())) notFound();
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.from("hr_course_assignments")
    .select("id, status, due_on, assigned_at, completed_at, score, course:hr_courses(title, minutes)").eq("profile_id", ctx.userId).order("assigned_at", { ascending: false });
  const today = new Date().toISOString().slice(0, 10);
  return (
    <>
      <PageHeader title="My learning" description="Courses HR gave you. Open one, do the training, answer the questions and confirm." />
      <Table dates={false} head={["Course", "Status", "Due", "Assigned", "Completed", ""]} empty="No courses assigned to you.">
        {(data ?? []).map((a) => {
          const c = a.course as { title: string; minutes: number | null } | null;
          const s = COURSE_STATUS[a.status];
          return (
            <tr key={a.id} data-row data-testid="my-course-row">
              <Td><Link href={`/hr/me/learning/${a.id}`} className="font-medium text-primary hover:underline">{c?.title}</Link>{c?.minutes ? <span className="block text-xs text-muted-foreground">about {c.minutes} min</span> : null}</Td>
              <Td><Badge variant={s?.variant ?? "secondary"}>{s?.label ?? a.status}</Badge></Td>
              <Td className={a.status !== "completed" && a.due_on && a.due_on < today ? "font-medium text-destructive" : ""}>{a.due_on ? formatDate(a.due_on) : "—"}</Td>
              <Td>{formatDateTime(a.assigned_at)}</Td>
              <Td>{a.completed_at ? `${formatDateTime(a.completed_at)} · ${a.score}%` : "—"}</Td>
              <Td><Link href={`/hr/me/learning/${a.id}`} className="text-sm text-primary underline">{a.status === "completed" ? "View" : a.status === "in_progress" ? "Continue" : "Start"}</Link></Td>
            </tr>
          );
        })}
      </Table>
    </>
  );
}
