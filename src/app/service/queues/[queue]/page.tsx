import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { PageHeader, SubTabs, Table, Td, fieldClass } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { PriorityBadge } from "@/components/tickets/priority-badge";
import { UserIdLink } from "@/components/admin/user-id";
import { Button } from "@/components/ui/button";
import { requirePermission } from "@/lib/auth/guards";
import { first } from "@/lib/catalog/search";
import { formatDateTime } from "@/lib/datetime";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { TICKET_LABEL, TICKET_VARIANT } from "@/lib/admin/support";
import { REQUEST_LABEL, REQUEST_STATUS, TOPIC_LABEL } from "@/lib/requests/topics";
import { ActionForm } from "@/components/admin/action-form";
import { updateTicket } from "@/lib/admin/support-actions";
import { levelFromSlug, queueHref } from "@/lib/tickets/queues";

export const metadata: Metadata = { title: "Ticket queues" };

const LEVELS = [
  { key: "1", label: "L1 — first line", about: "Every new ticket from customers, couriers and shops starts here. Answer it, or move it to L2 (Engineering) when it needs a fix." },
  { key: "2", label: "L2 — Engineering", about: "Tickets L1 moved here: bugs, app or data problems. Fix and answer, move to L3 (Super Admin) for a decision, or back to L1." },
  { key: "3", label: "L3 — Super Admin", about: "Tickets that need a Super Admin decision. Answer them or send them back to L2 / L1." },
  { key: "4", label: "HR", about: "Staff, courier and shop identity matters. Abiye opens a ticket here automatically when an ID, licence or document expires within 30 days (or has expired); it resolves itself once the new expiry date is saved." },
  { key: "5", label: "Finance", about: "Payments, payouts, bank details and billing questions moved here from the other queues." },
] as const;
const SOURCE: Record<string, string> = { customer: "Customer", courier: "Courier", shop: "Shop", system: "Automatic", visitor: "Visitor (not signed in)" };

/**
 * One ticket queue (0182: every queue has its own entry in the side menu). Everyone in customer service reads every
 * queue; members of the queue take and work its tickets. Nothing is handed out automatically.
 */
export default async function TicketQueuePage({ params, searchParams }: PageProps<"/service/queues/[queue]">) {
  const ctx = await requirePermission("support.view", "support.manage", "queue.level_one", "queue.level_two", "queue.level_three", "queue.hr", "queue.finance", "queue.manage");
  const canSee = ["support.view", "support.manage", "queue.level_one", "queue.level_two", "queue.level_three", "queue.hr", "queue.finance"].some((p) => ctx.permissions.has(p as never));
  if (!canSee) redirect("/service/queues/members");
  const slug = (await params).queue;
  const level = levelFromSlug(slug);
  if (!level) notFound();
  const sp = await searchParams;
  const q = (first(sp.q) ?? "").trim().slice(0, 60);
  const supabase = await createSupabaseServerClient();
  await supabase.rpc("close_stale_tickets");
  const [{ data: mine }] = await Promise.all([supabase.rpc("my_ticket_queue")]);
  const memberOf = (((mine as { levels?: number[] } | null)?.levels) ?? []).map(Number);
  // Same rule as the database (0182): the queue's permission + membership (Super Admins always).
  const member = ctx.role === "super_admin" || memberOf.includes(level);
  const st = first(sp.state);
  const state = st === "done" || st === "mine" || st === "waiting" ? st : "active";
  const { data: rows } = await supabase.rpc("admin_ticket_queue", { p_level: level, p_state: state, p_search: q || undefined });
  const L = LEVELS.find((l) => l.key === String(level))!;
  const base = queueHref(level);
  return (
    <>
      <PageHeader title={L.label}
        actions={ctx.permissions.has("queue.manage") ? (
          <div className="flex gap-2">
            <Button asChild variant="outline"><Link href="/service/queues/priorities" data-testid="priority-rules-link">Priority rules</Link></Button>
            <Button asChild variant="outline"><Link href="/service/queues/members" data-testid="queue-members-link">Queue members</Link></Button>
          </div>
        ) : undefined} />
      <p className="mb-3 text-sm text-muted-foreground" data-testid="queue-about">{L.about}</p>
      <p data-testid="queue-membership" data-member={member ? "yes" : "no"}
        className={`mb-4 rounded-xl border p-3 text-sm ${member ? "border-primary/30 bg-primary/5" : "border-dashed bg-muted/40 text-muted-foreground"}`}>
        {member ? "You are a member of this queue: take a ticket to work on it. Tickets are never handed out automatically."
          : "Read only: you are not a member of this queue. You can open and read its tickets, but only its members answer and change them."}
      </p>
      <SubTabs base={base} param="state" tabs={[{ key: "active", label: "All open" }, { key: "waiting", label: "Waiting to be taken" }, { key: "mine", label: "Taken by me" }, { key: "done", label: "Resolved & closed" }]} active={state} keep={{ q: q || undefined }} />
      <form method="get" className="mb-4 flex flex-wrap items-end gap-2">
        <input type="hidden" name="state" value={state} />
        <label className="text-sm">Search<input name="q" defaultValue={q} placeholder="Ticket, User ID, name, shop, title" maxLength={60} className={`${fieldClass} mt-1 block w-64`} /></label>
        <Button type="submit" variant="outline">Show</Button>
        {q && <Button asChild variant="ghost"><Link href={`${base}?state=${state}`}>Clear</Link></Button>}
      </form>
      <Table scroll head={["Priority", "Ticket", "From", "Topic / request", "Status", "Assigned", "Last message", ...(member ? [""] : [])]} empty="No tickets in this queue.">
        {(rows ?? []).map((r) => (
          <tr key={r.id} data-row data-testid="queue-ticket" data-source={r.source} data-priority={r.priority}>
            <Td><PriorityBadge priority={r.priority} /></Td>
            <Td>
              <Link href={`/service/customer/${r.id}`} className="font-medium text-primary hover:underline">{r.ticket_number}</Link>
              <span className="block max-w-xs truncate text-xs">{r.subject}</span>
            </Td>
            <Td className="text-xs">
              <Badge variant="outline">{SOURCE[r.source] ?? r.source}{r.shop ? `: ${r.shop}` : ""}</Badge>
              <span className="mt-1 block">{r.requester ?? "—"}</span><UserIdLink id={r.member_id} />
            </Td>
            <Td className="text-xs">
              {r.request_kind ? <>{REQUEST_LABEL[r.request_kind]} <Badge variant={REQUEST_STATUS[r.request_status ?? "pending"]?.variant ?? "secondary"}>{REQUEST_STATUS[r.request_status ?? "pending"]?.label}</Badge></>
                : TOPIC_LABEL[r.category] ?? r.category}
            </Td>
            <Td><Badge variant={TICKET_VARIANT[r.status] ?? "secondary"}>{TICKET_LABEL[r.status] ?? r.status}</Badge></Td>
            <Td className="text-xs">{r.assigned_name ?? "—"}</Td>
            <Td className="text-xs whitespace-nowrap">{formatDateTime(r.last_message_at, "en")}{r.level_changed_at && <span className="block text-muted-foreground">moved {formatDateTime(r.level_changed_at, "en")}</span>}</Td>
            {member && (
              <Td>
                {!r.assigned_name && (r.status === "open" || r.status === "in_progress") && (
                  <div data-testid="queue-take">
                    <ActionForm action={updateTicket} hidden={{ ticketId: r.id, assignee: ctx.userId }} submitLabel="Take" locked={false} size="sm" className="space-y-0" />
                  </div>
                )}
              </Td>
            )}
          </tr>
        ))}
      </Table>
    </>
  );
}
