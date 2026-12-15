import Link from "next/link";
import { ActionForm } from "@/components/admin/action-form";
import { Field, fieldClass } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { formatDateTime } from "@/lib/datetime";
import { createPartnerTicket, replyPartnerTicket, requestBankChange } from "@/lib/requests/actions";
import { REQUEST_LABEL, REQUEST_STATUS, TICKET_STATUS, TOPIC_LABEL } from "@/lib/requests/topics";
import { cn } from "@/lib/utils";

export type PartnerTicketRow = {
  id: string; number: string; category: string; subject: string; status: string; request_kind: string | null; request_status: string | null;
  created_at: string; last_message_at: string; by: string | null; mine: boolean; answered: boolean;
};

export type PartnerTicket = {
  id: string; number: string; category: string; subject: string; details: string; status: string; created_at: string; by: string | null; mine: boolean;
  request: { kind: string; label: string; status: string; note: string | null; decided_at: string | null; details: Record<string, unknown> } | null;
  messages: { id: number; from_staff: boolean; body: string; created_at: string; author: string | null }[];
};

/** The ticket list (courier app and Business app). `base` is the app's tickets path. */
export function PartnerTicketList({ tickets, base, showBy }: { tickets: PartnerTicketRow[]; base: string; showBy?: boolean }) {
  if (!tickets.length) return <p className="rounded-xl border bg-card p-6 text-center text-sm text-muted-foreground" data-testid="requests-empty">No tickets yet.</p>;
  return (
    <ul className="space-y-3" data-testid="requests">
      {tickets.map((t) => {
        const s = TICKET_STATUS[t.status] ?? TICKET_STATUS.open;
        const r = t.request_status ? REQUEST_STATUS[t.request_status] : null;
        return (
          <li key={t.id} data-testid="request" data-status={t.request_status ?? t.status}>
            <Link href={`${base}/${t.id}`} className="block space-y-1 rounded-xl border bg-card p-4 text-sm hover:bg-muted/40">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs">{t.number}</span>
                <span className="font-medium">{t.subject}</span>
                <Badge variant={s.variant} className="ml-auto">{s.label}</Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                {t.request_kind ? REQUEST_LABEL[t.request_kind] : TOPIC_LABEL[t.category] ?? t.category}
                {r && <> · <span data-testid="request-decision">{r.label}</span></>}
                {" · "}{formatDateTime(t.last_message_at, "en")}{showBy && t.by ? ` · by ${t.by}` : ""}
              </p>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** New ticket on any topic. */
export function NewTicketForm({ topics }: { topics: readonly string[] }) {
  return (
    <ActionForm action={createPartnerTicket} submitLabel="Send ticket to Abiye" locked={false} resetOnSuccess className="space-y-3">
      <Field label="Topic">
        <select name="category" required defaultValue="" className={fieldClass} data-testid="ticket-topic">
          <option value="" disabled>Choose…</option>
          {topics.map((t) => <option key={t} value={t}>{TOPIC_LABEL[t] ?? t}</option>)}
        </select>
      </Field>
      <Field label="Title"><input name="subject" required minLength={3} maxLength={120} placeholder="In a few words" className={fieldClass} data-testid="ticket-subject" /></Field>
      <Field label="Details"><textarea name="details" required minLength={10} maxLength={3000} rows={4} placeholder="What happened? Order numbers, dates, amounts…" className={fieldClass} data-testid="ticket-details" /></Field>
    </ActionForm>
  );
}

/** One ticket: what was asked, the request's state and the conversation, plus a reply box. */
export function PartnerTicketView({ t }: { t: PartnerTicket }) {
  const s = TICKET_STATUS[t.status] ?? TICKET_STATUS.open;
  const r = t.request ? REQUEST_STATUS[t.request.status] : null;
  const d = t.request?.details ?? {};
  return (
    <div className="space-y-4" data-testid="ticket">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-xs">{t.number}</span>
          <Badge variant={s.variant} data-testid="ticket-status">{s.label}</Badge>
        </div>
        <h1 className="text-xl font-semibold">{t.subject}</h1>
        <p className="text-xs text-muted-foreground">{TOPIC_LABEL[t.category] ?? t.category} · opened {formatDateTime(t.created_at, "en")}{t.by ? ` by ${t.by}` : ""}</p>
      </div>
      {t.request && r && (
        <section className="space-y-1 rounded-xl border bg-card p-4 text-sm" data-testid="ticket-request" data-status={t.request.status}>
          <div className="flex items-center gap-2"><span className="font-medium">{t.request.label}</span><Badge variant={r.variant} className="ml-auto">{r.label}</Badge></div>
          {t.request.kind === "bank_change" && <p>{String(d.bank_name ?? "")} · {String(d.account_holder ?? "")} · account ending {String(d.account_ending ?? "")}</p>}
          {t.request.kind === "new_agent" && <p>{String(d.first_name ?? "")} {String(d.last_name ?? "")} · {String(d.phone ?? "")} · {String(d.email ?? "")}{d.can_manage_products ? " · may add products" : ""}</p>}
          {t.request.kind === "product_access" && <p>{String(d.name ?? "Agent")} may add and edit products</p>}
        </section>
      )}
      <ol className="space-y-3" data-testid="ticket-messages">
        <li className="rounded-lg border bg-card p-3 text-sm"><p className="whitespace-pre-wrap">{t.details}</p></li>
        {t.messages.map((m) => (
          <li key={m.id} className={cn("rounded-lg border p-3 text-sm", m.from_staff ? "bg-primary/5" : "bg-card")} data-testid={m.from_staff ? "staff-message" : "my-message"}>
            <p className="mb-1 text-xs text-muted-foreground">{m.from_staff ? "Abiye" : m.author ?? "You"} · {formatDateTime(m.created_at, "en")}</p>
            <p className="whitespace-pre-wrap">{m.body}</p>
          </li>
        ))}
      </ol>
      {t.status !== "closed" ? (
        <ActionForm action={replyPartnerTicket} hidden={{ ticketId: t.id }} submitLabel="Send message" locked={false} resetOnSuccess className="space-y-2">
          <textarea name="body" required maxLength={3000} rows={3} placeholder="Write to Abiye…" className={fieldClass} aria-label="Message" data-testid="ticket-reply" />
        </ActionForm>
      ) : <p className="text-sm text-muted-foreground">This ticket is closed. Open a new one if you still need help.</p>}
    </div>
  );
}

/** A locked bank account: shows it, and a form to ask the finance office to change it (a ticket). */
export function LockedBank({ bank, testId }: { bank: { bank_name: string; account_holder: string; account_ending: string }; testId: string }) {
  return (
    <div className="space-y-3" data-testid={testId}>
      <p className="text-sm">
        <span className="font-medium">{bank.bank_name}</span> · {bank.account_holder} · account ending {bank.account_ending}
        <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">🔒 Locked</span>
      </p>
      <p className="text-xs text-muted-foreground">To keep your money safe, a saved bank account can only be changed by the Abiye finance office. Send a ticket with the new account; they check it (they may call you) before it is used.</p>
      <details>
        <summary className="cursor-pointer text-sm text-primary">Request a bank account change</summary>
        <ActionForm action={requestBankChange} submitLabel="Send request to Abiye" locked={false} resetOnSuccess className="mt-3 space-y-3">
          <Field label="New bank"><input name="bank_name" required maxLength={80} placeholder="e.g. Commercial Bank of Ethiopia" className={fieldClass} /></Field>
          <Field label="Account name"><input name="account_holder" required maxLength={120} className={fieldClass} /></Field>
          <Field label="New account number"><input name="account_number" required maxLength={34} inputMode="numeric" autoComplete="off" className={fieldClass} /></Field>
          <Field label="Why are you changing it?"><textarea name="reason" required minLength={5} maxLength={1000} rows={2} className={fieldClass} /></Field>
        </ActionForm>
      </details>
    </div>
  );
}
