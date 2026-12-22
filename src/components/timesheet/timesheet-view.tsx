import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { ActionForm } from "@/components/admin/action-form";
import { Field, Panel, fieldClass } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { formatDateTime, formatDay, zoneToday } from "@/lib/datetime";
import { addAdjustment, decideTimesheet, removeAdjustment, submitTimesheet } from "@/lib/timesheets/actions";
import { TS_STATUS_LABEL, TS_STATUS_TONE, WEEKDAY, addDays, fmtMin, type TsWeek } from "@/lib/timesheets/timesheet";

/** Week navigation: ← previous · dd.mm – dd.mm.yyyy · next →. */
export function WeekNav({ week, href }: { week: string; href: (week: string) => string }) {
  const thisWeek = addDays(zoneToday(), 0);
  const next = addDays(week, 7);
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2" data-testid="week-nav">
      <Link href={href(addDays(week, -7))} className="inline-flex size-9 items-center justify-center rounded-md border bg-card hover:bg-secondary" aria-label="Previous week" data-testid="week-prev"><ChevronLeft className="size-4" /></Link>
      <span className="min-w-[13rem] text-center text-sm font-medium" data-testid="week-label">{formatDay(week)} – {formatDay(addDays(week, 6))}</span>
      {next <= thisWeek ? <Link href={href(next)} className="inline-flex size-9 items-center justify-center rounded-md border bg-card hover:bg-secondary" aria-label="Next week" data-testid="week-next"><ChevronRight className="size-4" /></Link>
        : <span className="inline-flex size-9 items-center justify-center rounded-md border text-muted-foreground/40"><ChevronRight className="size-4" /></span>}
    </div>
  );
}

/** One person's week: per-day minutes from duty time, corrections, totals, status; edit / submit (own) or approve (manager). */
export function TimesheetView({ ts }: { ts: TsWeek }) {
  const today = zoneToday();
  const total = (d: TsWeek["days"][number]) => d.worked + d.adjust;
  const sum = (k: "worked" | "break" | "lunch" | "meeting" | "adjust") => ts.days.reduce((a, d) => a + d[k], 0);
  const days = ts.days.filter((d) => d.day <= today);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Badge variant={TS_STATUS_TONE[ts.status]} data-testid="ts-status">{TS_STATUS_LABEL[ts.status]}</Badge>
        <span className="text-2xl font-semibold tabular-nums" data-testid="ts-total">{fmtMin(sum("worked") + sum("adjust"))}</span>
        <span className="text-sm text-muted-foreground">worked this week{sum("adjust") ? ` (incl. ${fmtMin(sum("adjust"))} corrections)` : ""}</span>
      </div>
      {ts.status === "returned" && ts.decision_note && (
        <p className="rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm" data-testid="ts-returned-note"><strong>Sent back by {ts.decided_by}:</strong> {ts.decision_note}</p>
      )}
      {ts.status === "approved" && <p className="text-sm text-muted-foreground">Approved by {ts.decided_by} on {formatDateTime(ts.decided_at!)}.</p>}
      {ts.status === "submitted" && ts.submitted_at && <p className="text-sm text-muted-foreground">Submitted {formatDateTime(ts.submitted_at)}{ts.note ? ` — “${ts.note}”` : ""}.</p>}

      <div className="overflow-x-auto rounded-2xl border bg-card">
        <table className="w-full min-w-[36rem] text-sm" data-testid="ts-days">
          <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
            <tr>{["Day", "Worked", "Break", "Lunch", "of which meeting", "Correction", "Total"].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr>
          </thead>
          <tbody>
            {ts.days.map((d, i) => (
              <tr key={d.day} className={`border-t ${d.day > today ? "text-muted-foreground/50" : ""}`}>
                <td className="px-3 py-2 font-medium">{WEEKDAY[i]} {formatDay(d.day).slice(0, 5)}</td>
                <td className="px-3 py-2 tabular-nums">{fmtMin(d.worked)}</td>
                <td className="px-3 py-2 tabular-nums">{fmtMin(d.break)}</td>
                <td className="px-3 py-2 tabular-nums">{fmtMin(d.lunch)}</td>
                <td className="px-3 py-2 tabular-nums">{fmtMin(d.meeting)}</td>
                <td className={`px-3 py-2 tabular-nums ${d.adjust ? "font-medium text-primary" : ""}`}>{d.adjust ? (d.adjust > 0 ? "+" : "") + fmtMin(d.adjust) : "—"}</td>
                <td className="px-3 py-2 font-semibold tabular-nums">{fmtMin(total(d))}</td>
              </tr>
            ))}
            <tr className="border-t bg-muted/30 font-semibold">
              <td className="px-3 py-2">Week</td>
              <td className="px-3 py-2 tabular-nums">{fmtMin(sum("worked"))}</td>
              <td className="px-3 py-2 tabular-nums">{fmtMin(sum("break"))}</td>
              <td className="px-3 py-2 tabular-nums">{fmtMin(sum("lunch"))}</td>
              <td className="px-3 py-2 tabular-nums">{fmtMin(sum("meeting"))}</td>
              <td className="px-3 py-2 tabular-nums">{sum("adjust") ? fmtMin(sum("adjust")) : "—"}</td>
              <td className="px-3 py-2 tabular-nums">{fmtMin(sum("worked") + sum("adjust"))}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title={`Corrections (${ts.adjustments.length})`}>
          {ts.adjustments.length === 0 ? <p className="text-sm text-muted-foreground">No corrections.</p> : (
            <ul className="divide-y text-sm" data-testid="ts-adjustments">
              {ts.adjustments.map((a) => (
                <li key={a.id} className="flex items-center gap-3 py-2">
                  <span className="w-20 shrink-0 font-medium">{formatDay(a.day).slice(0, 5)}</span>
                  <span className={`w-24 shrink-0 tabular-nums ${a.minutes > 0 ? "text-success" : "text-destructive"}`}>{a.minutes > 0 ? "+" : ""}{fmtMin(a.minutes)}</span>
                  <span className="min-w-0 flex-1 break-words">{a.reason}</span>
                  {ts.can_edit && <ActionForm action={removeAdjustment} hidden={{ id: String(a.id) }} submitLabel="Remove" variant="outline" size="sm" />}
                </li>
              ))}
            </ul>
          )}
          {ts.can_edit && days.length > 0 && (
            <ActionForm action={addAdjustment} submitLabel="Add correction" resetOnSuccess className="mt-4 grid gap-3 border-t pt-4 sm:grid-cols-2">
              <Field label="Day" htmlFor="adj-day">
                <select id="adj-day" name="day" defaultValue={days.at(-1)?.day} className={fieldClass} data-testid="adj-day">
                  {days.map((d) => <option key={d.day} value={d.day}>{WEEKDAY[ts.days.indexOf(d)]} {formatDay(d.day)}</option>)}
                </select>
              </Field>
              <Field label="Add or remove" htmlFor="adj-sign">
                <select id="adj-sign" name="sign" defaultValue="plus" className={fieldClass} data-testid="adj-sign">
                  <option value="plus">Add time (+)</option>
                  <option value="minus">Remove time (−)</option>
                </select>
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Hours" htmlFor="adj-h"><input id="adj-h" name="hours" type="number" min={0} max={12} defaultValue={0} className={fieldClass} data-testid="adj-hours" /></Field>
                <Field label="Minutes" htmlFor="adj-m"><input id="adj-m" name="minutes" type="number" min={0} max={59} step={5} defaultValue={0} className={fieldClass} data-testid="adj-minutes" /></Field>
              </div>
              <Field label="Reason" htmlFor="adj-r"><input id="adj-r" name="reason" required minLength={3} maxLength={300} placeholder="Forgot to switch on duty" className={fieldClass} data-testid="adj-reason" /></Field>
            </ActionForm>
          )}
        </Panel>

        {ts.can_edit && (
          <Panel title="Submit to your manager">
            <ActionForm action={submitTimesheet} hidden={{ week: ts.week_start }} submitLabel="Submit timesheet" className="grid gap-3"
              confirm="Submit this week? It cannot change while your manager reviews it.">
              <Field label="Note (optional)" htmlFor="ts-note"><textarea id="ts-note" name="note" maxLength={1000} rows={3} className={`${fieldClass} h-auto`} data-testid="ts-note" /></Field>
            </ActionForm>
          </Panel>
        )}
        {ts.can_decide && (
          <Panel title="Approve">
            <ActionForm action={decideTimesheet} hidden={{ profile: ts.profile_id, week: ts.week_start }} submitLabel="Approve" intent="approve" className="grid gap-3"
              buttons={[{ label: "Send back", intent: "return", variant: "outline", testId: "ts-return" }]}>
              <Field label="Note (needed to send back)" htmlFor="ts-dnote"><textarea id="ts-dnote" name="note" maxLength={1000} rows={3} className={`${fieldClass} h-auto`} data-testid="ts-decision-note" /></Field>
            </ActionForm>
          </Panel>
        )}
      </div>
    </div>
  );
}
