import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { ActionForm } from "@/components/admin/action-form";
import { PageHeader, Panel, fieldClass } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { decideInternalTicket, replyInternalTicket, setInternalTicketPriority, updateInternalTicket } from "@/lib/admin/internal-ticket-actions";
import {
  CATEGORY_LABEL, ENGINEERING_STATUSES, KIND_LABEL, PERMISSION_LABEL, PRIORITY_LABEL, PRIORITY_VARIANT, STATUS_LABEL, STATUS_VARIANT, type TicketKind,
} from "@/lib/admin/internal-tickets";
import { requirePermission } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/datetime";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";
import { ChangePanel, ClassificationPanel, RelatedLink, RequesterCard, ResolutionBox, ResolvePanel, type ChangeRow } from "@/components/service/record-panels";
import { TYPE_LABEL, type RecordType } from "@/lib/service/service";

export const metadata: Metadata = { title: "Record" };
const CALLER_LABEL: Record<string, string> = { customer: "Customer", courier: "Courier", shop: "Shop" };
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function InternalTicketPage({ params }: PageProps<"/service/internal/[id]">) {
  const ctx = await requirePermission("internal_tickets.create", "internal_tickets.engineering");
  const { id } = await params;
  if (!GUID.test(id)) notFound();
  const supabase = await createSupabaseServerClient();
  const { data: t } = await supabase.from("internal_tickets").select("*").eq("id", id).maybeSingle(); // RLS: requester, engineering, Super Admin
  if (!t) notFound();
  const mine = t.requester_id === ctx.userId;
  if (mine) await supabase.rpc("staff_ticket_seen", { p_ticket: id }); // clears the "new answer" marker
  const [{ data: messages }, { data: people }, { data: callerRaw }, { data: change }, { data: groups }] = await Promise.all([
    supabase.from("internal_ticket_messages").select("id, author_id, body, is_system, created_at").eq("ticket_id", id).order("id"),
    supabase.rpc("internal_ticket_people"),
    t.caller_kind ? supabase.rpc("internal_ticket_caller", { p_ticket: id }) : Promise.resolve({ data: null }),
    t.record_type === "change" ? supabase.from("service_changes").select("*").eq("ticket_id", id).maybeSingle() : Promise.resolve({ data: null }),
    supabase.from("staff_teams").select("id, name").order("sort_order").order("name"),
  ]);
  const type = t.record_type as RecordType;
  const caller = callerRaw as { kind: string; user_id: string | null; name: string | null; phone: string | null; order_id: string | null; order_number: string | null; shop: string | null } | null;
  const name = new Map((people ?? []).map((p) => [p.id, p.full_name || `User ${p.user_id ?? ""}`]));
  const userId = new Map((people ?? []).map((p) => [p.id, p.user_id]));
  const engineers = (people ?? []).filter((p) => p.engineer);
  const engineering = t.kind === "engineering";
  const canWork = engineering && ctx.permissions.has("internal_tickets.engineering");
  const canDecide = !engineering && ctx.role === "super_admin" && t.status === "pending";
  const open = !["closed", "approved", "rejected"].includes(t.status);
  const canPrioritize = open && (canWork || ctx.role === "super_admin");
  const finished = ["resolved", "closed", "approved", "rejected"].includes(t.status);
  // Resolving needs a code + notes (0177): engineers, or the Super Admin. A change closes only after Review (or is cancelled).
  const canResolve = engineering && !finished && (canWork || ctx.role === "super_admin") && (type !== "change" || ["review", "assess", "authorize", "scheduled"].includes((change as ChangeRow | null)?.phase ?? ""));
  const canReply = open && ctx.permissions.has("internal_tickets.create") && (mine || canWork || ctx.role === "super_admin");
  return (
    <>
      <Link href="/service/internal" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" aria-hidden /> Internal tickets</Link>
      <PageHeader title={`${t.number} · ${t.title}`}
        description={`${TYPE_LABEL[type] ?? "Request"}${engineering ? "" : ` (${KIND_LABEL[t.kind as TicketKind] ?? t.kind})`} · ${CATEGORY_LABEL[t.category] ?? t.category} · opened ${formatDateTime(t.created_at, "en")}${t.legacy_number ? ` · was ${t.legacy_number}` : ""}`}
        actions={<div className="flex gap-1">
          <Badge variant={PRIORITY_VARIANT[t.priority] ?? "secondary"} data-testid="internal-priority">{PRIORITY_LABEL[t.priority]}</Badge>
          <Badge variant={STATUS_VARIANT[t.status] ?? "secondary"} data-testid="iticket-status">{STATUS_LABEL[t.status] ?? t.status}</Badge>
        </div>} />
      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <div className="space-y-4">
          <Panel title="Request">
            {t.requested_permission && (
              <p className="mb-2 text-sm">Access asked for: <strong data-testid="iticket-permission">{PERMISSION_LABEL[t.requested_permission] ?? t.requested_permission}</strong>
                <span className="ml-1 font-mono text-xs text-muted-foreground">({t.requested_permission})</span></p>
            )}
            {t.fields && typeof t.fields === "object" && Object.keys(t.fields).length > 0 && (
              <dl className="mb-3 grid gap-2 rounded-md bg-muted/40 p-3 text-sm sm:grid-cols-2" data-testid="iticket-fields">
                {Object.entries(t.fields as Record<string, string>).map(([k, v]) => (
                  <div key={k}><dt className="text-xs text-muted-foreground">{k}</dt><dd className="break-words">{v}</dd></div>
                ))}
              </dl>
            )}
            <p className="text-sm whitespace-pre-wrap">{t.body}</p>
            <RelatedLink number={t.related_number} />
          </Panel>
          {change && <ChangePanel id={t.id} c={change as ChangeRow} canWork={canWork} approverName={change.approved_by ? name.get(change.approved_by) ?? null : null}
            canApprove={ctx.permissions.has("changes.approve") && t.requester_id !== ctx.userId} />}
          <Panel title="Conversation">
            <ol className="space-y-3" data-testid="iticket-messages">
              {(messages ?? []).length === 0 && <li className="text-sm text-muted-foreground">No messages yet.</li>}
              {(messages ?? []).map((m) => (
                <li key={m.id} className={cn("rounded-lg border p-3 text-sm", m.is_system ? "border-dashed bg-muted/40" : m.author_id === t.requester_id ? "bg-card" : "bg-primary/5")}>
                  <p className="mb-1 text-xs text-muted-foreground">
                    {m.author_id ? name.get(m.author_id) ?? "Staff" : "System"}{m.author_id === t.requester_id ? " (requester)" : ""} · {formatDateTime(m.created_at, "en")}
                  </p>
                  <p className={cn("whitespace-pre-wrap", m.is_system && "font-medium")}>{m.body}</p>
                </li>
              ))}
            </ol>
            {canReply && (
              <ActionForm action={replyInternalTicket} hidden={{ ticketId: t.id }} submitLabel="Send" resetOnSuccess className="mt-4 space-y-3">
                <label className="block text-sm">Message
                  <textarea name="body" required maxLength={4000} rows={3} className={`${fieldClass} mt-1 h-auto py-2`} data-testid="iticket-reply"
                    placeholder={mine ? "Add details or answer a question…" : "Ask a question or explain the fix…"} />
                </label>
              </ActionForm>
            )}
            {!open && <p className="mt-3 text-sm text-muted-foreground">This request is finished. Open a new one if you need more.</p>}
          </Panel>
        </div>
        <div className="space-y-4">
          <RequesterCard source="internal" id={t.id} />
          <ResolutionBox code={t.resolution_code} notes={t.resolution_notes} by={t.resolved_by ? name.get(t.resolved_by) ?? null : null} at={t.resolved_at} />
          {canResolve && <ResolvePanel source="internal" id={t.id} change={type === "change"} />}
          {engineering && <ClassificationPanel t={t} groups={groups ?? []} editable={canWork && !finished} />}
          {caller && (
            <Panel title="Reported by (phoned in)">
              <dl className="space-y-1 text-sm" data-testid="iticket-caller">
                <div>Caller: <strong>{CALLER_LABEL[caller.kind] ?? caller.kind}</strong></div>
                {caller.name && <div>Name: <strong>{caller.name}</strong></div>}
                {caller.user_id && <div>User ID: <span className="font-mono">{caller.user_id}</span></div>}
                {caller.phone && <div>Phone: <a className="font-mono underline" href={`tel:${caller.phone}`}>{caller.phone}</a></div>}
                {caller.shop && <div>Shop: <strong>{caller.shop}</strong></div>}
                {caller.order_number && <div>Order: {caller.order_id ? <Link className="font-mono underline" href={`/admin/orders/${caller.order_id}`}>{caller.order_number}</Link> : caller.order_number}</div>}
              </dl>
            </Panel>
          )}
          <Panel title="Details">
            <dl className="space-y-1 text-sm">
              {t.for_profile_id && t.for_profile_id !== t.requester_id && <div data-testid="iticket-for">For: <strong>{name.get(t.for_profile_id) ?? "—"}</strong></div>}
              <div>From: <strong>{name.get(t.requester_id) ?? "—"}</strong>{userId.get(t.requester_id) && <span className="ml-1 font-mono text-xs text-muted-foreground">#{userId.get(t.requester_id)}</span>}</div>
              {engineering && <div>Handled by: {t.assignee_id ? name.get(t.assignee_id) ?? "Engineering" : "not taken yet"}</div>}
              {t.decided_at && <div>Decided: {formatDateTime(t.decided_at, "en")} by {t.decided_by ? name.get(t.decided_by) ?? "Super Admin" : "Super Admin"}</div>}
              {t.decision_note && <div className="text-muted-foreground">“{t.decision_note}”</div>}
              {!engineering && t.status === "pending" && <div className="text-muted-foreground">Waiting for the Super Admin.</div>}
            </dl>
          </Panel>
          {canWork && (
            <Panel title="Work">
              <ActionForm action={updateInternalTicket} hidden={{ ticketId: t.id }} submitLabel="Update" resetOnSuccess className="space-y-3">
                <label className="block text-sm">Status
                  <select name="status" defaultValue={t.status === "open" ? "in_progress" : t.status} className={`${fieldClass} mt-1 block`} data-testid="iticket-set-status">
                    {ENGINEERING_STATUSES.filter((s) => (s !== "resolved" && s !== "closed") || s === t.status).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
                  </select>
                </label>
                <label className="block text-sm">Handled by
                  <select name="assignee" defaultValue="" className={`${fieldClass} mt-1 block`}>
                    <option value="">{t.assignee_id ? `Keep: ${name.get(t.assignee_id) ?? "engineer"}` : "Me (when In progress)"}</option>
                    {engineers.map((p) => <option key={p.id} value={p.id}>{p.full_name || p.user_id}</option>)}
                  </select>
                </label>
                <label className="block text-sm">Note (optional, shown in the conversation)
                  <input name="note" maxLength={1000} className={`${fieldClass} mt-1 block`} />
                </label>
              </ActionForm>
            </Panel>
          )}
          {canPrioritize && type === "request" && (
            <Panel title="Priority">
              <ActionForm action={setInternalTicketPriority} hidden={{ ticketId: t.id }} submitLabel="Change priority" locked={false} size="sm" className="flex flex-wrap items-end gap-2 space-y-0">
                <select name="priority" defaultValue={String({ urgent: 1, high: 2, normal: 3, low: 4 }[t.priority] ?? 3)} className={`${fieldClass} block w-auto`} data-testid="internal-priority-select">
                  {(["urgent", "high", "normal", "low"] as const).map((p, i) => <option key={p} value={i + 1}>{PRIORITY_LABEL[p]}</option>)}
                </select>
              </ActionForm>
            </Panel>
          )}
          {canDecide && (
            <Panel title="Decision (Super Admin)">
              {t.kind === "access" && <p className="mb-3 text-xs text-muted-foreground">Approving gives this person the access at once (you can remove it later in Staff).</p>}
              <ActionForm action={decideInternalTicket} hidden={{ ticketId: t.id, decision: "approve" }} submitLabel="Approve" className="space-y-2">
                <input name="note" maxLength={1000} placeholder="Note (optional)" className={fieldClass} />
              </ActionForm>
              <hr className="my-4" />
              <ActionForm action={decideInternalTicket} hidden={{ ticketId: t.id, decision: "reject" }} submitLabel="Reject" variant="destructive" className="space-y-2">
                <input name="note" required maxLength={1000} placeholder="Reason (required)" className={fieldClass} data-testid="iticket-reject-note" />
              </ActionForm>
            </Panel>
          )}
        </div>
      </div>
    </>
  );
}
