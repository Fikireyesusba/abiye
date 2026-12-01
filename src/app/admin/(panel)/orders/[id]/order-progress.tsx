import Link from "next/link";
import { Check, Circle, Dot } from "lucide-react";
import { ActionForm } from "@/components/admin/action-form";
import { Panel, fieldClass } from "@/components/admin/ui";
import { Textarea } from "@/components/ui/textarea";
import { assignCourier, markReady, startPreparing, updateOrderStatus } from "@/lib/admin/order-actions";
import { formatDateTime } from "@/lib/datetime";
import { deliveryStage } from "@/lib/orders/delivery-stage";

type Order = {
  id: string; status: string; payment_status: string; fulfillment_method: "delivery" | "pickup"; city: string | null;
  assigned_to: string | null; courier_id: string | null; courier_assigned_at: string | null; ready_at: string | null; picked_up_at: string | null;
  at_shop_at: string | null; delivered_at: string | null; payment_verified_at: string | null; partner_shop_id: string | null;
  partner_snapshot: unknown; handoff_shop_at: string | null; handoff_courier_at: string | null; handoff_tries: number;
  delivery_code_tries: number; delivery_fail_reason: string | null; delivery_attempts: number; cancelled_at: string | null; updated_at: string;
};
type Person = { id: string; full_name: string };
type Courier = Person & { on_duty: boolean; for_city: boolean; active: number };

const when = (iso: string | null | undefined) => (iso ? formatDateTime(iso, "en") : null);

/**
 * The whole order flow in one place: Paid → Being prepared (staff) → Ready (+ courier) → On the way → Delivered /
 * at the partner shop → Collected. Only the next step's button is shown; later steps happen in the courier and
 * Business apps (PINs). Cancel is always at the bottom while the order is open.
 */
export function OrderProgress({ order, staff, couriers, names, canFulfil, canManage, me, pendingPaymentId }: {
  order: Order; staff: Person[]; couriers: Courier[]; names: Map<string, string>; canFulfil: boolean; canManage: boolean; me: string;
  pendingPaymentId: string | null;
}) {
  const shop = (order.partner_snapshot as { name?: string } | null)?.name ?? null;
  const delivery = order.fulfillment_method === "delivery" || !!order.partner_shop_id;
  const paid = order.payment_status === "verified";
  const s = order.status;
  const courierName = order.courier_id ? names.get(order.courier_id) ?? "courier" : null;
  const staffName = order.assigned_to ? names.get(order.assigned_to) ?? "staff" : null;
  const closed = ["completed", "cancelled", "expired"].includes(s);
  const stage = deliveryStage({ ...order, partner_snapshot: order.partner_snapshot as { name?: string } | null });

  const steps: { key: string; label: string; done: boolean; detail?: string | null }[] = [
    { key: "paid", label: "Paid", done: paid, detail: paid ? when(order.payment_verified_at) : s === "pending_verification" ? "receipt waiting for verification" : "waiting for the customer's payment" },
    { key: "preparing", label: "Being prepared", done: !!order.assigned_to && !["confirmed", "awaiting_payment", "pending_verification", "payment_rejected"].includes(s), detail: staffName ? `by ${staffName}` : null },
    { key: "ready", label: delivery ? "Packed — handed to a courier" : "Ready for pickup", done: !!order.ready_at, detail: delivery && courierName ? `courier ${courierName}${order.ready_at ? ` · ${when(order.ready_at)}` : " (assigned)"}` : when(order.ready_at) },
    ...(delivery ? [{ key: "way", label: shop ? `On the way to ${shop}` : "On the way", done: !!order.picked_up_at && s !== "processing", detail: order.picked_up_at ? `${when(order.picked_up_at)} · courier app` : "set by the courier app" }] : []),
    ...(shop ? [{ key: "shop", label: "At the partner shop", done: !!order.at_shop_at, detail: order.at_shop_at ? `${when(order.at_shop_at)} · PINs checked both ways` : `courier PIN ${order.handoff_shop_at ? "✓" : "…"} · shop PIN ${order.handoff_courier_at ? "✓" : "…"}` }] : []),
    { key: "done", label: shop ? "Collected (customer's PIN)" : delivery ? "Delivered (customer's PIN)" : "Collected by the customer", done: s === "completed", detail: s === "completed" ? when(order.delivered_at ?? order.updated_at) : null },
  ];
  const current = steps.findIndex((x) => !x.done);

  const courierSelect = (required: boolean) => (
    <select name="courier" defaultValue={order.courier_id ?? ""} required={required} className={fieldClass} aria-label="Courier">
      <option value="">{required ? "Choose a courier…" : "Choose a courier…"}</option>
      {couriers.some((c) => c.for_city) && <optgroup label={`On duty for ${order.city ?? "this city"}`}>
        {couriers.filter((c) => c.for_city).map((c) => <option key={c.id} value={c.id}>● {c.full_name} · {c.active} active</option>)}
      </optgroup>}
      <optgroup label="Other couriers">
        {couriers.filter((c) => !c.for_city).map((c) => <option key={c.id} value={c.id}>{c.on_duty ? "● " : "○ "}{c.full_name}</option>)}
      </optgroup>
    </select>
  );

  return (
    <Panel title="Order progress">
      <div className="space-y-4" data-testid="order-progress">
        {stage && <p className="rounded-md bg-muted p-2 text-sm font-medium" data-testid="delivery-stage">{stage.en}</p>}
        {s === "cancelled" && <p className="rounded-md bg-destructive/10 p-2 text-sm text-destructive">Cancelled {when(order.cancelled_at)}</p>}
        <ol className="space-y-2 text-sm">
          {steps.map((x, i) => (
            <li key={x.key} className="flex items-start gap-2" data-step={x.key} data-done={x.done ? "true" : undefined}>
              {x.done ? <Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden /> : i === current && !closed ? <Dot className="mt-0.5 size-4 shrink-0 text-amber-500" aria-hidden /> : <Circle className="mt-0.5 size-4 shrink-0 text-muted-foreground/50" aria-hidden />}
              <span className={x.done ? "" : i === current && !closed ? "font-semibold" : "text-muted-foreground"}>
                {x.label}{x.detail && <span className="block text-xs font-normal text-muted-foreground">{x.detail}</span>}
              </span>
            </li>
          ))}
        </ol>

        {/* The one thing to do now */}
        {!closed && (
          <div className="space-y-2 border-t pt-3" data-testid="next-step">
            {!paid && (pendingPaymentId
              ? <Link href={`/admin/payments/${pendingPaymentId}`} className="block rounded-md bg-amber-400 px-3 py-2 text-center text-sm font-semibold text-black hover:bg-amber-300">Check and verify the payment</Link>
              : <p className="text-sm text-muted-foreground">Waiting for the customer to pay.</p>)}

            {paid && s === "confirmed" && canFulfil && (
              <ActionForm action={startPreparing} hidden={{ orderId: order.id }} submitLabel="Start preparing" className="space-y-2 [&_button]:w-full">
                {canManage ? (
                  <select name="staff" defaultValue={staff.some((p) => p.id === me) ? me : ""} required className={fieldClass} aria-label="Who prepares it">
                    <option value="">Who prepares it…</option>
                    {staff.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
                  </select>
                ) : <input type="hidden" name="staff" value={me} />}
              </ActionForm>
            )}

            {s === "processing" && !order.ready_at && canFulfil && (delivery ? (
              <ActionForm action={markReady} hidden={{ orderId: order.id }} submitLabel="Packed — hand to courier" className="space-y-2 [&_button]:w-full">
                {canManage ? courierSelect(true) : order.courier_id
                  ? <p className="text-xs text-muted-foreground">Courier: {courierName}</p>
                  : <p className="text-xs text-destructive">No courier assigned yet — ask a manager to assign one.</p>}
                <p className="text-xs text-muted-foreground">A courier is required. Their app rings; they pick it up with the order number.</p>
              </ActionForm>
            ) : (
              <ActionForm action={markReady} hidden={{ orderId: order.id }} submitLabel="Mark ready for pickup" className="[&_button]:w-full" />
            ))}

            {delivery && s === "processing" && order.ready_at && (
              <div className="space-y-2 text-sm">
                <p>Waiting for <strong>{courierName ?? "a courier"}</strong> to pick it up (courier app).</p>
                {order.delivery_fail_reason && <p className="text-destructive">Last try failed ({order.delivery_attempts}×): {order.delivery_fail_reason}</p>}
                {canManage && (
                  <ActionForm action={assignCourier} hidden={{ orderId: order.id }} submitLabel="Change courier" variant="outline" size="sm" className="space-y-2">
                    {courierSelect(true)}
                  </ActionForm>
                )}
              </div>
            )}

            {s === "out_for_delivery" && (
              <p className="text-sm">With <strong>{courierName}</strong> since {when(order.picked_up_at)}. {shop ? "The courier and the shop check each other's PIN at the shop." : "Delivered when the customer gives the courier their PIN."}
                {(order.handoff_tries >= 5 || order.delivery_code_tries >= 5) && <span className="block text-destructive">Locked after 5 wrong PINs — call the courier{shop ? " and the shop" : ""}; re-assign the courier to unlock.</span>}
                {canManage && order.handoff_tries >= 5 && order.courier_id && (
                  <ActionForm action={assignCourier} hidden={{ orderId: order.id, courier: order.courier_id }} submitLabel="Unlock (re-assign the same courier)" variant="outline" size="sm" className="mt-2" />
                )}
              </p>
            )}

            {s === "ready_for_pickup" && shop && (
              <p className="text-sm">At {shop} since {when(order.at_shop_at)}. The shop hands it over with the customer&apos;s PIN (Business app).</p>
            )}
            {s === "ready_for_pickup" && !shop && canFulfil && (
              <ActionForm action={updateOrderStatus} hidden={{ orderId: order.id, status: "completed" }} submitLabel="Collected by the customer" className="[&_button]:w-full" />
            )}
          </div>
        )}

        {canManage && !closed && (
          <ActionForm action={updateOrderStatus} hidden={{ orderId: order.id, status: "cancelled" }} submitLabel="Cancel order"
            variant="destructive" confirm={paid ? "This order is PAID. Cancelling requires a manual refund. Continue?" : "Cancel this order and release its stock?"}
            className="border-t pt-3 [&_button]:w-full">
            <Textarea name="note" required rows={2} maxLength={1000} placeholder="Reason for cancelling (the courier / shop see it)" aria-label="Cancellation reason" />
          </ActionForm>
        )}
      </div>
    </Panel>
  );
}
