"use client";
import { useActionState, useState, useTransition } from "react";
import { ExternalLink } from "lucide-react";
import { Panel } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { completeCourse, startCourse, type QuizResult } from "@/lib/hr/self-actions";

/** Start training (opens the link and records it), then the questions and "I completed the training". */
export function CourseRunner({ assignment, url, started, questions, attempts }: {
  assignment: string; url: string; started: boolean; questions: { id: string; question: string; options: string[] }[]; attempts: number;
}) {
  const [opened, setOpened] = useState(started);
  const [, startTransition] = useTransition();
  const [, submitTransition] = useTransition();
  const [state, action, pending] = useActionState<QuizResult, FormData>(completeCourse, null);
  const open = () => {
    window.open(url, "_blank", "noopener,noreferrer");
    setOpened(true);
    startTransition(() => startCourse(assignment));
  };
  return (
    <div className="space-y-4">
      <Panel title="1. Do the training">
        <p className="mb-3 text-sm text-muted-foreground">The training opens in a new tab. Come back here when you have finished it.</p>
        <Button type="button" onClick={open} data-testid="course-start"><ExternalLink className="size-4" /> {opened ? "Open the training again" : "Start training"}</Button>
      </Panel>
      <Panel title={questions.length ? "2. Answer the questions and confirm" : "2. Confirm"}>
        {/* Sent without React's form reset, so the answers stay after a failed attempt. */}
        <form onSubmit={(ev) => { ev.preventDefault(); const fd = new FormData(ev.currentTarget); submitTransition(() => action(fd)); }} className="space-y-5" data-testid="course-quiz">
          <input type="hidden" name="id" value={assignment} />
          <fieldset disabled={!opened || pending} className="space-y-5 disabled:opacity-60">
            {questions.map((q, i) => (
              <div key={q.id} className="space-y-2" data-testid="quiz-question">
                <p className="text-sm font-medium">{i + 1}. {q.question}</p>
                {q.options.map((o, j) => (
                  <label key={j} className="flex items-center gap-2 text-sm">
                    <input type="radio" name={`q_${q.id}`} value={j} required /> {o}
                  </label>
                ))}
              </div>
            ))}
            <label className="flex items-start gap-2 rounded-lg border bg-muted/30 p-3 text-sm">
              <input type="checkbox" name="confirm" required className="mt-0.5" data-testid="course-confirm" />
              I confirm that I completed this training myself.
            </label>
            <Button type="submit" data-testid="course-submit">{pending ? "Checking…" : "Submit and complete"}</Button>
          </fieldset>
          {!opened && <p className="text-xs text-muted-foreground">Start the training first.</p>}
          {state && !state.ok && <p className="text-sm text-destructive" role="alert" data-testid="course-result">{state.error}</p>}
          {state?.ok && <p className="text-sm font-medium text-emerald-700" role="status" data-testid="course-result">{state.message}</p>}
          {attempts > 0 && !state && <p className="text-xs text-muted-foreground">Attempts so far: {attempts}.</p>}
        </form>
      </Panel>
    </div>
  );
}
