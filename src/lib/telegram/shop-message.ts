/** Telegram messages to a partner shop's own chat (HTML parse mode). Pure: no server imports, unit-tested. */

const esc = (v: unknown) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const etb = (n: unknown) => `${Number(n ?? 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ETB`;
const when = (iso: unknown) =>
  typeof iso === "string"
    ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Warsaw" })
    : "";

export type ShopOrderMessage = {
  shop: string; order_number: string; paid_at: string | null; status: string;
  subtotal_etb: number; commission_pct: number; commission_etb: number; payout_etb: number;
  items: { name: string; sku: string | null; quantity: number; unit_price_etb: number; line_total_etb: number }[];
};

/** "New paid order": every product with price, subtotal, Abiye fee, what the shop receives, what to do next. No customer details. */
export function shopOrderPaidText(m: ShopOrderMessage, businessUrl: string | null): string {
  const lines = [
    `🛍️ <b>New paid order ${esc(m.order_number)}</b>`,
    `${esc(m.shop)}${m.paid_at ? ` · paid ${esc(when(m.paid_at))}` : ""}`,
    "",
    "<b>Products</b>",
    ...m.items.map((i) => `• ${i.quantity} × ${esc(i.name)}${i.sku ? ` (${esc(i.sku)})` : ""}\n   ${etb(i.unit_price_etb)} each = <b>${etb(i.line_total_etb)}</b>`),
    "",
    `Subtotal: ${etb(m.subtotal_etb)}`,
    `Abiye fee (${Number(m.commission_pct)}%): −${etb(m.commission_etb)}`,
    `<b>You receive: ${etb(m.payout_etb)}</b> (paid twice a month)`,
    "",
    "Next: accept the order in the Abiye Business app (Orders), then pack the items. An Abiye courier collects them — give them only after the courier's 4-digit code is accepted in the Business app.",
  ];
  if (m.status === "cancelled") lines.push("", "⚠️ This order has since been cancelled — do not pack it.");
  if (businessUrl) lines.push("", `<a href="${esc(businessUrl)}/business">Open the Abiye Business app</a>`);
  return lines.join("\n");
}

export function shopTestText(shop: string): string {
  return `✅ Test message for <b>${esc(shop)}</b>.\nPaid Abiye orders with your products will appear in this chat.`;
}

export function shopLinkedText(shop: string): string {
  return `✅ This chat is now connected to <b>${esc(shop)}</b> on Abiye.\nYou will get a message here for every paid order with your products: products, prices and what you receive.`;
}

export function shopAlreadyText(shops: string[]): string {
  return `✅ You already get paid Abiye orders here for <b>${shops.map(esc).join("</b>, <b>")}</b>.`;
}


export function shopGroupRemovedText(shop: string): string {
  return `ℹ️ Abiye orders${shop ? ` for <b>${esc(shop)}</b>` : ""} are no longer sent to groups. The shop owner can choose a person's Telegram username in the Abiye Business app (Shop settings → Telegram). The bot now leaves this group.`;
}
