/**
 * One description of where an order is, shared by the admin order page, the orders list and the customer's
 * order page, so they match what the courier and Business apps show.
 *   Paid → Shop accepted → Courier assigned → Ready → On the way → Delivered / at the partner shop → Collected.
 */
export interface StageInput {
  status: string;
  payment_status?: string | null;
  fulfillment_method: string;
  courier_id?: string | null;
  /** collect: the customer collects at the marketplace shop that sold it (no courier). */
  partner_snapshot?: { name?: string; collect?: boolean } | null;
  ready_at?: string | null;
  /** Set when every shop in the order accepted it (Business app). */
  shops_accepted_at?: string | null;
}

export function deliveryStage(o: StageInput): { en: string; am: string } | null {
  const shop = o.partner_snapshot?.name;
  const collect = !!o.partner_snapshot?.collect;
  const delivery = o.fulfillment_method === "delivery" || (!!shop && !collect);
  switch (o.status) {
    case "confirmed":
    case "processing":
      if (!o.ready_at) {
        if (delivery && o.courier_id) return { en: "Being prepared — courier assigned", am: "እየተዘጋጀ ነው — መልእክተኛ ተመድቧል" };
        if (o.shops_accepted_at) return { en: "Shop accepted — being prepared", am: "ሱቁ ተቀብሏል — እየተዘጋጀ ነው" };
        return o.status === "confirmed" ? { en: "Paid — waiting to be prepared", am: "ተከፍሏል — ለመዘጋጀት በመጠበቅ ላይ" } : { en: "Being prepared", am: "እየተዘጋጀ ነው" };
      }
      return delivery
        ? { en: "Packed — waiting for the courier to pick it up", am: "ታሽጓል — መልእክተኛው እስኪወስደው በመጠበቅ ላይ" }
        : collect ? { en: `Packed — ready at ${shop}`, am: `ታሽጓል — ${shop} ውስጥ ዝግጁ ነው` }
        : { en: "Ready", am: "ዝግጁ ነው" };
    case "out_for_delivery":
      return shop ? { en: `On the way to ${shop}`, am: `ወደ ${shop} በመንገድ ላይ` } : { en: "On the way to the customer", am: "ወደ እርስዎ በመንገድ ላይ" };
    case "ready_for_pickup":
      if (collect) return { en: `Ready at ${shop} — collect it with your PIN`, am: `${shop} ውስጥ ዝግጁ ነው — በፒንዎ ይውሰዱት` };
      return shop ? { en: `At ${shop} — waiting for the customer`, am: `${shop} ውስጥ — እርስዎን በመጠበቅ ላይ` } : { en: "Ready for pickup at our shop", am: "ከሱቃችን ለመውሰድ ዝግጁ" };
    case "completed":
      return shop ? { en: `Collected at ${shop}`, am: `ከ${shop} ተወስዷል` } : delivery ? { en: "Delivered", am: "ደርሷል" } : { en: "Collected", am: "ተወስዷል" };
    default:
      return null;
  }
}

/** Delivery and partner-shop orders move forward only through "Ready" and the courier / Business apps. */
export const appRun = (o: StageInput) => o.fulfillment_method === "delivery" || !!o.partner_snapshot;
