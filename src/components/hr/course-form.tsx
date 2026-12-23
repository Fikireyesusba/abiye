"use client";
import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { ActionForm } from "@/components/admin/action-form";
import { Field, fieldClass } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { saveCourse } from "@/lib/hr/self-actions";

export type CourseDraft = {
  id?: string; title?: string; description?: string | null; url?: string; minutes?: number | null; pass_mark?: number; is_active?: boolean;
  questions?: { question: string; options: string[]; correct: number }[];
};

/** Course + its questions. Each question: the text, the answers (one per line) and which answer is right. */
export function CourseForm({ c }: { c?: CourseDraft }) {
  const [qs, setQs] = useState(() => (c?.questions?.length ? c.questions : []).map((q, i) => ({ key: i, ...q })));
  const [next, setNext] = useState(qs.length);
  const add = () => { setQs((x) => [...x, { key: next, question: "", options: ["", ""], correct: 0 }]); setNext((n) => n + 1); };
  return (
    <ActionForm action={saveCourse} hidden={{ id: c?.id ?? "" }} submitLabel={c?.id ? "Save course" : "Create course"} locked={false} resetOnSuccess={!c?.id} className="space-y-4">
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="Title" htmlFor="c-title" className="md:col-span-2"><input id="c-title" name="title" required minLength={3} maxLength={160} defaultValue={c?.title} className={fieldClass} data-testid="course-title" /></Field>
        <Field label="Training link" htmlFor="c-url" hint="https://… — the video, document or e-learning page." className="md:col-span-2">
          <input id="c-url" name="url" type="url" required placeholder="https://…" maxLength={500} defaultValue={c?.url} className={fieldClass} data-testid="course-url" />
        </Field>
        <Field label="Description (optional)" htmlFor="c-desc" className="md:col-span-2"><textarea id="c-desc" name="description" maxLength={4000} rows={3} defaultValue={c?.description ?? ""} className={`${fieldClass} h-auto py-2`} /></Field>
        <Field label="About how many minutes" htmlFor="c-min"><input id="c-min" name="minutes" type="number" min={1} max={6000} defaultValue={c?.minutes ?? ""} className={fieldClass} /></Field>
        <Field label="Pass mark (%)" htmlFor="c-pass"><input id="c-pass" name="pass_mark" type="number" min={0} max={100} defaultValue={c?.pass_mark ?? 80} className={fieldClass} data-testid="course-pass" /></Field>
        {c?.id && (
          <Field label="Status" htmlFor="c-active"><select id="c-active" name="is_active" defaultValue={c.is_active === false ? "off" : "on"} className={fieldClass}><option value="on">Active (can be assigned)</option><option value="off">Archived</option></select></Field>
        )}
      </div>
      <div className="space-y-3" data-testid="course-questions">
        <p className="text-sm font-medium">Questions {qs.length === 0 && <span className="font-normal text-muted-foreground">— none: the employee only confirms completion.</span>}</p>
        {qs.map((q, i) => (
          <div key={q.key} className="space-y-2 rounded-lg border bg-muted/20 p-3">
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium">{i + 1}.</span>
              <input name={`q_text_${i + 1}`} required minLength={3} maxLength={500} defaultValue={q.question} placeholder="Question" className={fieldClass} data-testid={`q-text-${i + 1}`} />
              <Button type="button" variant="ghost" size="icon" aria-label="Remove question" onClick={() => setQs((x) => x.filter((y) => y.key !== q.key))}><Trash2 className="size-4" /></Button>
            </div>
            <textarea name={`q_opt_${i + 1}`} required rows={3} defaultValue={q.options.join("\n")} placeholder={"Answers, one per line\nYes\nNo"} className={`${fieldClass} h-auto py-2`} data-testid={`q-opt-${i + 1}`} />
            <label className="flex items-center gap-2 text-sm">The right answer is number
              <input name={`q_ok_${i + 1}`} type="number" min={1} max={6} required defaultValue={q.correct + 1} className={`${fieldClass} w-20`} data-testid={`q-ok-${i + 1}`} />
            </label>
          </div>
        ))}
        {qs.length < 30 && <Button type="button" variant="outline" size="sm" onClick={add} data-testid="course-add-question"><Plus className="size-4" /> Add question</Button>}
      </div>
    </ActionForm>
  );
}
