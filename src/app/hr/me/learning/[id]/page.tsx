import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { PageHeader, Panel } from "@/components/admin/ui";
import { CourseRunner } from "@/components/hr/course-runner";
import { Badge } from "@/components/ui/badge";
import { requireAdmin } from "@/lib/auth/guards";
import { formatDate, formatDateTime } from "@/lib/datetime";
import { COURSE_STATUS } from "@/lib/hr/self";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Course" };
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type MyCourse = {
  assignment: { id: string; status: string; due_on: string | null; started_at: string | null; completed_at: string | null; score: number | null; attempts: number };
  course: { id: string; title: string; description: string | null; url: string; minutes: number | null; pass_mark: number };
  questions: { id: string; question: string; options: string[] }[];
};

/** One assigned course: open the training, answer the questions, confirm completion (checked in my_course_complete). */
export default async function MyCoursePage({ params }: PageProps<"/hr/me/learning/[id]">) {
  await requireAdmin();
  const { id } = await params;
  if (!GUID.test(id)) notFound();
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("my_course", { p_assignment: id });
  if (error || !data) notFound();
  const { assignment: a, course: c, questions } = data as unknown as MyCourse;
  const s = COURSE_STATUS[a.status];
  return (
    <>
      <Link href="/hr/me/learning" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> My learning</Link>
      <PageHeader title={c.title} description={[c.minutes ? `about ${c.minutes} min` : null, a.due_on ? `due ${formatDate(a.due_on)}` : null, `pass mark ${c.pass_mark}%`].filter(Boolean).join(" · ")}
        actions={<Badge variant={s?.variant ?? "secondary"} data-testid="course-status">{s?.label ?? a.status}</Badge>} />
      {c.description && <Panel title="About this course" className="mb-4"><p className="text-sm whitespace-pre-wrap">{c.description}</p></Panel>}
      {a.status === "completed" ? (
        <Panel title="Completed">
          <p className="text-sm" data-testid="course-done">You completed this course on {formatDateTime(a.completed_at!)} with {a.score}%.</p>
          <a href={c.url} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block text-sm text-primary underline">Open the training again</a>
        </Panel>
      ) : (
        <CourseRunner assignment={a.id} url={c.url} started={!!a.started_at} questions={questions} attempts={a.attempts} />
      )}
    </>
  );
}
