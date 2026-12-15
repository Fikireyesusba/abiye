import type { ReactNode } from "react";
import { PriorityBadge } from "@/components/tickets/priority-badge";

export type TemplateRow = { label: string; value: ReactNode; testId?: string };

/**
 * The ticket's template, the same on every side (customer, courier, shop, staff): number, priority, status, who it is
 * from (customer / courier / shop), topic, order, dates — then the title and description. The chat comes below it.
 */
export function TicketTemplate({
  number, priority, priorityText, status, rows, subject, description, labels,
}: {
  number: string;
  priority: number | null | undefined;
  priorityText?: string;
  status: ReactNode;
  rows: TemplateRow[];
  subject: string;
  description: string;
  labels?: { ticket?: string; priority?: string; status?: string; subject?: string; description?: string };
}) {
  const L = { ticket: "Ticket", priority: "Priority", status: "Status", subject: "Title", description: "Description", ...labels };
  return (
    <section className="overflow-hidden rounded-xl border bg-card text-sm" data-testid="ticket-template">
      <dl className="grid grid-cols-[minmax(7rem,auto)_1fr] gap-x-4 gap-y-2 p-4 sm:grid-cols-[minmax(7rem,auto)_1fr_minmax(7rem,auto)_1fr]">
        <dt className="text-muted-foreground">{L.ticket}</dt><dd className="font-mono font-medium" data-testid="template-number">{number}</dd>
        <dt className="text-muted-foreground">{L.priority}</dt>
        <dd data-testid="template-priority"><PriorityBadge priority={priority} long={!priorityText} />{priorityText && <span className="ml-2 text-xs text-muted-foreground">{priorityText}</span>}</dd>
        <dt className="text-muted-foreground">{L.status}</dt><dd>{status}</dd>
        {rows.map((r) => (
          <div key={r.label} className="contents">
            <dt className="text-muted-foreground">{r.label}</dt><dd className="min-w-0 break-words" data-testid={r.testId}>{r.value}</dd>
          </div>
        ))}
      </dl>
      <div className="space-y-1 border-t bg-muted/30 p-4">
        <p className="text-xs text-muted-foreground">{L.subject}</p>
        <p className="font-medium" data-testid="template-subject">{subject}</p>
        <p className="pt-2 text-xs text-muted-foreground">{L.description}</p>
        <p className="whitespace-pre-wrap" data-testid="template-description">{description}</p>
      </div>
    </section>
  );
}
