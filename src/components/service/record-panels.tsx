import Link from "next/link";
import { ActionForm } from "@/components/admin/action-form";
import { Panel, fieldClass } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { formatDate, formatDateTime } from "@/lib/datetime";
import { moveChange, raiseIncident, resolveRecord, updateRecord } from "@/lib/service/actions";
import {
  ALL_CODE_LABEL, CHANGE_CODES, CHANGE_PHASES, CHANGE_TYPES, IMPACTS, PHASE_LABEL, PRIORITY_NAME, REQUESTER_KIND, RESOLUTION_CODES, RISKS, SERVICES, SLA_TEXT, URGENCIES, nextPhase,
} from "@/lib/service/service";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";

type Requester = {
  kind: string; name?: string; member_id?: string; email?: string; phone?: string; since?: string; role?: string; title?: string; department?: string;
  manager?: string; location?: string; employee_no?: string; shop?: string; orders?: number; last_order?: string; contact?: string; open?: number; total?: number;
  recent?: { number: string; title: string; status: string; at: string }[];
};
const options = (o: Record<string, string>) => Object.entries(o).map(([k, v]) => <option key={k} value={k}>{v}</option>);

/** Who is asking (0177): identity, contact, role / shop / orders and their other tickets — on every record. */
export async function RequesterCard({ source, id }: { source: "internal" | "customer"; id: string }) {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.rpc("service_requester", { p_source: source, p_id: id });
  const r = data as Requester | null;
  if (!r) return null;
  const row = (label: string, value: React.ReactNode) => value ? <div className="flex justify-between gap-3"><dt className="text-muted-foreground">{label}</dt><dd className="text-right font-medium break-all">{value}</dd></div> : null;
  return (
    <Panel title="Requester">
      <dl className="space-y-1 text-sm" data-testid="requester-card">
        {row("Name", r.name ?? "—")}
        {row("Type", REQUESTER_KIND[r.kind] ?? r.kind)}
        {row("User ID", r.member_id && <span className="font-mono">{r.member_id}</span>)}
        {row("Employee no.", r.employee_no)}
        {row("Job title", r.title)}
        {row("Role", r.role)}
        {row("Department", r.department)}
        {row("Manager", r.manager)}
        {row("Location", r.location)}
        {row("Shop", r.shop)}
        {row("Email", r.email && <a className="underline" href={`mailto:${r.email}`}>{r.email}</a>)}
        {row("Phone", r.phone && <a className="font-mono underline" href={`tel:${r.phone}`}>{r.phone}</a>)}
        {row("Contact", r.contact)}
        {row("Orders", r.orders != null ? `${r.orders}${r.last_order ? ` · last ${formatDate(r.last_order)}` : ""}` : null)}
        {row(r.kind === "customer" ? "Customer since" : "Account since", r.since && formatDate(r.since))}
        {row("Tickets", r.total ? `${r.open ?? 0} open of ${r.total}` : null)}
      </dl>
      {(r.recent ?? []).length > 1 && (
        <ul className="mt-3 space-y-1 border-t pt-2 text-xs" data-testid="requester-recent">
          {(r.recent ?? []).slice(0, 5).map((x) => (
            <li key={x.number} className="flex justify-between gap-2"><Link href={`/service/r/${x.number}`} className="font-mono text-primary hover:underline">{x.number}</Link>
              <span className="truncate text-muted-foreground">{x.title}</span></li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

/** A resolved / closed record: code, notes, who and when. */
export function ResolutionBox({ code, notes, by, at }: { code: string | null; notes: string | null; by: string | null; at: string | null }) {
  if (!code) return null;
  return (
    <Panel title="Resolution">
      <dl className="space-y-1 text-sm" data-testid="resolution-box">
        <div>Code: <Badge variant="success" data-testid="resolution-code">{ALL_CODE_LABEL[code] ?? code}</Badge></div>
        {notes && <p className="whitespace-pre-wrap">{notes}</p>}
        {(by || at) && <p className="text-xs text-muted-foreground">{by ?? "Automatic"}{at ? ` · ${formatDateTime(at)}` : ""}</p>}
      </dl>
    </Panel>
  );
}

/** Resolve or close: resolution code + notes are mandatory. For customer tickets the notes are sent as the answer. */
export function ResolvePanel({ source, id, change = false, customer = false }: { source: "internal" | "customer"; id: string; change?: boolean; customer?: boolean }) {
  return (
    <Panel title={change ? "Close the change" : "Resolve"}>
      <ActionForm action={resolveRecord} hidden={{ source, id }} submitLabel={change ? "Close change" : "Resolve"} className="space-y-3">
        {!change && (
          <label className="block text-sm">State
            <select name="status" defaultValue="resolved" className={`${fieldClass} mt-1 block`} data-testid="resolve-status">
              <option value="resolved">Resolved (the requester can still reopen)</option><option value="closed">Closed (final)</option>
            </select>
          </label>
        )}
        {change && <input type="hidden" name="status" value="closed" />}
        <label className="block text-sm">Resolution code
          <select name="code" required defaultValue="" className={`${fieldClass} mt-1 block`} data-testid="resolve-code">
            <option value="" disabled>Choose…</option>{options(change ? CHANGE_CODES : RESOLUTION_CODES)}
          </select>
        </label>
        <label className="block text-sm">Resolution notes {customer && <span className="text-muted-foreground">(sent to the requester)</span>}
          <textarea name="notes" required minLength={10} maxLength={4000} rows={4} className={`${fieldClass} mt-1 h-auto py-2`} data-testid="resolve-notes"
            placeholder={customer ? "What was done, in words the requester understands." : "Cause, what was done, how it was checked."} />
        </label>
      </ActionForm>
    </Panel>
  );
}

/** Incident / change classification: group, service, impact, urgency → priority and resolution target. */
export function ClassificationPanel({ t, groups, editable }: {
  t: { id: string; record_type: string; affected_service: string | null; impact: string | null; urgency: string | null; assignment_group: number | null; priority: string };
  groups: { id: number; name: string }[]; editable: boolean;
}) {
  const prio = { urgent: 1, high: 2, normal: 3, low: 4 }[t.priority] ?? 3;
  const groupName = groups.find((g) => g.id === t.assignment_group)?.name;
  if (!editable) {
    return (
      <Panel title="Classification">
        <dl className="space-y-1 text-sm" data-testid="classification">
          <div>Priority: <strong>{PRIORITY_NAME[prio]}</strong> · target {SLA_TEXT[prio]}</div>
          {t.affected_service && <div>Service: {SERVICES[t.affected_service as keyof typeof SERVICES] ?? t.affected_service}</div>}
          <div>Group: {groupName ?? "Service desk"}</div>
        </dl>
      </Panel>
    );
  }
  return (
    <Panel title="Classification">
      <p className="mb-2 text-sm" data-testid="classification">Priority: <strong>{PRIORITY_NAME[prio]}</strong> · resolve within {SLA_TEXT[prio]}</p>
      <ActionForm action={updateRecord} hidden={{ id: t.id }} submitLabel="Save" size="sm" locked={false} className="space-y-2">
        <label className="block text-sm">Assignment group
          <select name="group" defaultValue={t.assignment_group ? String(t.assignment_group) : ""} className={`${fieldClass} mt-1 block`} data-testid="class-group">
            <option value="">Service desk</option>{groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
        </label>
        {t.record_type !== "request" && <>
          <label className="block text-sm">Affected service
            <select name="affected_service" defaultValue={t.affected_service ?? ""} className={`${fieldClass} mt-1 block`}>{options(SERVICES)}</select>
          </label>
          <label className="block text-sm">Impact
            <select name="impact" defaultValue={t.impact ?? "other"} className={`${fieldClass} mt-1 block`} data-testid="class-impact">{options(IMPACTS)}</select>
          </label>
          <label className="block text-sm">Urgency
            <select name="urgency" defaultValue={t.urgency ?? "medium"} className={`${fieldClass} mt-1 block`} data-testid="class-urgency">{options(URGENCIES)}</select>
          </label>
        </>}
      </ActionForm>
    </Panel>
  );
}

export type ChangeRow = {
  change_type: string; risk: string; phase: string; planned_start: string; planned_end: string; implementation_plan: string; backout_plan: string; test_plan: string;
  approved_by: string | null; approved_at: string | null; approval_note: string | null;
};

/** Change plan, the phase bar and the next step (Assess → Authorize → Scheduled → Implement → Review → Closed). */
export function ChangePanel({ id, c, canWork, canApprove, approverName }: { id: string; c: ChangeRow; canWork: boolean; canApprove: boolean; approverName: string | null }) {
  const next = nextPhase(c.phase, c.change_type);
  const at = CHANGE_PHASES.indexOf(c.phase as (typeof CHANGE_PHASES)[number]);
  return (
    <Panel title="Change">
      <ol className="mb-4 flex flex-wrap gap-1 text-xs" data-testid="change-phases">
        {CHANGE_PHASES.map((p, i) => (
          <li key={p} data-current={p === c.phase || undefined} className={cn("rounded-full border px-2 py-0.5",
            p === c.phase ? "border-primary bg-primary text-primary-foreground" : i < at ? "bg-muted text-foreground" : "text-muted-foreground")}>{PHASE_LABEL[p]}</li>
        ))}
        {c.phase === "cancelled" && <li className="rounded-full border border-destructive px-2 py-0.5 text-destructive" data-current>Cancelled</li>}
      </ol>
      <dl className="grid gap-2 text-sm sm:grid-cols-2" data-testid="change-details">
        <div><dt className="text-xs text-muted-foreground">Type</dt><dd>{CHANGE_TYPES[c.change_type as keyof typeof CHANGE_TYPES] ?? c.change_type}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Risk</dt><dd>{RISKS[c.risk as keyof typeof RISKS] ?? c.risk}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Planned start</dt><dd>{formatDateTime(c.planned_start)}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Planned end</dt><dd>{formatDateTime(c.planned_end)}</dd></div>
        {([["Implementation plan", c.implementation_plan], ["Back-out plan", c.backout_plan], ["Test plan", c.test_plan]] as const).map(([l, v]) => (
          <div key={l} className="sm:col-span-2"><dt className="text-xs text-muted-foreground">{l}</dt><dd className="whitespace-pre-wrap">{v}</dd></div>
        ))}
        {c.approved_at && <div className="sm:col-span-2"><dt className="text-xs text-muted-foreground">Approved</dt><dd data-testid="change-approved">{approverName ?? "—"} · {formatDateTime(c.approved_at)}{c.approval_note ? ` · “${c.approval_note}”` : ""}</dd></div>}
      </dl>
      {c.phase === "authorize" && canApprove && (
        <div className="mt-4 grid gap-3 border-t pt-3 sm:grid-cols-2">
          <ActionForm action={moveChange} hidden={{ id, phase: "scheduled" }} submitLabel="Approve change" size="sm" className="space-y-2">
            <input name="note" maxLength={1000} placeholder="Note (optional)" className={fieldClass} />
          </ActionForm>
          <ActionForm action={moveChange} hidden={{ id, phase: "assess" }} submitLabel="Send back (not approved)" variant="destructive" size="sm" className="space-y-2">
            <input name="note" required minLength={3} maxLength={1000} placeholder="Why (required)" className={fieldClass} data-testid="change-reject-note" />
          </ActionForm>
        </div>
      )}
      {c.phase === "authorize" && !canApprove && <p className="mt-3 text-sm text-muted-foreground">Waiting for a change approver.</p>}
      {next && canWork && (
        <ActionForm action={moveChange} hidden={{ id, phase: next }} submitLabel={`Move to ${PHASE_LABEL[next]}`} size="sm" className="mt-4 space-y-2 border-t pt-3">
          <input name="note" maxLength={1000} placeholder="Note (optional)" className={fieldClass} />
        </ActionForm>
      )}
    </Panel>
  );
}

/** From a customer / courier / shop request: open a linked incident for a broken system. */
export function RaiseIncidentPanel({ id, title }: { id: string; title: string }) {
  return (
    <Panel title="Raise an incident">
      <ActionForm action={raiseIncident} hidden={{ id }} submitLabel="Raise incident" size="sm" className="space-y-2">
        <input name="title" required minLength={3} maxLength={120} defaultValue={title.slice(0, 120)} className={fieldClass} aria-label="Short description" data-testid="raise-title" />
        <textarea name="body" required minLength={10} maxLength={4000} rows={3} placeholder="What is broken (the request is linked)." className={`${fieldClass} h-auto py-2`} data-testid="raise-body" />
        <select name="affected_service" required defaultValue="" className={fieldClass} aria-label="Affected service" data-testid="raise-service"><option value="" disabled>Affected service…</option>{options(SERVICES)}</select>
        <div className="grid grid-cols-2 gap-2">
          <select name="impact" required defaultValue="" className={fieldClass} aria-label="Impact" data-testid="raise-impact"><option value="" disabled>Impact…</option>{options(IMPACTS)}</select>
          <select name="urgency" required defaultValue="" className={fieldClass} aria-label="Urgency" data-testid="raise-urgency"><option value="" disabled>Urgency…</option>{options(URGENCIES)}</select>
        </div>
      </ActionForm>
    </Panel>
  );
}

/** A linked record (incident raised from a request, or the request behind an incident). */
export function RelatedLink({ number }: { number: string | null }) {
  if (!number) return null;
  return <p className="text-sm" data-testid="related-number">Linked: <Link href={`/service/r/${number}`} className="font-mono text-primary underline">{number}</Link></p>;
}
