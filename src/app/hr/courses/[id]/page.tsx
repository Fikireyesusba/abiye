import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { ActionForm } from "@/components/admin/action-form";
import { Field, PageHeader, Panel, Table, Td } from "@/components/admin/ui";
import { CourseForm } from "@/components/hr/course-form";
import { Badge } from "@/components/ui/badge";
import { DateInput } from "@/components/ui/date-input";
import { requirePermission } from "@/lib/auth/guards";
import { formatDate, formatDateTime, zoneToday } from "@/lib/datetime";
import { COURSE_STATUS } from "@/lib/hr/self";
import { assignCourse, unassignCourse } from "@/lib/hr/self-actions";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Course" };
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** One course: edit it and its questions, assign it, and see each person's progress. */
export default async function HrCourse({ params }: PageProps<"/hr/courses/[id]">) {
  await requirePermission("hr.manage");
  const { id } = await params;
  if (!GUID.test(id)) notFound();
  const supabase = await createSupabaseServerClient();
  const { data: c } = await supabase.from("hr_courses").select("*").eq("id", id).maybeSingle();
  if (!c) notFound();
  const [{ data: qs }, { data: asg }, { data: people }] = await Promise.all([
    supabase.from("hr_course_questions").select("question, options, correct").eq("course_id", id).order("position"),
    supabase.from("hr_course_assignments").select("id, profile_id, status, due_on, assigned_at, completed_at, score, attempts").eq("course_id", id).order("assigned_at", { ascending: false }),
    supabase.from("employees").select("full_name, profile_id, job_title, team:staff_teams(name)").not("profile_id", "is", null).neq("status", "terminated").order("full_name"),
  ]);
  const name = new Map((people ?? []).map((p) => [p.profile_id ?? "", p.full_name]));
  const assigned = new Set<string>((asg ?? []).map((a) => a.profile_id));
  const free = (people ?? []).filter((p) => p.profile_id && !assigned.has(p.profile_id));
  return (
    <>
      <Link href="/hr/courses" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> Courses</Link>
      <PageHeader title={c.title} description={`${(asg ?? []).filter((a) => a.status === "completed").length} of ${(asg ?? []).length} completed`} />
      <div className="grid gap-6 xl:grid-cols-[3fr_2fr]">
        <div className="space-y-6">
          <Panel title="Assign">
            {!c.is_active ? <p className="text-sm text-muted-foreground">Archived courses cannot be assigned.</p> : free.length === 0 ? <p className="text-sm text-muted-foreground">Everyone with a sign-in already has this course.</p> : (
              <ActionForm action={assignCourse} hidden={{ course: c.id }} submitLabel="Assign" className="space-y-3">
                <div className="max-h-64 space-y-1 overflow-y-auto rounded-lg border p-2" data-testid="assign-people">
                  {free.map((p) => (
                    <label key={p.profile_id} className="flex items-center gap-2 text-sm">
                      <input type="checkbox" name="people" value={p.profile_id!} /> {p.full_name}
                      <span className="text-xs text-muted-foreground">{[p.job_title, (p.team as { name: string } | null)?.name].filter(Boolean).join(" · ")}</span>
                    </label>
                  ))}
                </div>
                <Field label="Due date (optional)" htmlFor="due"><DateInput id="due" name="due" min={zoneToday()} className="w-48" /></Field>
              </ActionForm>
            )}
          </Panel>
          <Table dates={false} head={["Employee", "Status", "Due", "Score", "Attempts", "Completed", ""]} empty="Not assigned to anyone yet.">
            {(asg ?? []).map((a) => (
              <tr key={a.id} data-row data-testid="course-assignment">
                <Td className="font-medium">{name.get(a.profile_id) ?? "—"}</Td>
                <Td><Badge variant={COURSE_STATUS[a.status]?.variant ?? "secondary"}>{COURSE_STATUS[a.status]?.label ?? a.status}</Badge></Td>
                <Td>{a.due_on ? formatDate(a.due_on) : "—"}</Td>
                <Td>{a.score != null ? `${a.score}%` : "—"}</Td>
                <Td>{a.attempts}</Td>
                <Td>{a.completed_at ? formatDateTime(a.completed_at) : "—"}</Td>
                <Td>{a.status !== "completed" && <ActionForm action={unassignCourse} hidden={{ id: a.id }} submitLabel="Remove" variant="outline" size="sm" confirm="Remove this course from this person?" />}</Td>
              </tr>
            ))}
          </Table>
        </div>
        <Panel title="Edit course">
          <CourseForm c={{ ...c, questions: (qs ?? []).map((q) => ({ question: q.question, options: q.options as string[], correct: q.correct })) }} />
        </Panel>
      </div>
    </>
  );
}
