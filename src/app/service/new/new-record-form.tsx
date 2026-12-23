"use client";
import { useState } from "react";
import { ActionForm } from "@/components/admin/action-form";
import { Field, Panel, fieldClass } from "@/components/admin/ui";
import { createRecord } from "@/lib/service/actions";
import { CHANGE_TYPES, IMPACTS, PRIORITY_NAME, RISKS, SERVICES, SLA_TEXT, URGENCIES, priorityOf, type RecordType } from "@/lib/service/service";

const options = (o: Record<string, string>) => Object.entries(o).map(([k, v]) => <option key={k} value={k}>{v}</option>);

/** The fields every record needs; incidents and changes add impact × urgency (priority), changes add the plan. */
export function NewRecordForm({ type, groups }: { type: RecordType; groups: { id: string; name: string }[] }) {
  const [impact, setImpact] = useState("");
  const [urgency, setUrgency] = useState("");
  const priority = impact && urgency ? priorityOf(impact, urgency) : null;
  return (
    <ActionForm action={createRecord} submitLabel={`Submit ${type}`} hidden={{ type }} className="space-y-5">
      <Panel title="Details">
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Short description" htmlFor="title" className="md:col-span-2">
            <input id="title" name="title" required minLength={3} maxLength={120} className={fieldClass} data-testid="rec-title" />
          </Field>
          <Field label="Description" htmlFor="body" hint="What happened / what you need, steps, who is affected." className="md:col-span-2">
            <textarea id="body" name="body" required minLength={10} maxLength={4000} rows={5} className={fieldClass} data-testid="rec-body" />
          </Field>
          {type === "request" && (
            <Field label="Category" htmlFor="category">
              <select id="category" name="category" className={fieldClass} defaultValue="other">
                <option value="device">Device / equipment</option><option value="account">Account / sign-in</option>
                <option value="feature">New feature / improvement</option><option value="data">Data correction</option><option value="other">Other</option>
              </select>
            </Field>
          )}
          {type === "incident" && (
            <Field label="Category" htmlFor="category">
              <select id="category" name="category" className={fieldClass} defaultValue="bug">
                <option value="bug">Something is broken</option><option value="data">Wrong data</option><option value="device">Device / equipment</option><option value="other">Other</option>
              </select>
            </Field>
          )}
          <Field label="Assignment group" htmlFor="group" hint="Leave empty: the service desk assigns it.">
            <select id="group" name="group" className={fieldClass} defaultValue="" data-testid="rec-group">
              <option value="">Service desk (decide later)</option>
              {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
          </Field>
        </div>
      </Panel>
      {type !== "request" && (
        <Panel title="Classification">
          <div className="grid gap-4 md:grid-cols-3">
            <Field label="Affected service" htmlFor="affected_service">
              <select id="affected_service" name="affected_service" required className={fieldClass} defaultValue="" data-testid="rec-service">
                <option value="" disabled>Choose…</option>{options(SERVICES)}
              </select>
            </Field>
            <Field label="Impact" htmlFor="impact">
              <select id="impact" name="impact" required className={fieldClass} value={impact} onChange={(e) => setImpact(e.target.value)} data-testid="rec-impact">
                <option value="" disabled>Choose…</option>{options(IMPACTS)}
              </select>
            </Field>
            <Field label="Urgency" htmlFor="urgency">
              <select id="urgency" name="urgency" required className={fieldClass} value={urgency} onChange={(e) => setUrgency(e.target.value)} data-testid="rec-urgency">
                <option value="" disabled>Choose…</option>{options(URGENCIES)}
              </select>
            </Field>
          </div>
          <p className="mt-3 text-sm" data-testid="rec-priority">Priority: {priority ? <strong>{PRIORITY_NAME[priority]} · resolve within {SLA_TEXT[priority]}</strong> : <span className="text-muted-foreground">choose impact and urgency</span>}</p>
        </Panel>
      )}
      {type === "change" && (
        <Panel title="Change plan">
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Change type" htmlFor="change_type">
              <select id="change_type" name="change_type" required className={fieldClass} defaultValue="" data-testid="rec-change-type">
                <option value="" disabled>Choose…</option>{options(CHANGE_TYPES)}
              </select>
            </Field>
            <Field label="Risk" htmlFor="risk">
              <select id="risk" name="risk" required className={fieldClass} defaultValue="" data-testid="rec-risk">
                <option value="" disabled>Choose…</option>{options(RISKS)}
              </select>
            </Field>
            <Field label="Planned start (Warsaw time)" htmlFor="planned_start">
              <input type="datetime-local" id="planned_start" name="planned_start" required className={fieldClass} data-testid="rec-start" />
            </Field>
            <Field label="Planned end (Warsaw time)" htmlFor="planned_end">
              <input type="datetime-local" id="planned_end" name="planned_end" required className={fieldClass} data-testid="rec-end" />
            </Field>
            {([["implementation_plan", "Implementation plan", "The steps, in order."], ["backout_plan", "Back-out plan", "How to undo it if it goes wrong."], ["test_plan", "Test plan", "How you check it worked."]] as const).map(([k, l, h]) => (
              <Field key={k} label={l} htmlFor={k} hint={h} className="md:col-span-2">
                <textarea id={k} name={k} required minLength={10} maxLength={4000} rows={3} className={fieldClass} data-testid={`rec-${k}`} />
              </Field>
            ))}
          </div>
        </Panel>
      )}
    </ActionForm>
  );
}
