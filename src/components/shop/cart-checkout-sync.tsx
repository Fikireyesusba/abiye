"use client";
import { useEffect } from "react";
import { pendingCheckout } from "@/lib/cart/store";

/**
 * On the order page: once this checkout's payment is in (receipt sent, paid online or from the wallet), its items leave
 * the cart; if the checkout expired or was cancelled unpaid, the cart simply stays (and is no longer linked to it).
 */
export function CartCheckoutSync({ orderId, state }: { orderId: string; state: "waiting" | "paid" | "gone" }) {
  useEffect(() => {
    if (state === "paid") pendingCheckout.paid(orderId);
    else if (state === "gone" && pendingCheckout.get()?.orderId === orderId) pendingCheckout.forget();
  }, [orderId, state]);
  return null;
}
