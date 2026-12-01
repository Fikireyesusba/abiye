/**
 * One description of where an order is, shared by the admin order page, the orders list and the customer's
 * order page, so they match what the courier and Business apps show.
 *   Paid → Being prepared → Ready (with a courier) → On the way → Delivered / at the partner shop → Collected.
 */
export interface StageInput {
  status: string;
  payment_status?: string | null;
  fulfillment_method: string;
  courier_id?: string | null;
  partner_snapshot?: { name?: string } | null;
  ready_at?: string | null;
}

export function deliveryStage(o: StageInput): { en: string; am: string } | null {
  const shop = o.partner_snapshot?.name;
  const delivery = o.fulfillment_method === "delivery" || !!shop;
  switch (o.status) {
    case "confirmed":
      return { en: "Paid — waiting to be prepared", am: "ተከፍሏል — ለመዘጋጀት በመጠበቅ ላይ" };
    case "processing":
      if (!o.ready_at) return { en: "Being prepared", am: "እየተዘጋጀ ነው" };
      return delivery
        ? { en: "Packed — waiting for the courier to pick it up", am: "ታሽጓል — መልእክተኛው እስኪወስደው በመጠበቅ ላይ" }
        : { en: "Ready", am: "ዝግጁ ነው" };
    case "out_for_delivery":
      return shop ? { en: `On the way to ${shop}`, am: `ወደ ${shop} በመንገድ ላይ` } : { en: "On the way to the customer", am: "ወደ እርስዎ በመንገድ ላይ" };
    case "ready_for_pickup":
      return shop ? { en: `At ${shop} — waiting for the customer`, am: `${shop} ውስጥ — እርስዎን በመጠበቅ ላይ` } : { en: "Ready for pickup at our shop", am: "ከሱቃችን ለመውሰድ ዝግጁ" };
    case "completed":
      return shop ? { en: `Collected at ${shop}`, am: `ከ${shop} ተወስዷል` } : delivery ? { en: "Delivered", am: "ደርሷል" } : { en: "Collected", am: "ተወስዷል" };
    default:
      return null;
  }
}

/** Delivery and partner-shop orders move forward only through "Ready" and the courier / Business apps. */
export const appRun = (o: StageInput) => o.fulfillment_method === "delivery" || !!o.partner_snapshot;
