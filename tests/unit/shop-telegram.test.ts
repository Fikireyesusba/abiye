import { describe, expect, it } from "vitest";
import { shopAlreadyText, shopGroupRemovedText, shopLinkedText, shopOrderPaidText } from "@/lib/telegram/shop-message";

const m = {
  shop: "A&B <Shop>", order_number: "ET-10023", paid_at: "2026-12-14T10:00:00Z", status: "preparing",
  subtotal_etb: 1120, commission_pct: 10, commission_etb: 112, payout_etb: 1008,
  items: [
    { name: "Desk <lamp>", sku: "TG-L1", quantity: 2, unit_price_etb: 500, line_total_etb: 1000 },
    { name: "Bulb", sku: null, quantity: 3, unit_price_etb: 40, line_total_etb: 120 },
  ],
};

describe("shop Telegram message", () => {
  it("lists every product with prices, the fee and what the shop receives; escaped", () => {
    const t = shopOrderPaidText(m, "https://business.example");
    expect(t).toContain("New paid order ET-10023");
    expect(t).toContain("2 × Desk &lt;lamp&gt; (TG-L1)");
    expect(t).toContain("500.00 ETB each = <b>1,000.00 ETB</b>");
    expect(t).toContain("3 × Bulb\n");
    expect(t).toContain("Subtotal: 1,120.00 ETB");
    expect(t).toContain("Abiye fee (10%): −112.00 ETB");
    expect(t).toContain("You receive: 1,008.00 ETB");
    expect(t).toContain("A&amp;B &lt;Shop&gt;");
    expect(t).toContain('href="https://business.example/business"');
    expect(t).not.toContain("cancelled");
  });
  it("warns when the order was cancelled before the message went out", () => {
    expect(shopOrderPaidText({ ...m, status: "cancelled" }, null)).toContain("do not pack it");
  });
  it("connected message names the shop", () => {
    expect(shopLinkedText("Merkato")).toContain("connected to <b>Merkato</b>");
  });
  it("tells a chosen person which shops they already get orders for", () => {
    expect(shopAlreadyText(["A<B", "Merkato"])).toContain("<b>A&lt;B</b>, <b>Merkato</b>");
  });
  it("tells a removed group why the bot leaves", () => {
    expect(shopGroupRemovedText("A<B")).toContain("for <b>A&lt;B</b> are no longer sent to groups");
  });
});
