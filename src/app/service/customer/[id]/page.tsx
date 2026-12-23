import type { Metadata } from "next";
import { signChatImages } from "@/lib/tickets/images";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { ActionForm } from "@/components/admin/action-form";
import { PageHeader, Panel, fieldClass } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { UserIdLink } from "@/components/admin/user-id";
import { decideTicketRequest } from "@/lib/admin/request-actions";
import { setTicketPriority, staffChatPoll, staffChatSend, updateTicket } from "@/lib/admin/support-actions";
import { MoveTicketForm } from "@/components/admin/move-ticket-form";
import { PRIORITY_TEXT, PriorityBadge } from "@/components/tickets/priority-badge";
import { IMPACT_LABEL, type Impact } from "@/lib/tickets/priority";
import { TicketChat } from "@/components/tickets/ticket-chat";
import { TicketNotes } from "@/components/tickets/ticket-notes";
import { TicketTemplate } from "@/components/tickets/ticket-template";
import type { ChatState } from "@/lib/tickets/chat";
import { TICKET_LABEL, TICKET_TOPIC, TICKET_VARIANT } from "@/lib/admin/support";
import { requirePermission } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/datetime";
import { REQUEST_LABEL, REQUEST_STATUS, TOPIC_LABEL } from "@/lib/requests/topics";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { QUEUE_NAME as LEVEL_NAME, queueHref } from "@/lib/tickets/queues";
import { RaiseIncidentPanel, RelatedLink, RequesterCard, ResolutionBox, ResolvePanel } from "@/components/service/record-panels";

export const metadata: Metadata = { title: "Ticket" };
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Bank = { bank_name?: string; account_holder?: string; account_number?: string; account_ending?: string } | null;
type AdminTicket = {
  ticket: {
    id: string; ticket_number: string; subject: string; details: string; category: string; status: string; level: number; source: "customer" | "courier" | "shop" | "system" | "visitor";
    user_id: string; order_id: string | null; order_number: string | null; assigned_to: string | null; rating: number | null; rating_comment: string | null;
    created_at: string; resolved_at: string | null; closed_at: string | null; level_changed_at: string | null;
    priority: number; impact: string; priority_set_by: string | null; waiting_since: string | null;
    legacy_number: string | null; resolution_code: string | null; resolution_notes: string | null; resolved_by: string | null; related_number: string | null;
  };
  requester: { name: string | null; member_id: string | null; email: string | null; phone: string | null; is_owner: boolean | null };
  shop: { id: string; name: string } | null;
  about: { profile_id?: string; name?: string; member_id?: string; role?: string; shop_id?: string; shop?: string } | null;
  assigned_name: string | null;
  messages: { id: number; from_staff: boolean; internal: boolean; body: string; created_at: string; author: string | null }[];
  request: { kind: string; status: string; details: Record<string, unknown>; current_bank: Bank; decided_by: string | null; decided_at: string | null; note: string | null; can_decide: boolean; needs: string } | null;
  can_write: boolean;
  staff: { id: string; name: string }[] | null;
};
const SOURCE: Record<string, string> = { customer: "Customer", courier: "Courier", shop: "Shop user", system: "About", visitor: "Visitor (not signed in)" };
const NEEDS: Record<string, string> = { "finance.payouts": "the finance team (Users → Payouts due)", "partners.manage": "partner shops staff" };
const bankLine = (b: Bank) => (b ? `${b.bank_name ?? ""} · ${b.account_holder ?? ""} · ${b.account_number ?? `ending ${b.account_ending ?? ""}`}` : "none");

export default async function SupportTicketAdminPage({ params }: PageProps<"/service/customer/[id]">) {
  const ctx = await requirePermission("support.view", "queue.level_one", "queue.level_two", "queue.level_three", "queue.hr", "queue.finance");
  const { id } = await params;
  if (!GUID.test(id)) notFound();
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_ticket", { p_ticket_id: id });
  if (error || !data) notFound();
  const { ticket: k, requester: who, shop, request: rq, can_write: canWrite, staff, about } = data as unknown as AdminTicket;
  const system = k.source === "system";
  // Automatic (HR) tickets: who / which shop the expiring document belongs to, with a link to their documents.
  const aboutLine = about ? (
    <span data-testid="ticket-about">
      {about.profile_id ? <Link href={`/admin/staff/${about.profile_id}`} className="font-medium text-primary hover:underline">{about.name}</Link> : null}
      {about.shop_id ? <>{about.profile_id ? " · " : ""}<Link href={`/admin/partners/${about.shop_id}?tab=documents`} className="font-medium text-primary hover:underline">{about.shop}</Link></> : null}
      {about.member_id && <span className="ml-1"><UserIdLink id={about.member_id} /></span>}
    </span>
  ) : <span className="text-muted-foreground">—</span>;
  // Every ticket (customer, courier, shop) is one live chat with the requester, below the ticket template.
  const chat = await signChatImages((await supabase.rpc("admin_ticket_chat", { p_ticket_id: id, p_after: 0 })).data as unknown as ChatState | null);
  const topic = TICKET_TOPIC[k.category] ?? TOPIC_LABEL[k.category] ?? k.category;
  const d = rq?.details ?? {};
  const rs = rq ? REQUEST_STATUS[rq.status] : null;
  return (
    <>
      <Link href={queueHref(k.level)} className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> {LEVEL_NAME[k.level]}</Link>
      <PageHeader title={`${k.ticket_number} · ${k.subject}`} description={`Request (${SOURCE[k.source] ?? k.source}) · ${TICKET_TOPIC[k.category] ?? TOPIC_LABEL[k.category] ?? k.category} · opened ${formatDateTime(k.created_at, "en")}${k.legacy_number ? ` · was ${k.legacy_number}` : ""}`}
        actions={<div className="flex gap-2"><PriorityBadge priority={k.priority} long /><Badge variant="info" data-testid="ticket-level">{LEVEL_NAME[k.level]}</Badge><Badge variant={TICKET_VARIANT[k.status] ?? "secondary"} data-testid="ticket-status">{TICKET_LABEL[k.status] ?? k.status}</Badge></div>} />
      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <div className="space-y-4">
          <TicketTemplate number={k.ticket_number} priority={k.priority} subject={k.subject} description={k.details}
            priorityText={`${PRIORITY_TEXT[k.priority] ?? ""} — ${k.priority_set_by ? "set by staff" : `automatic (${IMPACT_LABEL[k.impact as Impact] ?? k.impact})`}`}
            status={<Badge variant={TICKET_VARIANT[k.status] ?? "secondary"}>{TICKET_LABEL[k.status] ?? k.status}</Badge>}
            rows={[
              system ? { label: "About", testId: "template-requester", value: aboutLine } : { label: SOURCE[k.source], testId: "template-requester", value: <>
                {k.source === "customer" ? <Link href={`/admin/customers/${k.user_id}`} className="font-medium text-primary hover:underline">{who.name || who.email}</Link> : <span className="font-medium">{who.name}</span>}
                {shop && <> · <Link href={`/admin/partners/${shop.id}`} className="text-primary hover:underline">{shop.name}</Link>{who.is_owner ? " (owner)" : ""}</>}
                <span className="ml-1"><UserIdLink id={who.member_id} /></span>
              </> },
              { label: "Affected service / topic", value: rq ? `${topic} — ${REQUEST_LABEL[rq.kind] ?? rq.kind}` : topic, testId: "template-topic" },
              ...(k.order_number ? [{ label: "Order", value: k.order_id ? <Link href={`/admin/orders/${k.order_id}`} className="text-primary hover:underline">{k.order_number}</Link> : k.order_number }] : []),
              { label: "Queue", value: LEVEL_NAME[k.level] },
              { label: "Assigned to", value: k.assigned_to ? (data as unknown as AdminTicket).assigned_name ?? "staff" : "nobody" },
              { label: "Opened", value: formatDateTime(k.created_at, "en") },
            ]} />
          {rq && rs && (
            <Panel title={REQUEST_LABEL[rq.kind] ?? "Request"} actions={<Badge variant={rs.variant} data-testid="request-status">{rs.label}</Badge>}>
              <div className="space-y-3 text-sm" data-testid="ticket-request" data-kind={rq.kind}>
                {rq.kind === "bank_change" && (
                  <dl className="grid gap-1 rounded-lg border bg-muted/30 p-3 sm:grid-cols-[8rem_1fr]" data-testid="bank-compare">
                    <dt className="text-muted-foreground">Now</dt><dd className="font-mono">{rq.can_decide || rq.current_bank ? bankLine(rq.current_bank) : "shown to finance only"}</dd>
                    <dt className="text-muted-foreground">New</dt><dd className="font-mono font-medium">{bankLine(d as Bank)}</dd>
                  </dl>
                )}
                {rq.kind === "new_agent" && (
                  <dl className="grid gap-1 rounded-lg border bg-muted/30 p-3 sm:grid-cols-[8rem_1fr]">
                    <dt className="text-muted-foreground">Name</dt><dd>{String(d.first_name)} {String(d.last_name)}</dd>
                    <dt className="text-muted-foreground">Phone</dt><dd>{String(d.phone)}</dd>
                    <dt className="text-muted-foreground">Email</dt><dd>{String(d.email)}</dd>
                    <dt className="text-muted-foreground">Products</dt><dd>{d.can_manage_products ? "May add and edit products" : "Stock and orders only"}</dd>
                    <dt className="text-muted-foreground">Licence</dt><dd>Every user after the first one is a paid licence (Billing).</dd>
                  </dl>
                )}
                {rq.kind === "product_access" && <p>Let <span className="font-medium">{String(d.name ?? "the agent")}</span> add and edit products for {shop?.name}.</p>}
                {rq.status !== "pending" ? (
                  <p className="rounded-md bg-muted/50 p-2 text-xs">{rq.decided_by ?? "—"}{rq.decided_at ? `, ${formatDateTime(rq.decided_at, "en")}` : ""}{rq.note ? `: ${rq.note}` : ""}</p>
                ) : rq.can_decide ? (
                  <div className="space-y-2 border-t pt-3">
                    <ActionForm action={decideTicketRequest} hidden={{ id: k.id, kind: rq.kind, decision: "approve" }} locked={false} keepSuccess={rq.kind === "new_agent"}
                      submitLabel={rq.kind === "bank_change" ? "Approve — use the new account" : rq.kind === "new_agent" ? "Approve — create the account" : "Approve"}
                      confirm={rq.kind === "bank_change" ? "Use the new bank account for all next payments? Check it with them first." : undefined}
                      className="space-y-2" size="sm">
                      <textarea name="note" maxLength={1000} rows={2} placeholder="Note for them (optional)" className={fieldClass} />
                    </ActionForm>
                    <details>
                      <summary className="cursor-pointer text-xs text-muted-foreground">Reject…</summary>
                      <ActionForm action={decideTicketRequest} hidden={{ id: k.id, kind: rq.kind, decision: "reject" }} locked={false} submitLabel="Reject" variant="destructive" size="sm" className="mt-2 space-y-2">
                        <textarea name="note" required minLength={3} maxLength={1000} rows={2} placeholder="Why (they see it)" className={fieldClass} />
                      </ActionForm>
                    </details>
                  </div>
                ) : (
                  <p className="rounded-md border border-dashed p-2 text-xs text-muted-foreground" data-testid="request-needs">Only {NEEDS[rq.needs] ?? rq.needs} can approve this. Check it with them and keep the ticket updated.</p>
                )}
              </div>
            </Panel>
          )}
          {/* 0182: the chat holds only the conversation with the requester; internal notes are a separate list. */}
          {chat && !system && k.source !== "visitor" && (
            <TicketChat ticketId={k.id} initial={chat} side="staff" requesterOnly poll={staffChatPoll} send={staffChatSend}
              placeholder={`Write to the ${SOURCE[k.source].toLowerCase()}… (they see it within seconds, with a red dot)`} />
          )}
          {chat && (
            <TicketNotes ticketId={k.id} initial={chat} canWrite={canWrite && k.status !== "closed"} poll={staffChatPoll} send={staffChatSend} everything={system || k.source === "visitor"}
              hint={k.source === "visitor" ? "The visitor has no account and never sees notes — call or email them, then note it here." : undefined} />
          )}
          {canWrite ? (
            <>
              {!k.assigned_to && (k.status === "open" || k.status === "in_progress") && (
                <Panel title="Waiting in the queue">
                  <p className="mb-2 text-xs text-muted-foreground">Tickets are never given out automatically — they stay in {LEVEL_NAME[k.level]} until someone takes them.</p>
                  <div data-testid="take-ticket">
                    <ActionForm action={updateTicket} hidden={{ ticketId: k.id, assignee: ctx.userId }} submitLabel="Take this ticket" locked={false} size="sm" className="space-y-0" />
                  </div>
                </Panel>
              )}
              <Panel title="Status & assignee">
                <ActionForm action={updateTicket} hidden={{ ticketId: k.id }} submitLabel="Save" locked={false} resetOnSuccess className="space-y-3">
                  <div className="flex flex-wrap gap-3">
                    <label className="text-sm">Status
                      <select name="status" defaultValue="" className={`${fieldClass} mt-1 block w-auto`}>
                        <option value="">{k.status === "open" || k.status === "in_progress" ? "Keep (a reply → waiting for them)" : "Keep as is"}</option>
                        {Object.entries(TICKET_LABEL).filter(([v]) => (v !== "resolved" && v !== "closed") || v === k.status).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                      </select>
                    </label>
                    <label className="text-sm">Assigned to
                      <select name="assignee" defaultValue="" className={`${fieldClass} mt-1 block w-auto`}>
                        <option value="">{k.assigned_to ? `Keep: ${data && (data as unknown as AdminTicket).assigned_name}` : "Nobody (keep)"}</option>
                        {(staff ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                        {k.assigned_to && <option value="none">Unassign</option>}
                      </select>
                    </label>
                  </div>
                </ActionForm>
              </Panel>
              <Panel title="Priority">
                <p className="mb-2 text-xs text-muted-foreground" data-testid="priority-source">
                  {k.priority_set_by ? "Set by staff." : `Automatic: ${IMPACT_LABEL[k.impact as Impact] ?? k.impact} + topic rule.`} P1 = cannot access / use, P2 = serious, P3 = something else, P4 = a question.
                </p>
                <ActionForm action={setTicketPriority} hidden={{ ticketId: k.id }} submitLabel="Change priority" locked={false} size="sm" className="flex flex-wrap items-end gap-2 space-y-0">
                  <select name="priority" defaultValue={String(k.priority)} className={`${fieldClass} block w-auto`} data-testid="priority-select">
                    {[1, 2, 3, 4].map((p) => <option key={p} value={p}>{PRIORITY_TEXT[p]}</option>)}
                  </select>
                </ActionForm>
              </Panel>
              {k.status !== "resolved" && k.status !== "closed" && <ResolvePanel source="customer" id={k.id} customer={k.source !== "system" && k.source !== "visitor"} />}
              {k.status !== "closed" && (
                <Panel title="Move to another queue">
                  <MoveTicketForm ticketId={k.id} level={k.level} />
                </Panel>
              )}
            </>
          ) : <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground" data-testid="read-only">Read only: this ticket is in {LEVEL_NAME[k.level]} and you are not a member of that queue. You can read it; only its members answer and change it.</p>}
        </div>
        <div className="space-y-4">
          <ResolutionBox code={k.resolution_code} notes={k.resolution_notes} by={null} at={k.resolved_at ?? k.closed_at} />
          <RelatedLink number={k.related_number} />
          {canWrite && !k.related_number && k.status !== "closed" && ctx.permissions.has("internal_tickets.create") && <RaiseIncidentPanel id={k.id} title={k.subject} />}
          {system ? (
            <Panel title="Automatic ticket">
              <p className="text-sm" data-testid="system-ticket-note">Opened by Abiye because a document expires. {aboutLine}</p>
            </Panel>
          ) : (
          <Panel title={SOURCE[k.source]}>
            <dl className="space-y-1 text-sm">
              <div>{k.source === "customer" ? <Link href={`/admin/customers/${k.user_id}`} className="font-medium text-primary hover:underline">{who.name || who.email}</Link> : <span className="font-medium">{who.name}</span>}</div>
              {shop && <div>Shop: <Link href={`/admin/partners/${shop.id}`} className="text-primary hover:underline">{shop.name}</Link>{who.is_owner ? " (owner)" : ""}</div>}
              {k.source === "visitor" && <p className="rounded-md bg-amber-500/10 p-2 text-xs" data-testid="visitor-ticket-note">Not signed in: they cannot read answers here. Contact them by the email or phone below, then resolve the ticket.</p>}
              <div className="break-all text-muted-foreground">{who.email}</div>
              {who.phone && <div className="text-muted-foreground">{who.phone}</div>}
              <div data-testid="ticket-user-id"><UserIdLink id={who.member_id} /></div>
              {who.member_id && <Link href={`/admin/activity?q=${who.member_id}`} className="text-xs text-primary hover:underline">Their activity</Link>}
            </dl>
          </Panel>
          )}
          {!system && <RequesterCard source="customer" id={k.id} />}
          <Panel title="Details">
            <dl className="space-y-1 text-sm">
              <div>Queue: {LEVEL_NAME[k.level]}{k.level_changed_at && <span className="block text-xs text-muted-foreground">moved {formatDateTime(k.level_changed_at, "en")}</span>}</div>
              {k.source === "customer" && <div>Rating: {k.rating ? <>{"★".repeat(k.rating)} ({k.rating}/5){k.rating_comment && <span className="block text-muted-foreground">“{k.rating_comment}”</span>}</> : "not rated"}</div>}
              {k.resolved_at && <div>Resolved: {formatDateTime(k.resolved_at, "en")}</div>}
              {k.closed_at && <div>Closed: {formatDateTime(k.closed_at, "en")}</div>}
            </dl>
          </Panel>
        </div>
      </div>
    </>
  );
}
