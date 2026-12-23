import Link from "next/link";
import { Table, Td } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { formatDateTime } from "@/lib/datetime";
import { PHASE_LABEL, PRIORITY_NAME, REQUESTER_KIND, STATE_LABEL, STATE_VARIANT, TYPE_LABEL, recordHref, type ServiceRow } from "@/lib/service/service";

/** One table of service records (incidents, requests, changes), with the resolution target (SLA). */
export function RecordList({ rows, empty, showType = false, height }: { rows: ServiceRow[]; empty: string; showType?: boolean; height?: string }) {
  return (
    <Table scroll height={height} dates={false} empty={empty}
      head={["Number", ...(showType ? ["Type"] : []), "Short description", "Requester", "Priority", "State", "Group", "Assigned to", "Updated", "Due"]}>
      {rows.map((r) => (
        <tr key={`${r.source}-${r.id}`} data-row data-testid="service-row" data-number={r.number}>
          <Td><Link href={recordHref(r)} className="whitespace-nowrap font-mono font-medium text-primary hover:underline">{r.number}</Link>
            {r.legacy_number && <span className="block text-xs text-muted-foreground">was {r.legacy_number}</span>}</Td>
          {showType && <Td>{TYPE_LABEL[r.record_type]}</Td>}
          <Td className="max-w-80"><span className="line-clamp-2">{r.title}</span></Td>
          <Td>{r.requester}<span className="block text-xs text-muted-foreground">{REQUESTER_KIND[r.requester_kind] ?? r.requester_kind}</span></Td>
          <Td><Badge variant={r.priority <= 1 ? "destructive" : r.priority === 2 ? "warning" : "secondary"}>{PRIORITY_NAME[r.priority] ?? `P${r.priority}`}</Badge></Td>
          <Td><Badge variant={STATE_VARIANT[r.state] ?? "secondary"} data-testid="service-state">{STATE_LABEL[r.state] ?? r.state}</Badge>
            {r.phase && <span className="block text-xs text-muted-foreground">{PHASE_LABEL[r.phase] ?? r.phase}</span>}</Td>
          <Td>{r.group_name ?? "—"}</Td>
          <Td>{r.assignee ?? <span className="text-muted-foreground">Unassigned</span>}</Td>
          <Td className="whitespace-nowrap">{formatDateTime(r.updated_at)}</Td>
          <Td className="whitespace-nowrap">{["resolved", "closed", "approved", "rejected"].includes(r.state) ? "—"
            : <span className={r.breached ? "font-medium text-destructive" : ""} data-testid={r.breached ? "sla-breached" : undefined}>{r.breached ? "Overdue · " : ""}{formatDateTime(r.due_at)}</span>}</Td>
        </tr>
      ))}
    </Table>
  );
}
