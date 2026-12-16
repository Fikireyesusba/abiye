import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { ActionForm } from "@/components/admin/action-form";
import { PageHeader, Table, Td } from "@/components/admin/ui";
import { UserIdLink } from "@/components/admin/user-id";
import { Badge } from "@/components/ui/badge";
import { requirePermission } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/datetime";
import { setQueueMember } from "@/lib/admin/queue-actions";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { QUEUE_LEVELS, QUEUE_SHORT } from "@/lib/tickets/queues";

export const metadata: Metadata = { title: "Queue members" };
const LEVEL = QUEUE_SHORT;

/** Super Admin (queue.manage): who receives L1 / L2 / L3 / HR / Finance tickets automatically, and who is available right now. */
export default async function QueueMembersPage() {
  await requirePermission("queue.manage");
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.rpc("admin_queue_members");
  const rows = data ?? [];
  const availableIn = (l: number) => rows.filter((r) => r.levels.includes(l) && r.available).length;
  return (
    <>
      <Link href="/admin/queues" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> Ticket queues</Link>
      <PageHeader title="Queue members"
        description="Only members of a queue receive its tickets. A member switches “Available for tickets” on in the top bar; each new L1–L3 ticket goes to the available member idle the longest. With nobody available, tickets wait in the queue. HR and Finance tickets are never given out automatically: they wait in their queue until a member takes them. People can only join a level they have the permission for (L1: support or queue L1; L2: queue L2; L3: queue L3; HR: queue HR; Finance: queue Finance — set under Permissions)." />
      <p className="mb-3 flex flex-wrap gap-2 text-sm" data-testid="queue-available-now">
        {QUEUE_LEVELS.map((l) => <Badge key={l} variant={availableIn(l) > 0 ? "success" : "secondary"}>{LEVEL[l]}: {availableIn(l)} available now</Badge>)}
      </p>
      <Table scroll head={["Person", "Queues", "Status", "Idle since", "Open tickets"]} empty="Nobody can work tickets yet. Give people a queue permission first (Permissions).">
        {rows.map((r) => {
          const idle = r.available ? (r.last_ticket_at && r.available_since && r.last_ticket_at > r.available_since ? r.last_ticket_at : r.available_since) : null;
          return (
            <tr key={r.profile_id} data-row data-testid="queue-member" data-person={r.user_id}>
              <Td><span className="font-medium">{r.full_name}</span><span className="block text-xs text-muted-foreground">{r.role_name}</span><UserIdLink id={r.user_id} /></Td>
              <Td>
                <div className="flex flex-wrap gap-2">
                  {QUEUE_LEVELS.map((l) => {
                    const member = r.levels.includes(l);
                    const allowed = r.allowed.includes(l);
                    if (!member && !allowed) return null;
                    return (
                      <ActionForm key={l} action={setQueueMember} hidden={{ profileId: r.profile_id, level: String(l), member: member ? "false" : "true" }} locked={false}
                        submitLabel={member ? `✓ ${LEVEL[l]} — remove` : `Add to ${LEVEL[l]}`} variant={member ? "secondary" : "outline"} size="sm" className="space-y-0" />
                    );
                  })}
                </div>
              </Td>
              <Td className="text-xs">
                {r.levels.length === 0 ? <span className="text-muted-foreground">not in a queue</span>
                  : r.available ? <Badge variant="info" data-testid="member-status">available</Badge>
                  : <Badge variant="secondary" data-testid="member-status">{r.on_duty ? "on duty, not available" : "off duty"}</Badge>}
              </Td>
              <Td className="text-xs whitespace-nowrap">{idle ? formatDateTime(idle, "en") : "—"}</Td>
              <Td className="text-xs">{r.open_tickets}</Td>
            </tr>
          );
        })}
      </Table>
    </>
  );
}
