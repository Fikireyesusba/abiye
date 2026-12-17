import Link from "next/link";
import { ActionForm } from "@/components/admin/action-form";
import { Table, Td, fieldClass } from "@/components/admin/ui";
import { adminResolveOnlinePayment } from "@/lib/admin/online-payment-actions";
import { formatDateTime } from "@/lib/datetime";
import { formatETB, toSantim } from "@/lib/money";
import { ONLINE_PROVIDERS } from "@/lib/payments/online/providers";

export interface OnlineTx {
  id: string; tx_ref: string; provider: string; amount_etb: number; status: string; test_mode: boolean;
  review_reason: string | null; resolution_note: string | null; created_at: string; paid_at: string | null;
  order?: { id: string; order_number: string } | null;
}

export const ONLINE_TX_SELECT =
  "id, tx_ref, provider, amount_etb, status, test_mode, review_reason, resolution_note, created_at, paid_at, order:orders(id, order_number)";

const TONE: Record<string, string> = {
  paid: "bg-success/15 text-success", needs_review: "bg-destructive/15 text-destructive", refunded: "bg-warning/15 text-warning-foreground",
};
const LABEL: Record<string, string> = { needs_review: "needs review", created: "started" };

/** Online payment attempts; "needs review" ones get the staff decision form (payments.verify). */
export function OnlinePaymentsList({ txs, canResolve, showOrder = true, empty = "No online payments yet." }: {
  txs: OnlineTx[]; canResolve: boolean; showOrder?: boolean; empty?: string;
}) {
  return (
    <Table head={[ "When", ...(showOrder ? ["Order"] : []), "Provider", "Amount", "Status", "Note"]} empty={empty}>
      {txs.map((t) => (
        <tr key={t.id} data-testid="online-tx" data-status={t.status}>
          <Td className="text-xs">{formatDateTime(t.created_at, "en")}</Td>
          {showOrder && (
            <Td>{t.order ? <Link className="font-mono text-primary underline" href={`/admin/orders/${t.order.id}`}>{t.order.order_number}</Link> : "—"}
              <span className="block font-mono text-[11px] text-muted-foreground">{t.tx_ref}</span></Td>
          )}
          <Td>{ONLINE_PROVIDERS[t.provider as keyof typeof ONLINE_PROVIDERS]?.label ?? t.provider}{t.test_mode && <span className="ml-1 text-xs text-muted-foreground">(test)</span>}</Td>
          <Td>{formatETB(toSantim(Number(t.amount_etb)))}</Td>
          <Td><span className={`rounded-full px-2 py-0.5 text-xs font-medium ${TONE[t.status] ?? "bg-muted text-muted-foreground"}`}>{LABEL[t.status] ?? t.status}</span></Td>
          <Td className="min-w-64 text-xs">
            {t.review_reason && <p className={t.status === "needs_review" ? "font-medium text-destructive" : "text-muted-foreground"}>{t.review_reason}</p>}
            {t.resolution_note && <p>Decision: {t.resolution_note}</p>}
            {!t.review_reason && !t.resolution_note && t.paid_at && <p>Paid {formatDateTime(t.paid_at, "en")}</p>}
            {t.status === "needs_review" && canResolve && (
              <div data-testid="online-tx-resolve" className="mt-2">
                <ActionForm action={adminResolveOnlinePayment} hidden={{ txId: t.id }} submitLabel="Decide" locked={false} size="sm" className="space-y-2"
                  confirm="Save this decision? It cannot be changed.">
                  <select name="decision" required defaultValue="" className={fieldClass} data-testid="online-tx-decision">
                    <option value="" disabled>What happened?</option>
                    <option value="confirm">Confirm — the money arrived, confirm the order</option>
                    <option value="refunded">Refunded — returned through the provider’s dashboard</option>
                  </select>
                  <input name="note" required minLength={3} maxLength={300} placeholder="What you checked (required)" className={fieldClass} data-testid="online-tx-note" />
                </ActionForm>
              </div>
            )}
          </Td>
        </tr>
      ))}
    </Table>
  );
}
