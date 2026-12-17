import { ActionForm } from "@/components/admin/action-form";
import { Field, Panel, fieldClass } from "@/components/admin/ui";
import { refundOrder } from "@/lib/admin/order-actions";
import { formatDateTime } from "@/lib/datetime";
import { formatETB, toSantim } from "@/lib/money";

export const REFUND_REASON: Record<string, string> = {
  wrong_item: "Wrong item", damaged: "Damaged / broken", missing_item: "Item missing", not_delivered: "Not delivered",
  late: "Late delivery", cancelled: "Order cancelled", other: "Other",
};
export const REFUND_METHOD: Record<string, string> = {
  bank_transfer: "Bank transfer", cash: "Cash", wallet: "Customer's Abiye balance (added at once)", other: "Other",
};
const etb = (n: number) => formatETB(toSantim(Number(n)));

type Refund = { id: string; amount_etb: number; method: string; reason_kind: string; reason: string; reference: string | null; created_at: string };

/** Money back on a paid order (Super Admin): what was refunded so far, and a form for a full or partial refund. */
export function RefundPanel({ orderId, total, refunded, refunds, hasAccount, shopParts = [], paidOnline = false }: {
  orderId: string; total: number; refunded: number; refunds: Refund[]; hasAccount: boolean;
  /** Paid online (Chapa …): the money goes back through the provider's dashboard. */
  paidOnline?: boolean;
  /** Marketplace: shops that handed their items over, and how much of their share can still be taken back. */
  shopParts?: { id: string; shop: string; available: number }[];
}) {
  const left = Math.round((Number(total) - Number(refunded)) * 100) / 100;
  return (
    <Panel title="Refunds (money back)">
      <div className="space-y-3 text-sm" data-testid="refund-panel">
        <p>Paid {etb(total)} · refunded <strong>{etb(refunded)}</strong> · left {etb(left)}</p>
        {paidOnline && left > 0 && (
          <p className="rounded-md border border-warning/50 bg-warning/10 p-2 text-xs" data-testid="refund-online-hint">
            Paid online: send the money back in the payment provider’s dashboard (or to the customer’s Abiye balance), then record it here — choose “Other” and put the provider’s refund reference.
          </p>
        )}
        {refunds.length > 0 && (
          <ul className="divide-y rounded-md border text-xs">
            {refunds.map((r) => (
              <li key={r.id} className="px-2 py-1.5">
                <span className="font-medium tabular-nums">{etb(r.amount_etb)}</span> · {REFUND_METHOD[r.method]?.split(" (")[0] ?? r.method} · {REFUND_REASON[r.reason_kind] ?? r.reason_kind}
                <span className="block text-muted-foreground">{r.reason}{r.reference ? ` · ref ${r.reference}` : ""} · {formatDateTime(r.created_at, "en")}</span>
              </li>
            ))}
          </ul>
        )}
        {left > 0 && (
          <details>
            <summary className="cursor-pointer font-medium text-primary">Refund the customer…</summary>
            <ActionForm action={refundOrder} hidden={{ orderId }} submitLabel="Record refund" variant="outline" className="mt-2 space-y-2"
              confirm="Record this refund? Revenue goes down by this amount and the customer is emailed.">
              <Field label="Amount (ETB)"><input name="amount" type="number" min={0.01} max={left} step="0.01" required defaultValue={left} className={fieldClass} /></Field>
              <Field label="Reason">
                <select name="reason_kind" required defaultValue="" className={fieldClass}>
                  <option value="">Choose…</option>
                  {Object.entries(REFUND_REASON).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
              </Field>
              <Field label="What happened"><input name="reason" required minLength={3} maxLength={500} placeholder="e.g. Customer received a black charger instead of white" className={fieldClass} /></Field>
              <Field label="How the money goes back">
                <select name="method" required defaultValue={hasAccount ? "wallet" : "bank_transfer"} className={fieldClass}>
                  {Object.entries(REFUND_METHOD).filter(([k]) => k !== "wallet" || hasAccount).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
              </Field>
              <Field label="Reference (bank transfer number) — optional"><input name="reference" maxLength={80} className={fieldClass} /></Field>
              {shopParts.length > 0 && (
                <div className="space-y-2 rounded-md border p-2" data-testid="refund-shop">
                  <Field label="Take it back from the shop that sold it?">
                    <select name="shopPart" defaultValue="" className={fieldClass}>
                      <option value="">No — Abiye pays this refund</option>
                      {shopParts.map((p) => <option key={p.id} value={p.id}>{p.shop} (up to {etb(p.available)})</option>)}
                    </select>
                  </Field>
                  <Field label="Amount to take back from the shop (ETB)">
                    <input name="shopAmount" type="number" min={0.01} step="0.01" className={fieldClass} placeholder="e.g. the shop's price for the item" />
                  </Field>
                  <p className="text-xs text-muted-foreground">Deducted from the shop&apos;s next payout and shown in its earnings with this reason.</p>
                </div>
              )}
            </ActionForm>
          </details>
        )}
      </div>
    </Panel>
  );
}
