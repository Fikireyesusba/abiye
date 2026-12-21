import { ActionForm } from "@/components/admin/action-form";
import { fieldClass } from "@/components/admin/ui";
import { restoreProduct, takeDownProduct } from "@/lib/admin/product-approval-actions";

/**
 * Remove a marketplace shop's product from the website at any time (even after it was approved), with the reason the
 * shop sees in the Business app — or put a removed product back. Needs products.approve.
 */
export function ProductTakeDown({ id, takenDown, compact = false }: { id: string; takenDown: boolean; compact?: boolean }) {
  if (takenDown) {
    return <div data-testid="product-restore"><ActionForm action={restoreProduct} hidden={{ id }} submitLabel="Put back on the website" variant="outline"
      size={compact ? "sm" : "default"} className="space-y-0" /></div>;
  }
  return (
    <details className="text-sm" data-testid="product-takedown">
      <summary className="cursor-pointer font-medium text-destructive">Remove from website</summary>
      <ActionForm action={takeDownProduct} hidden={{ id }} submitLabel="Remove now" variant="destructive" size="sm"
        confirm="Remove this product from the website now? The shop sees your reason." className="mt-2 space-y-2">
        <textarea name="note" required minLength={3} maxLength={500} rows={2} className={fieldClass} placeholder="Reason (the shop sees it)" aria-label="Reason for removing" />
      </ActionForm>
    </details>
  );
}
