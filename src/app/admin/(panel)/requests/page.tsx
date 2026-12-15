import type { Metadata } from "next";
import { ActionForm } from "@/components/admin/action-form";
import { PageHeader, SubTabs, fieldClass, pickTab } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { decidePartnerRequest } from "@/lib/admin/request-actions";
import { requirePermission } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/datetime";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Courier & shop requests" };

type Bank = { bank_name: string; account_holder: string; account_number: string; updated_at?: string } | null;
type Req = {
  id: string; number: string; party: "courier" | "shop"; kind: "bank_change" | "new_agent" | "product_access" | "other"; kind_label: string;
  details: Record<string, string | boolean | null>; message: string | null; status: string; decision_note: string | null;
  decided_at: string | null; decided_by: string | null; created_at: string;
  requester: string | null; requester_id: string | null; requester_phone: string | null; shop: string | null; current_bank: Bank;
};

const TABS = [{ key: "open", label: "Waiting" }, { key: "done", label: "Answered" }] as const;
const STATUS: Record<string, { label: string; variant: "secondary" | "success" | "destructive" | "accent" }> = {
  open: { label: "Waiting", variant: "secondary" }, approved: { label: "Approved", variant: "success" },
  rejected: { label: "Not approved", variant: "destructive" }, closed: { label: "Answered", variant: "accent" },
};
const bankLine = (b: Bank) => (b ? `${b.bank_name} · ${b.account_holder} · ${b.account_number}` : "none");

/** Requests from couriers and partner shops: bank account changes, new shop agents, product rights, questions. */
export default async function RequestsPage({ searchParams }: PageProps<"/admin/requests">) {
  await requirePermission("finance.payouts", "partners.manage", "couriers.manage");
  const tab = pickTab(TABS, (await searchParams).tab);
  const { data } = await (await createSupabaseServerClient()).rpc("admin_partner_requests", { p_open: tab === "open" });
  const list = (data ?? []) as unknown as Req[];
  return (
    <>
      <PageHeader title="Courier & shop requests"
        description="Couriers and shops cannot change a saved bank account or add shop agents themselves — they ask here. Check each request (call them on the number on file if anything is unusual), then approve or reject it. They see your answer in their app." />
      <SubTabs base="/admin/requests" tabs={TABS} active={tab} />
      {list.length === 0 ? (
        <p className="rounded-xl border bg-card p-6 text-center text-sm text-muted-foreground" data-testid="requests-empty">{tab === "open" ? "No requests waiting." : "Nothing answered yet."}</p>
      ) : (
        <ul className="space-y-4" data-testid="admin-requests">
          {list.map((r) => {
            const d = r.details;
            const st = STATUS[r.status] ?? STATUS.open;
            return (
              <li key={r.id} className="space-y-3 rounded-xl border bg-card p-4 text-sm" data-testid="admin-request" data-kind={r.kind}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs">{r.number}</span>
                  <span className="font-medium">{r.kind_label}</span>
                  <Badge variant="outline">{r.party === "courier" ? "Courier" : `Shop: ${r.shop ?? ""}`}</Badge>
                  <Badge variant={st.variant} className="ml-auto">{st.label}</Badge>
                </div>
                <p className="text-xs text-muted-foreground">
                  From {r.requester ?? "—"} (User ID <span className="font-mono">{r.requester_id}</span>{r.requester_phone ? `, ${r.requester_phone}` : ""}) · {formatDateTime(r.created_at, "en")}
                </p>
                {r.kind === "bank_change" && (
                  <dl className="grid gap-1 rounded-lg border bg-muted/30 p-3 sm:grid-cols-[8rem_1fr]" data-testid="bank-compare">
                    <dt className="text-muted-foreground">Now</dt><dd className="font-mono">{bankLine(r.current_bank)}</dd>
                    <dt className="text-muted-foreground">New</dt><dd className="font-mono font-medium">{bankLine(d as unknown as Bank)}</dd>
                  </dl>
                )}
                {r.kind === "new_agent" && (
                  <dl className="grid gap-1 rounded-lg border bg-muted/30 p-3 sm:grid-cols-[8rem_1fr]">
                    <dt className="text-muted-foreground">Name</dt><dd>{String(d.first_name)} {String(d.last_name)}</dd>
                    <dt className="text-muted-foreground">Phone</dt><dd>{String(d.phone)}</dd>
                    <dt className="text-muted-foreground">Email</dt><dd>{String(d.email)}</dd>
                    <dt className="text-muted-foreground">Products</dt><dd>{d.can_manage_products ? "May add and edit products" : "Stock and orders only"}</dd>
                  </dl>
                )}
                {r.kind === "product_access" && <p>Let <span className="font-medium">{String(d.name ?? "the agent")}</span> add and edit products for {r.shop}.</p>}
                {r.message && <p className="rounded-md bg-muted/40 p-2">“{r.message}”</p>}
                {r.status === "open" ? (
                  <div className="space-y-2 border-t pt-3">
                    <ActionForm action={decidePartnerRequest} hidden={{ id: r.id, kind: r.kind, decision: "approve" }} locked={false} keepSuccess={r.kind === "new_agent"}
                      submitLabel={r.kind === "other" ? "Send answer" : r.kind === "bank_change" ? "Approve — use the new account" : r.kind === "new_agent" ? "Approve — create the account" : "Approve"}
                      confirm={r.kind === "bank_change" ? "Use the new bank account for all next payments? Check it with them first." : undefined}
                      className="space-y-2" size="sm">
                      <textarea name="note" maxLength={1000} rows={2} placeholder={r.kind === "other" ? "Your answer (they see it)" : "Note for them (optional)"} required={r.kind === "other"} className={fieldClass} />
                    </ActionForm>
                    {r.kind !== "other" && (
                      <details>
                        <summary className="cursor-pointer text-xs text-muted-foreground">Reject…</summary>
                        <ActionForm action={decidePartnerRequest} hidden={{ id: r.id, kind: r.kind, decision: "reject" }} locked={false} submitLabel="Reject" variant="destructive" size="sm" className="mt-2 space-y-2">
                          <textarea name="note" required minLength={3} maxLength={1000} rows={2} placeholder="Why (they see it)" className={fieldClass} />
                        </ActionForm>
                      </details>
                    )}
                  </div>
                ) : (
                  <p className="rounded-md bg-muted/50 p-2 text-xs">{r.decided_by ?? "—"}{r.decided_at ? `, ${formatDateTime(r.decided_at, "en")}` : ""}: {r.decision_note || st.label}</p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
