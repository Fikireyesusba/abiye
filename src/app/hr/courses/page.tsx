import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader, Panel, Table, Td } from "@/components/admin/ui";
import { CourseForm } from "@/components/hr/course-form";
import { Badge } from "@/components/ui/badge";
import { requirePermission } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Courses" };

/** Learning courses (0178): a link to the training + questions; assign them to employees and follow progress. */
export default async function HrCourses() {
  await requirePermission("hr.manage");
  const supabase = await createSupabaseServerClient();
  const [{ data: courses }, { data: asg }, { data: qs }] = await Promise.all([
    supabase.from("hr_courses").select("id, title, minutes, pass_mark, is_active, created_at").order("created_at", { ascending: false }),
    supabase.from("hr_course_assignments").select("course_id, status, due_on"),
    supabase.from("hr_course_questions").select("course_id"),
  ]);
  const today = new Date().toISOString().slice(0, 10);
  const stat = (id: string) => {
    const a = (asg ?? []).filter((x) => x.course_id === id);
    return { total: a.length, done: a.filter((x) => x.status === "completed").length, late: a.filter((x) => x.status !== "completed" && x.due_on && x.due_on < today).length };
  };
  return (
    <>
      <PageHeader title="Courses" description="Build a course, assign it to people, and see who completed it." />
      <div className="grid gap-6 xl:grid-cols-[3fr_2fr]">
        <Table dates={false} head={["Course", "Questions", "Pass mark", "Completed", "Overdue", "Status"]} empty="No courses yet.">
          {(courses ?? []).map((c) => {
            const s = stat(c.id);
            return (
              <tr key={c.id} data-row data-testid="hr-course-row">
                <Td><Link href={`/hr/courses/${c.id}`} className="font-medium text-primary hover:underline">{c.title}</Link>{c.minutes ? <span className="block text-xs text-muted-foreground">{c.minutes} min</span> : null}</Td>
                <Td>{(qs ?? []).filter((q) => q.course_id === c.id).length}</Td>
                <Td>{c.pass_mark}%</Td>
                <Td>{s.done} of {s.total}</Td>
                <Td className={s.late ? "font-medium text-destructive" : ""}>{s.late || "—"}</Td>
                <Td><Badge variant={c.is_active ? "success" : "secondary"}>{c.is_active ? "Active" : "Archived"}</Badge></Td>
              </tr>
            );
          })}
        </Table>
        <Panel title="New course"><CourseForm /></Panel>
      </div>
    </>
  );
}
