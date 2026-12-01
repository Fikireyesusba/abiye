/**
 * Mirror of public.admin_update_order_status() so the UI only offers valid buttons. The database remains the authority.
 * Preparing / ready go through their own steps (admin_start_preparing, admin_mark_ready); delivery and partner-shop
 * orders then move only through the courier and Business apps. By hand: cancel, and our-shop pickup collected.
 */
export type OrderStatus =
  | "awaiting_payment" | "pending_verification" | "payment_rejected" | "confirmed" | "processing"
  | "ready_for_pickup" | "out_for_delivery" | "completed" | "cancelled" | "expired";

export function nextStatuses(status: OrderStatus, fulfillment: "delivery" | "pickup", appRun = fulfillment === "delivery"): OrderStatus[] {
  switch (status) {
    case "confirmed":
    case "processing":
    case "out_for_delivery":
    case "awaiting_payment":
    case "payment_rejected":
    case "pending_verification":
      return ["cancelled"];
    case "ready_for_pickup":
      return appRun ? ["cancelled"] : ["completed", "cancelled"];
    default:
      return [];
  }
}

export const ORDER_STATUSES: OrderStatus[] = [
  "awaiting_payment", "pending_verification", "payment_rejected", "confirmed", "processing",
  "ready_for_pickup", "out_for_delivery", "completed", "cancelled", "expired",
];
