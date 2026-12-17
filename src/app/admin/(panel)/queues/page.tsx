import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader, SubTabs, Table, Td, fieldClass, pickTab } from "@/components/admin/ui";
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

export const metadata: Metadata = { title: "Ticket queues" };

const LEVELS = [
  { key: "1", label: "L1 — first line", about: "Every new ticket from customers, couriers and shops starts here. Answer it, or move it to L2 (Engineering) when it needs a fix." },
  { key: "2", label: "L2 — Engineering", about: "Tickets L1 moved here: bugs, app or data problems. Fix and answer, move to L3 (Super Admin) for a decision, or back to L1." },
  { key: "3", label: "L3 — Super Admin", about: "Tickets that need a Super Admin decision. Answer them or send them back to L2 / L1." },
  { key: "4", label: "HR", about: "Staff, courier and shop identity matters. Abiye opens a ticket here automatically when an ID, licence or document expires within 30 days (or has expired); it resolves itself once the new expiry date is saved." },
  { key: "5", label: "Finance", about: "Payments, payouts, bank details and billing questions moved here from the other queues." },
] as const;
const SOURCE: Record<string, string> = { customer: "Customer", courier: "Courier", shop: "Shop", system: "Automatic", visitor: "Visitor (not signed in)" };

export default async function TicketQueuesPage({ searchParams }: PageProps<"/admin/queues">) {
  const ctx = await requirePermission("support.view", "queue.level_one", "queue.level_two", "queue.level_three", "queue.hr", "queue.finance", "queue.manage");
  const canSee = ["support.view", "queue.level_one", "queue.level_two", "queue.level_three", "queue.hr", "queue.finance"].some((p) => ctx.permissions.has(p as never));
  if (!canSee) redirect("/admin/queues/members");
  const sp = await searchParams;
  const q = (first(sp.q) ?? "").trim().slice(0, 60);
  const supabase = await createSupabaseServerClient();
  await supabase.rpc("close_stale_tickets");
  const { data: counts } = await supabase.rpc("admin_ticket_counts");
  const c = (counts ?? {}) as Record<string, number | null>;
  // Same rule as the database: support / L1 / L3 people see every level; Engineering (L2) sees L2 and L3.
  const seeAll = ctx.permissions.has("support.view") || ctx.permissions.has("queue.level_one") || ctx.permissions.has("queue.level_three");
  // HR / Finance: only their own permission.
  const levels = LEVELS.filter((l) => l.key === "4" ? ctx.permissions.has("queue.hr") : l.key === "5" ? ctx.permissions.has("queue.finance")
    : seeAll || (l.key !== "1" && ctx.permissions.has("queue.level_two")));
  const tabs = levels.map((l) => ({ key: l.key, label: l.label, count: c[`l${l.key}`] ?? undefined, alert: true }));
  const level = pickTab(tabs, sp.level);
  const st = first(sp.state);
  const state = st === "done" || st === "mine" || st === "waiting" ? st : "active";
  const { data: rows } = await supabase.rpc("admin_ticket_queue", { p_level: Number(level), p_state: state, p_search: q || undefined });
  const L = LEVELS.find((l) => l.key === level)!;
  return (
    <>
      <PageHeader title="Ticket queues" description="One place for every ticket: customer support, courier and shop requests. Highest priority first (P1 = cannot access, P4 = a question). L1–L3: new tickets go to the queue member who is available and idle the longest; with nobody available they wait here. HR and Finance tickets always wait here until a member takes them."
        actions={ctx.permissions.has("queue.manage") ? (
          <div className="flex gap-2">
            <Button asChild variant="outline"><Link href="/admin/queues/priorities" data-testid="priority-rules-link">Priority rules</Link></Button>
            <Button asChild variant="outline"><Link href="/admin/queues/members" data-testid="queue-members-link">Queue members</Link></Button>
          </div>
        ) : undefined} />
      <SubTabs base="/admin/queues" param="level" tabs={tabs} active={level} keep={{ state, q: q || undefined }} />
      <p className="mb-3 text-sm text-muted-foreground" data-testid="queue-about">{L.about}</p>
      <SubTabs base="/admin/queues" param="state" level={2} tabs={[{ key: "active", label: "All open" }, { key: "mine", label: "Assigned to me" }, { key: "waiting", label: "Waiting for an agent" }, { key: "done", label: "Resolved & closed" }]} active={state} keep={{ level, q: q || undefined }} />
      <form method="get" className="mb-4 flex flex-wrap items-end gap-2">
        <input type="hidden" name="level" value={level} /><input type="hidden" name="state" value={state} />
        <label className="text-sm">Search<input name="q" defaultValue={q} placeholder="Ticket, User ID, name, shop, title" maxLength={60} className={`${fieldClass} mt-1 block w-64`} /></label>
        <Button type="submit" variant="outline">Show</Button>
        {q && <Button asChild variant="ghost"><Link href={`/admin/queues?level=${level}&state=${state}`}>Clear</Link></Button>}
      </form>
      <Table scroll head={["Priority", "Ticket", "From", "Topic / request", "Status", "Assigned", "Last message"]} empty="No tickets in this queue.">
        {(rows ?? []).map((r) => (
          <tr key={r.id} data-row data-testid="queue-ticket" data-source={r.source} data-priority={r.priority}>
            <Td><PriorityBadge priority={r.priority} /></Td>
            <Td>
              <Link href={`/admin/support/${r.id}`} className="font-medium text-primary hover:underline">{r.ticket_number}</Link>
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
          </tr>
        ))}
      </Table>
    </>
  );
}
