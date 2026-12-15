import { ActionForm } from "@/components/admin/action-form";
import { Field, fieldClass } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { formatDateTime } from "@/lib/datetime";
import { askAbiye, requestBankChange } from "@/lib/requests/actions";

export type PartnerRequest = {
  id: string; number: string; kind: string; kind_label: string; details: Record<string, unknown>; message: string | null;
  status: "open" | "approved" | "rejected" | "closed"; decision_note: string | null; decided_at: string | null; created_at: string;
  by: string | null; mine: boolean;
};

const STATUS: Record<PartnerRequest["status"], { label: string; variant: "secondary" | "success" | "destructive" | "accent" }> = {
  open: { label: "Waiting for Abiye", variant: "secondary" },
  approved: { label: "Approved", variant: "success" },
  rejected: { label: "Not approved", variant: "destructive" },
  closed: { label: "Answered", variant: "accent" },
};

function detailLine(r: PartnerRequest): string | null {
  const d = r.details;
  if (r.kind === "bank_change") return `${String(d.bank_name ?? "")} · ${String(d.account_holder ?? "")} · account ending ${String(d.account_ending ?? "")}`;
  if (r.kind === "new_agent") return `${String(d.first_name ?? "")} ${String(d.last_name ?? "")} · ${String(d.phone ?? "")} · ${String(d.email ?? "")}${d.can_manage_products ? " · may add products" : ""}`;
  if (r.kind === "product_access") return `${String(d.name ?? "Agent")} may add and edit products`;
  return null;
}

/** The requests list (courier app and Business app). */
export function PartnerRequestList({ requests, showBy }: { requests: PartnerRequest[]; showBy?: boolean }) {
  if (!requests.length) return <p className="rounded-xl border bg-card p-6 text-center text-sm text-muted-foreground" data-testid="requests-empty">No requests yet.</p>;
  return (
    <ul className="space-y-3" data-testid="requests">
      {requests.map((r) => {
        const s = STATUS[r.status];
        const line = detailLine(r);
        return (
          <li key={r.id} className="space-y-1 rounded-xl border bg-card p-4 text-sm" data-testid="request" data-status={r.status}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs">{r.number}</span>
              <span className="font-medium">{r.kind_label}</span>
              <Badge variant={s.variant} className="ml-auto">{s.label}</Badge>
            </div>
            {line && <p>{line}</p>}
            {r.message && <p className="text-muted-foreground">“{r.message}”</p>}
            <p className="text-xs text-muted-foreground">Sent {formatDateTime(r.created_at, "en")}{showBy && r.by ? ` by ${r.by}` : ""}</p>
            {r.status !== "open" && (
              <p className="rounded-md bg-muted/50 p-2 text-xs" data-testid="request-answer">
                <span className="font-medium">Abiye{r.decided_at ? `, ${formatDateTime(r.decided_at, "en")}` : ""}:</span> {r.decision_note || s.label}
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** A locked bank account: shows it, and a form to ask the finance office to change it. */
export function LockedBank({ bank, testId }: { bank: { bank_name: string; account_holder: string; account_ending: string }; testId: string }) {
  return (
    <div className="space-y-3" data-testid={testId}>
      <p className="text-sm">
        <span className="font-medium">{bank.bank_name}</span> · {bank.account_holder} · account ending {bank.account_ending}
        <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">🔒 Locked</span>
      </p>
      <p className="text-xs text-muted-foreground">To keep your money safe, a saved bank account can only be changed by the Abiye finance office. Send a request with the new account; they check it (they may call you) before it is used.</p>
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

/** "Ask Abiye" — any question or problem. */
export function AskAbiyeForm() {
  return (
    <ActionForm action={askAbiye} submitLabel="Send to Abiye" locked={false} resetOnSuccess className="space-y-3" >
      <Field label="Your question or problem"><textarea name="message" required minLength={5} maxLength={1000} rows={3} className={fieldClass} data-testid="ask-message" /></Field>
    </ActionForm>
  );
}
