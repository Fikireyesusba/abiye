import { ActionForm } from "@/components/admin/action-form";
import { Field, Panel, fieldClass } from "@/components/admin/ui";
import { adjustEarning } from "@/lib/admin/order-actions";

/** Super Admin: a bonus (+) or deduction (−) for a courier / partner shop, paid or taken with their next payment. */
export function EarningAdjust({ party, id }: { party: "courier" | "partner"; id: string }) {
  return (
    <Panel title="Bonus or deduction">
      <ActionForm action={adjustEarning} hidden={{ party, id }} submitLabel="Record" variant="outline" size="sm" className="space-y-2" resetOnSuccess
        confirm="Record this adjustment? It is part of the next payment and shown in their app.">
        <div className="grid grid-cols-2 gap-2">
          <Field label="Type"><select name="sign" defaultValue="minus" className={fieldClass}><option value="minus">− Deduction</option><option value="plus">+ Bonus</option></select></Field>
          <Field label="Amount (ETB)"><input name="amount" type="number" min={0.01} step="0.01" required className={fieldClass} /></Field>
        </div>
        <Field label="Reason"><input name="reason" required minLength={3} maxLength={300} placeholder={party === "courier" ? "e.g. Broken item on ET-10024 (refunded)" : "e.g. Lost parcel ET-10024"} className={fieldClass} /></Field>
        <Field label="About order (optional)"><input name="order_number" maxLength={40} placeholder="ET-10024" className={fieldClass} /></Field>
      </ActionForm>
    </Panel>
  );
}
