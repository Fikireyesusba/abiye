import Link from "next/link";
import { ActionForm } from "@/components/admin/action-form";
import { Field, fieldClass } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { formatDateTime } from "@/lib/datetime";
import { TicketChat } from "@/components/tickets/ticket-chat";
import { TicketTemplate } from "@/components/tickets/ticket-template";
import { createPartnerTicket, partnerChatPoll, partnerChatSend, requestBankChange } from "@/lib/requests/actions";
import type { ChatState } from "@/lib/tickets/chat";
import { REQUEST_LABEL, REQUEST_STATUS, TICKET_STATUS, TOPIC_LABEL } from "@/lib/requests/topics";
import { IMPACTS, IMPACT_LABEL } from "@/lib/tickets/priority";
import { PRIORITY_TEXT, PriorityBadge } from "@/components/tickets/priority-badge";
import { getAppLang } from "@/lib/i18n/app-lang";
import { makeT } from "@/lib/i18n/app-text";

export type PartnerTicketRow = {
  id: string; number: string; category: string; subject: string; status: string; request_kind: string | null; request_status: string | null;
  created_at: string; last_message_at: string; by: string | null; mine: boolean; answered: boolean; unread?: number; priority?: number;
};

export type PartnerTicket = {
  id: string; number: string; category: string; subject: string; details: string; status: string; created_at: string; by: string | null; mine: boolean;
  priority?: number; impact?: string; source?: "courier" | "shop"; shop?: string | null;
  request: { kind: string; label: string; status: string; note: string | null; decided_at: string | null; details: Record<string, unknown> } | null;
  messages: { id: number; from_staff: boolean; body: string; created_at: string; author: string | null }[];
};

/** The ticket list (courier app and Business app). `base` is the app's tickets path. */
export async function PartnerTicketList({ tickets, base, showBy }: { tickets: PartnerTicketRow[]; base: string; showBy?: boolean }) {
  const lang = await getAppLang();
  const t = makeT(lang);
  if (!tickets.length) return <p className="rounded-xl border bg-card p-6 text-center text-sm text-muted-foreground" data-testid="requests-empty">{t("No tickets yet.")}</p>;
  return (
    <ul className="space-y-3" data-testid="requests">
      {tickets.map((k) => {
        const s = TICKET_STATUS[k.status] ?? TICKET_STATUS.open;
        const r = k.request_status ? REQUEST_STATUS[k.request_status] : null;
        return (
          <li key={k.id} data-testid="request" data-status={k.request_status ?? k.status}>
            <Link href={`${base}/${k.id}`} className="block space-y-1 rounded-xl border bg-card p-4 text-sm hover:bg-muted/40">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs">{k.number}</span>
                <span className="font-medium">{k.subject}</span>
                {(k.unread ?? 0) > 0 && <span className="rounded-full bg-destructive px-2 py-0.5 text-[11px] font-semibold text-white" data-testid="ticket-unread">{t("{n} new", { n: k.unread ?? 0 })}</span>}
                {k.priority && <PriorityBadge priority={k.priority} className="ml-auto" title={t(PRIORITY_TEXT[k.priority] ?? "")} />}
                <Badge variant={s.variant} className={k.priority ? undefined : "ml-auto"}>{t(s.label)}</Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                {t(k.request_kind ? REQUEST_LABEL[k.request_kind] : TOPIC_LABEL[k.category] ?? k.category)}
                {r && <> · <span data-testid="request-decision">{t(r.label)}</span></>}
                {" · "}{formatDateTime(k.last_message_at, lang)}{showBy && k.by ? ` · ${t("by {name}", { name: k.by })}` : ""}
              </p>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** New ticket on any topic. */
export async function NewTicketForm({ topics }: { topics: readonly string[] }) {
  const t = makeT(await getAppLang());
  return (
    <ActionForm action={createPartnerTicket} submitLabel="Send ticket to Abiye" locked={false} resetOnSuccess className="space-y-3">
      <Field label={t("Topic")}>
        <select name="category" required defaultValue="" className={fieldClass} data-testid="ticket-topic">
          <option value="" disabled>{t("Choose…")}</option>
          {topics.map((k) => <option key={k} value={k}>{t(TOPIC_LABEL[k] ?? k)}</option>)}
        </select>
      </Field>
      <Field label={t("Title")}><input name="subject" required minLength={3} maxLength={120} placeholder={t("In a few words")} className={fieldClass} data-testid="ticket-subject" /></Field>
      <Field label={t("Details")}><textarea name="details" required minLength={10} maxLength={3000} rows={4} placeholder={t("What happened? Order numbers, dates, amounts…")} className={fieldClass} data-testid="ticket-details" /></Field>
      <fieldset className="space-y-1.5" data-testid="impact">
        <legend className="text-sm font-medium">{t("How bad is it?")}</legend>
        {IMPACTS.map((k) => (
          <label key={k} className="flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm has-[:checked]:border-primary has-[:checked]:bg-primary/5">
            <input type="radio" name="impact" value={k} defaultChecked={k === "other"} /> {t(IMPACT_LABEL[k])}
          </label>
        ))}
      </fieldset>
    </ActionForm>
  );
}

/** One ticket: what was asked, the request's state, and ONE chat with the staff member handling it. */
export async function PartnerTicketView({ t, chat }: { t: PartnerTicket; chat: ChatState }) {
  const lang = await getAppLang();
  const tr = makeT(lang);
  const s = TICKET_STATUS[t.status] ?? TICKET_STATUS.open;
  const r = t.request ? REQUEST_STATUS[t.request.status] : null;
  const d = t.request?.details ?? {};
  return (
    <div className="space-y-4" data-testid="ticket">
      <h1 className="text-xl font-semibold">{t.subject}</h1>
      <TicketTemplate number={t.number} priority={t.priority} priorityText={lang === "am" ? tr(PRIORITY_TEXT[t.priority ?? 3] ?? "") : undefined} subject={t.subject} description={t.details}
        labels={{ ticket: tr("Ticket"), priority: tr("Priority"), status: tr("Status"), subject: tr("Title"), description: tr("Description") }}
        status={<Badge variant={s.variant} data-testid="ticket-status">{tr(s.label)}</Badge>}
        rows={[
          { label: tr(t.source === "shop" ? "Shop" : "Courier"), value: `${t.shop ? `${t.shop} · ` : ""}${t.mine ? tr("you") : t.by ?? "—"}`, testId: "template-requester" },
          { label: tr("Affected service / topic"), value: t.request ? `${tr(TOPIC_LABEL[t.category] ?? t.category)} — ${tr(t.request.label)}` : tr(TOPIC_LABEL[t.category] ?? t.category) },
          ...(t.impact ? [{ label: tr("How bad"), value: tr(IMPACT_LABEL[t.impact as keyof typeof IMPACT_LABEL] ?? t.impact) }] : []),
          { label: tr("Opened"), value: formatDateTime(t.created_at, lang) },
        ]} />
      {t.request && r && (
        <section className="space-y-1 rounded-xl border bg-card p-4 text-sm" data-testid="ticket-request" data-status={t.request.status}>
          <div className="flex items-center gap-2"><span className="font-medium">{tr(t.request.label)}</span><Badge variant={r.variant} className="ml-auto">{tr(r.label)}</Badge></div>
          {t.request.kind === "bank_change" && <p>{String(d.bank_name ?? "")} · {String(d.account_holder ?? "")} · {tr("account ending")} {String(d.account_ending ?? "")}</p>}
          {t.request.kind === "new_agent" && <p>{String(d.first_name ?? "")} {String(d.last_name ?? "")} · {String(d.phone ?? "")} · {String(d.email ?? "")}{d.can_manage_products ? ` · ${tr("may add products")}` : ""}</p>}
          {t.request.kind === "product_access" && <p>{String(d.name ?? tr("Agent"))} {tr("may add and edit products")}</p>}
        </section>
      )}
      <TicketChat ticketId={t.id} initial={chat} side="partner" poll={partnerChatPoll} send={partnerChatSend} placeholder={tr("Write to Abiye…")} />
    </div>
  );
}

/** A locked bank account: shows it, and a form to ask the finance office to change it (a ticket). */
export async function LockedBank({ bank, testId }: { bank: { bank_name: string; account_holder: string; account_ending: string }; testId: string }) {
  const t = makeT(await getAppLang());
  return (
    <div className="space-y-3" data-testid={testId}>
      <p className="text-sm">
        <span className="font-medium">{bank.bank_name}</span> · {bank.account_holder} · {t("account ending")} {bank.account_ending}
        <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">🔒 {t("Locked")}</span>
      </p>
      <p className="text-xs text-muted-foreground">{t("To keep your money safe, a saved bank account can only be changed by the Abiye finance office. Send a ticket with the new account; they check it (they may call you) before it is used.")}</p>
      <details>
        <summary className="cursor-pointer text-sm text-primary">{t("Request a bank account change")}</summary>
        <ActionForm action={requestBankChange} submitLabel="Send request to Abiye" locked={false} resetOnSuccess className="mt-3 space-y-3">
          <Field label={t("New bank")}><input name="bank_name" required maxLength={80} placeholder={t("e.g. Commercial Bank of Ethiopia")} className={fieldClass} /></Field>
          <Field label={t("Account name")}><input name="account_holder" required maxLength={120} className={fieldClass} /></Field>
          <Field label={t("New account number")}><input name="account_number" required maxLength={34} inputMode="numeric" autoComplete="off" className={fieldClass} /></Field>
          <Field label={t("Why are you changing it?")}><textarea name="reason" required minLength={5} maxLength={1000} rows={2} className={fieldClass} /></Field>
        </ActionForm>
      </details>
    </div>
  );
}
