import type { Metadata } from "next";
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
import type { ChatState } from "@/lib/tickets/chat";
import { TICKET_LABEL, TICKET_TOPIC, TICKET_VARIANT } from "@/lib/admin/support";
import { requirePermission } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/datetime";
import { REQUEST_LABEL, REQUEST_STATUS, TOPIC_LABEL } from "@/lib/requests/topics";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Ticket" };
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Bank = { bank_name?: string; account_holder?: string; account_number?: string; account_ending?: string } | null;
type AdminTicket = {
  ticket: {
    id: string; ticket_number: string; subject: string; details: string; category: string; status: string; level: number; source: "customer" | "courier" | "shop";
    user_id: string; order_id: string | null; order_number: string | null; assigned_to: string | null; rating: number | null; rating_comment: string | null;
    created_at: string; resolved_at: string | null; closed_at: string | null; level_changed_at: string | null;
    priority: number; impact: string; priority_set_by: string | null; waiting_since: string | null;
  };
  requester: { name: string | null; member_id: string | null; email: string | null; phone: string | null; is_owner: boolean | null };
  shop: { id: string; name: string } | null;
  assigned_name: string | null;
  messages: { id: number; from_staff: boolean; internal: boolean; body: string; created_at: string; author: string | null }[];
  request: { kind: string; status: string; details: Record<string, unknown>; current_bank: Bank; decided_by: string | null; decided_at: string | null; note: string | null; can_decide: boolean; needs: string } | null;
  can_write: boolean;
  staff: { id: string; name: string }[] | null;
};
const LEVEL_NAME: Record<number, string> = { 1: "L1 — first line", 2: "L2 — Engineering", 3: "L3 — Super Admin" };
const SOURCE: Record<string, string> = { customer: "Customer", courier: "Courier", shop: "Shop user" };
const NEEDS: Record<string, string> = { "finance.payouts": "the finance team (Shop & courier payments)", "partners.manage": "partner shops staff" };
const bankLine = (b: Bank) => (b ? `${b.bank_name ?? ""} · ${b.account_holder ?? ""} · ${b.account_number ?? `ending ${b.account_ending ?? ""}`}` : "none");

export default async function SupportTicketAdminPage({ params }: PageProps<"/admin/support/[id]">) {
  await requirePermission("support.view", "queue.level_one", "queue.level_two", "queue.level_three");
  const { id } = await params;
  if (!GUID.test(id)) notFound();
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_ticket", { p_ticket_id: id });
  if (error || !data) notFound();
  const { ticket: k, requester: who, shop, request: rq, messages, can_write: canWrite, staff } = data as unknown as AdminTicket;
  // Courier / shop tickets are one live chat with the requester.
  const isChat = k.source !== "customer";
  const chat = isChat ? ((await supabase.rpc("admin_ticket_chat", { p_ticket_id: id, p_after: 0 })).data as unknown as ChatState | null) : null;
  const d = rq?.details ?? {};
  const rs = rq ? REQUEST_STATUS[rq.status] : null;
  return (
    <>
      <Link href={`/admin/queues?level=${k.level}`} className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> Ticket queues</Link>
      <PageHeader title={`${k.ticket_number} · ${k.subject}`} description={`${TICKET_TOPIC[k.category] ?? TOPIC_LABEL[k.category] ?? k.category} · opened ${formatDateTime(k.created_at, "en")}`}
        actions={<div className="flex gap-2"><PriorityBadge priority={k.priority} long /><Badge variant="info" data-testid="ticket-level">{LEVEL_NAME[k.level]}</Badge><Badge variant={TICKET_VARIANT[k.status] ?? "secondary"} data-testid="ticket-status">{TICKET_LABEL[k.status] ?? k.status}</Badge></div>} />
      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <div className="space-y-4">
          <Panel title={k.source === "customer" ? "Customer's report" : `${SOURCE[k.source]}'s ticket`}>
            <p className="text-sm whitespace-pre-wrap">{k.details}</p>
          </Panel>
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
          {isChat && chat ? (
            <TicketChat ticketId={k.id} initial={chat} side="staff" poll={staffChatPoll} send={staffChatSend}
              placeholder={`Write to the ${SOURCE[k.source].toLowerCase()}… (they see it in their app within seconds)`}
              opening={{ body: k.details, at: k.created_at, author: `${who.name ?? SOURCE[k.source]}${shop ? ` (${shop.name})` : ""}` }} />
          ) : (
          <Panel title="Conversation">
            <ol className="space-y-3" data-testid="ticket-messages">
              {messages.length === 0 && <li className="text-sm text-muted-foreground">No messages yet.</li>}
              {messages.map((m) => (
                <li key={m.id} className={cn("rounded-lg border p-3 text-sm", m.internal ? "border-dashed bg-warning/10" : m.from_staff ? "bg-primary/5" : "bg-card")}>
                  <p className="mb-1 text-xs text-muted-foreground">
                    {m.from_staff ? (m.author ?? "Staff") : `${SOURCE[k.source]} (User ID ${who.member_id ?? "—"})`}
                    {m.internal && <Badge variant="warning" className="ml-2">Internal note</Badge>} · {formatDateTime(m.created_at, "en")}
                  </p>
                  <p className="whitespace-pre-wrap">{m.body}</p>
                </li>
              ))}
            </ol>
          </Panel>
          )}
          {canWrite ? (
            <>
              <Panel title={isChat ? "Status & assignee" : "Answer or update"}>
                <ActionForm action={updateTicket} hidden={{ ticketId: k.id }} submitLabel="Save" locked={false} resetOnSuccess className="space-y-3">
                  {!isChat && <>
                  <label className="block text-sm">Message
                    <textarea name="message" rows={4} maxLength={3000} placeholder={`Write to the ${SOURCE[k.source].toLowerCase()} (they see a red dot on their tickets)…`} className={`${fieldClass} mt-1 h-auto py-2`} />
                  </label>
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="internal" className="size-4 accent-[var(--primary)]" /> Internal note (only staff see it)</label>
                  </>}
                  <div className="flex flex-wrap gap-3">
                    <label className="text-sm">Status
                      <select name="status" defaultValue="" className={`${fieldClass} mt-1 block w-auto`}>
                        <option value="">{k.status === "open" || k.status === "in_progress" ? "Keep (a reply → waiting for them)" : "Keep as is"}</option>
                        {Object.entries(TICKET_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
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
              {k.status !== "closed" && (
                <Panel title="Move to another queue">
                  <MoveTicketForm ticketId={k.id} level={k.level} />
                </Panel>
              )}
            </>
          ) : <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground" data-testid="read-only">This ticket is in {LEVEL_NAME[k.level]}. Only people of that queue answer it.</p>}
        </div>
        <div className="space-y-4">
          <Panel title={SOURCE[k.source]}>
            <dl className="space-y-1 text-sm">
              <div>{k.source === "customer" ? <Link href={`/admin/customers/${k.user_id}`} className="font-medium text-primary hover:underline">{who.name || who.email}</Link> : <span className="font-medium">{who.name}</span>}</div>
              {shop && <div>Shop: <Link href={`/admin/partners/${shop.id}`} className="text-primary hover:underline">{shop.name}</Link>{who.is_owner ? " (owner)" : ""}</div>}
              <div className="break-all text-muted-foreground">{who.email}</div>
              {who.phone && <div className="text-muted-foreground">{who.phone}</div>}
              <div data-testid="ticket-user-id"><UserIdLink id={who.member_id} /></div>
              {who.member_id && <Link href={`/admin/activity?q=${who.member_id}`} className="text-xs text-primary hover:underline">Their activity</Link>}
            </dl>
          </Panel>
          <Panel title="Details">
            <dl className="space-y-1 text-sm">
              <div>Queue: {LEVEL_NAME[k.level]}{k.level_changed_at && <span className="block text-xs text-muted-foreground">moved {formatDateTime(k.level_changed_at, "en")}</span>}</div>
              <div>Topic: {TICKET_TOPIC[k.category] ?? TOPIC_LABEL[k.category] ?? k.category}</div>
              {k.order_number && <div>Order: {k.order_id ? <Link href={`/admin/orders/${k.order_id}`} className="text-primary hover:underline">{k.order_number}</Link> : k.order_number}</div>}
              <div>Assigned to: {k.assigned_to ? (data as unknown as AdminTicket).assigned_name ?? "staff" : "nobody"}</div>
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
