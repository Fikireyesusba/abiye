import { describe, expect, it } from "vitest";
import { buildMessage, esc, truncate, CAPTION_LIMIT } from "@/lib/telegram/format";

const order = {
  id: 1,
  event_type: "new_order",
  attachment_bucket: "payment-receipts",
  attachment_path: "orders/x/r.png",
  payload: {
    order_id: "11111111-2222-3333-4444-555555555555",
    order_number: "ET-10025",
    customer_name: "Abebe Kebede",
    customer_phone: "+251911223344",
    items: [{ name: "Perfume", quantity: 2 }, { name: "Charger", quantity: 1 }],
    total_etb: 4500,
    transaction_reference: "FT2611ABC123",
    fulfillment_method: "delivery",
    city: "Addis Ababa",
    address_line: "Bole",
    resubmission: false,
    reference_seen_before: false,
    user_id: "482915",
  },
};

describe("Telegram messages", () => {
  it("courier & shop requests go to admin with the request number and who sent it", () => {
    const m = buildMessage({ id: 9, event_type: "partner_request", attachment_bucket: null, attachment_path: null,
      payload: { number: "T-1001", kind: "Bank account change", step: "approved", party: "shop", shop: "Corner <1>", user_id: "123456", ticket_id: "11111111-2222-3333-4444-555555555555" } }, "https://x").text;
    for (const t of ["BANK ACCOUNT CHANGE: APPROVED", "Request: T-1001", "Corner &lt;1&gt;, User ID 123456", "/service/customer/11111111-2222-3333-4444-555555555555"]) expect(m).toContain(t);
    const c = buildMessage({ id: 10, event_type: "partner_request", attachment_bucket: null, attachment_path: null,
      payload: { number: "RQ-1002", kind: "Question", step: "closed", party: "courier", user_id: "654321" } }, "https://x").text;
    for (const t of ["QUESTION: ANSWERED", "Courier, User ID 654321"]) expect(c).toContain(t);
  });
  it("ticket moved between queues: levels, who moved it and why (escaped), link to the ticket", () => {
    const m = buildMessage({ id: 11, event_type: "ticket_level", attachment_bucket: null, attachment_path: null,
      payload: { ticket_id: "11111111-2222-3333-4444-555555555555", number: "T-1050", subject: "App crashes", from_level: 1, to_level: 2, source: "shop", user_id: "222333", by: "Sara", note: "Fails on <Android>" } }, "https://x").text;
    for (const t of ["TICKET MOVED: L1 → L2", "Ticket: T-1050", "From: Shop", "Moved by: Sara", "Fails on &lt;Android&gt;", "/service/customer/11111111", "L2: take the ticket"]) expect(m).toContain(t);
    const shopNew = buildMessage({ id: 12, event_type: "support_ticket", attachment_bucket: null, attachment_path: null,
      payload: { ticket_id: "x", number: "T-1051", category: "team", subject: "New agent", source: "shop", customer: "Owner", shop: "Corner", request: "New shop agent", user_id: "1", details: "d" } }, "").text;
    for (const t of ["NEW SUPPORT TICKET", "Topic: Team / agents", "Shop user: Owner", "Shop: Corner", "Request: New shop agent"]) expect(shopNew).toContain(t);
  });
  it("ticket moved to HR / Finance: queue names, not levels", () => {
    const m = buildMessage({ id: 13, event_type: "ticket_level", attachment_bucket: null, attachment_path: null,
      payload: { ticket_id: "t", number: "T-1060", subject: "Payslip", from_level: 1, to_level: 5, from_queue: "L1", to_queue: "Finance", source: "customer", by: "Sara", note: "n" } }, "").text;
    for (const t of ["TICKET MOVED: L1 → Finance", "Finance: take the ticket"]) expect(m).toContain(t);
    const old = buildMessage({ id: 14, event_type: "ticket_level", attachment_bucket: null, attachment_path: null,
      payload: { number: "T-1061", from_level: 4, to_level: 1, source: "system", note: "n" } }, "").text;
    for (const t of ["TICKET MOVED: HR → L1", "From: Abiye (automatic)"]) expect(old).toContain(t);
  });
  it("delivery monitor and wrong-PIN alerts", () => {
    const late = buildMessage({ id: 3, event_type: "delivery_alert", attachment_bucket: null, attachment_path: null,
      payload: { order_id: "11111111-2222-3333-4444-555555555555", order_number: "ET-7", kind: "not_picked_up", hours: 2.5, since: "2026-11-25T08:00:00Z", courier_user_id: "123456", city: "Adama" } }, "https://x").text;
    for (const t of ["DELIVERY MONITOR: COURIER HAS NOT PICKED UP THE ORDER", "Order: ET-7", "Courier User ID: 123456", "Waiting: 2.5 h", "Suggested action:"]) expect(late).toContain(t);
    const pin = buildMessage({ id: 4, event_type: "delivery_pin_alert", attachment_bucket: null, attachment_path: null,
      payload: { order_number: "ET-8", pin: "handover_pin", tries: 3, app: "business", shop: "Corner" } }, "").text;
    for (const t of ["WRONG PINS: COURIER ↔ SHOP HAND-OVER PIN", "Wrong tries: 3 (locked at 5)", "App: Abiye Business (partner shop)", "Partner shop: Corner"]) expect(pin).toContain(t);
  });
  it("payment alerts list every product with its price, the delivery fee with its discount, the promo code and the total", () => {
    const breakdown = {
      items: [{ name: "Perfume", quantity: 2, unit_etb: 2850, line_etb: 5700 }, { name: "Charger", quantity: 1, unit_etb: 850, line_etb: 850 }],
      subtotal_etb: 6550, delivery_fee_etb: 135, delivery_full_etb: 150, delivery_discount_pct: 10,
      promo_code: "SAVE5", promo_discount_etb: 300, total_etb: 6385, fulfillment: "delivery", city: "Addis Ababa", partner_shop: null,
    };
    const { text } = buildMessage({ ...order, payload: { ...order.payload, breakdown } }, "https://abiye.example");
    for (const expected of [
      "Products (2):", "• Perfume × 2 — 5,700 ETB (2,850 ETB each)", "• Charger × 1 — 850 ETB", "Subtotal: 6,550 ETB",
      "Delivery (Addis Ababa): <b>135 ETB</b> — 10% off the full price 150 ETB", "Promo code SAVE5: <b>−300 ETB</b>", "Total: <b>6,385 ETB</b>",
    ]) expect(text).toContain(expected);
    const verified = buildMessage({ id: 2, event_type: "payment_verified", attachment_bucket: null, attachment_path: null,
      payload: { order_number: "ET-1", total_etb: 850, breakdown: { ...breakdown, items: [breakdown.items[1]], subtotal_etb: 850, delivery_fee_etb: 0, delivery_discount_pct: 0,
        delivery_full_etb: null, fulfillment: "pickup", city: null, promo_code: null, promo_discount_etb: 0, total_etb: 850 } } }, "").text;
    expect(verified).toContain("Delivery: none (pickup at our shop)");
    expect(verified).toContain("Promo code: none");
  });
  it("finance message names the shop of every product and lists the shops of the order", () => {
    const breakdown = {
      items: [{ name: "Perfume", quantity: 1, unit_etb: 2000, line_etb: 2000, shop: "Corner <Shop>" }, { name: "Charger", quantity: 1, unit_etb: 850, line_etb: 850, shop: "Abiye" }],
      subtotal_etb: 2850, delivery_fee_etb: 0, delivery_full_etb: null, delivery_discount_pct: 0,
      promo_code: null, promo_discount_etb: 0, total_etb: 2850, fulfillment: "pickup", city: null, partner_shop: null,
    };
    const { text } = buildMessage({ ...order, payload: { ...order.payload, breakdown } }, "");
    for (const t of ["Shop: Corner &lt;Shop&gt;", "Shop: Abiye", "Shops in this order (2): Corner &lt;Shop&gt;, Abiye", "Customer: Abebe Kebede", "User ID: 482915"]) expect(text).toContain(t);
    // Other staff messages still name people by User ID only.
    const ops = buildMessage({ id: 5, event_type: "support_ticket", attachment_bucket: null, attachment_path: null,
      payload: { ticket_id: "t", number: "T-1", category: "technical", subject: "Site down", details: "Blank page", visitor: true } }, "").text;
    expect(ops).toContain("a visitor (not signed in)");
    expect(ops).toContain("Topic: Technical issue");
    expect(ops).not.toContain("User ID");
  });
  it("matches the required new-order layout", () => {
    const { text, attachment } = buildMessage(order, "https://abiye.example");
    for (const expected of [
      "NEW CUSTOMER ORDER", "Order ID: ET-10025", "User ID: 482915", "Products:",
      "• Perfume × 2", "• Charger × 1", "Total: <b>4,500 ETB</b>", "Payment Method: Bank Transfer",
      "Transaction Reference: FT2611ABC123", "Payment Status: Pending Verification", "Delivery Address: Addis Ababa — Bole",
      'href="https://abiye.example/admin/orders/11111111-2222-3333-4444-555555555555"',
    ]) expect(text).toContain(expected);
    // Finance group: the customer's details are shown (the owner asked for them there).
    expect(text).toContain("Customer: Abebe Kebede");
    expect(text).toContain("91 122");
    expect(text).toContain("👉 <b>Suggested action:</b> Find this amount and reference in the bank statement");
    expect(text.indexOf("Suggested action")).toBeLessThan(text.indexOf("Open in admin"));
    expect(attachment).toEqual({ bucket: "payment-receipts", path: "orders/x/r.png" });
    expect(text.length).toBeLessThanOrEqual(CAPTION_LIMIT);
  });

  it("escapes customer-controlled text (no HTML/link injection)", () => {
    const evil = { ...order, payload: { ...order.payload, transaction_reference: '<a href="https://phish.example">Click</a> & <b>', items: [{ name: "<i>x</i>", quantity: 1 }] } };
    const { text } = buildMessage(evil, "");
    expect(text).not.toContain("<a href=\"https://phish");
    expect(text).toContain("&lt;a href=&quot;https://phish.example&quot;&gt;Click&lt;/a&gt; &amp; &lt;b&gt;");
    expect(text).toContain("• &lt;i&gt;x&lt;/i&gt; × 1");
    expect(esc("<script>")).toBe("&lt;script&gt;");
  });

  it("flags resubmissions and reused transaction references", () => {
    const { text } = buildMessage({ ...order, event_type: "payment_resubmitted", payload: { ...order.payload, resubmission: true, reference_seen_before: true } }, "");
    expect(text).toContain("PAYMENT RESUBMITTED");
    expect(text).toContain("also used on another order");
  });

  it("cancellation of a paid order warns about a refund", () => {
    const { text } = buildMessage({ id: 3, event_type: "order_cancelled", attachment_bucket: null, attachment_path: null, payload: { order_number: "ET-1", note: "Out of stock", refund_required: true } }, "");
    expect(text).toContain("ORDER CANCELLED");
    expect(text).toContain("refund is required");
  });

  it("truncates long messages on a line boundary", () => {
    const long = Array.from({ length: 400 }, (_, i) => `line ${i}`).join("\n");
    const out = truncate(long, 1024);
    expect(out.length).toBeLessThanOrEqual(1024);
    expect(out.endsWith("\n…")).toBe(true);
  });
});

describe("Telegram activity feed", () => {
  const row = (event_type: string, payload: Record<string, unknown>) => ({ id: 1, event_type, payload, attachment_bucket: null, attachment_path: null });
  it("every message carries its service and event name", () => {
    const m = buildMessage(row("new_order", { order_number: "ET-1", items: [], total_etb: 100 }), "https://shop.example");
    expect(m.text.split("\n")[1]).toBe("<i>Service: Payments · Type: Receipt uploaded — verify payment</i>");
  });
  it("security event: what, email, network, device, repeats, escaped", () => {
    const m = buildMessage(row("security_event", { kind: "admin_mfa_failed", email: "x<y>@example.com", network: "abcdef1234", device: "curl/8",
      repeats: 4, details: { where: "data_reset" }, at: "2026-11-20T07:00:00Z" }), "https://shop.example");
    expect(m.text).toContain("SECURITY: WRONG TWO-STEP CODE");
    expect(m.text).toContain("Service: Admin sign-in · Type: Wrong two-step code");
    expect(m.text).toContain("x&lt;y&gt;@example.com");
    expect(m.text).toContain("× 4");
    expect(m.text).toContain("Where: data_reset");
    expect(m.text).toContain("20.11.2026 08:00 (Warsaw time)");
  });
  it("high-risk alert, admin action and notification copy", () => {
    const a = buildMessage(row("security_alert", { email: "bad@example.com", score: 9, is_staff: true, last_kind: "admin_login_failed" }), "");
    expect(a.text).toContain("SECURITY ALERT");
    expect(a.text).toContain("STAFF account");
    const b = buildMessage(row("admin_action", { action: "email_blocked", entity_type: "security", entity_id: "bad@example.com", actor: "Owner", actor_user_id: "123456", role: "super_admin", metadata: { reason: "spam" } }), "");
    expect(b.text).toContain("ADMIN ACTION: EMAIL BLOCKED");
    expect(b.text).toContain("Service: Security · Type: Email blocked");
    expect(b.text).toContain("Action by: User ID 123456 (super admin)");
    expect(b.text).not.toContain("Owner");
    const staffEdit = buildMessage(row("admin_action", { action: "update", entity_type: "profiles", subject_user_id: "654321", actor_user_id: "123456", before: "", after: "" }), "").text;
    expect(staffEdit).toContain("Changed account: User ID 654321");
    expect(b.text).toContain("Reason: spam");
    const c = buildMessage(row("notification_copy", { channel: "push", event: "customer_order_confirmed", status: "dead", attempts: 4, error: "HTTP 410", to: "c@example.com", order_number: "ET-9" }), "");
    expect(c.text).toContain("FAILED: PAYMENT CONFIRMED");
    expect(c.text).toContain("Service: Phone notification · Type: Payment confirmed");
    expect(c.text).toContain("Error: HTTP 410");
  });
  it("promotion alerts and Excel copies", () => {
    const base = { title: "Holiday", code: "HOLI", discount: "15% off", audience: "Every customer", applies_to: "All products", active: true, by_user_id: "123456", at: "2026-11-23T10:00:00Z" };
    const a = buildMessage(row("promotion_alert", { ...base, change: "created" }), "https://abiye.example");
    for (const t of ["PROMOTION: CREATED", "Service: Promotions · Type: Created", "Action by User ID: 123456", "Code: HOLI", "Discount: 15% off", "Status: Active", "/admin/promotions"]) expect(a.text).toContain(t);
    const r = buildMessage(row("promotion_alert", { ...base, change: "revoked", active: false, reason: "Ended early" }), "");
    expect(r.text).toContain("PROMOTION: REVOKED");
    expect(r.text).toContain("Reason: Ended early");
    const u = buildMessage(row("promotion_alert", { ...base, change: "used", user_id: "654321", order_number: "ET-10050", original_etb: 1000, discount_etb: 150, total_etb: 850, payment_method: "wallet" }), "");
    for (const t of ["PROMOTION: CODE USED", "User ID: 654321", "Order: ET-10050", "Original price: 1,000 ETB", "Discount given: 150 ETB", "Price paid: <b>850 ETB</b>", "Paid with: Balance"]) expect(u.text).toContain(t);
    const x = buildMessage({ ...row("excel_export", { title: "Promotion uses", file_name: "promotions-2026-11-01_to_2026-11-23.xlsx", rows: 3, by_user_id: "123456", at: "2026-11-23T10:00:00Z" }),
      attachment_bucket: "excel-exports", attachment_path: "11111111-1111-1111-1111-111111111111.xlsx" }, "");
    for (const t of ["EXCEL EXPORT", "Service: Exports · Type: Excel: Promotion uses", "Action by User ID: 123456", "Rows: 3", "Suggested action"]) expect(x.text).toContain(t);
    expect(x.attachment).toEqual({ bucket: "excel-exports", path: "11111111-1111-1111-1111-111111111111.xlsx" });
    expect(x.text.length).toBeLessThanOrEqual(CAPTION_LIMIT);
  });
});

describe("shop / courier applications", () => {
  it("staff alert has the AP number, city and details but never the applicant's name or phone", () => {
    const shop = buildMessage({ id: 20, event_type: "partner_application", attachment_bucket: null, attachment_path: null,
      payload: { number: "AP-1001", kind: "shop", city: "Adama", business_name: "Corner <Shop>", has_licence: true, full_name: "Abebe", phone: "+251911223344" } }, "https://x").text;
    for (const t of ["AP-1001", "Adama", "Corner &lt;Shop&gt;", "/admin/applications?kind=shop"]) expect(shop).toContain(t);
    for (const t of ["Abebe", "+251911223344", "0911"]) expect(shop).not.toContain(t);
    const courier = buildMessage({ id: 21, event_type: "partner_application", attachment_bucket: null, attachment_path: null,
      payload: { number: "AP-1002", kind: "courier", city: "Addis Ababa", vehicle: "motorbike", has_licence: false } }, "https://x").text;
    for (const t of ["AP-1002", "Addis Ababa", "/admin/applications?kind=courier"]) expect(courier).toContain(t);
    expect(courier.toLowerCase()).toContain("motorbike");
  });
});

describe("engineering ticket for a caller (0142)", () => {
  it("names the caller by kind, User ID and order — never the phone", () => {
    const m = buildMessage({ id: 30, event_type: "internal_ticket", attachment_bucket: null, attachment_path: null,
      payload: { kind: "engineering", step: "created", number: "IT-1001", title: "App crashes", requester_user_id: "123456", ticket_id: "t1",
        caller: "courier", caller_user_id: "654321", order_number: "ET-20261217-0001", phone: "+251911223344" } }, "https://x").text;
    expect(m).toContain("Reported by");
    for (const t of ["Courier", "User ID 654321", "Order ET-20261217-0001", "phoned in"]) expect(m).toContain(t);
    expect(m).not.toContain("+251911223344");
    const plain = buildMessage({ id: 31, event_type: "internal_ticket", attachment_bucket: null, attachment_path: null,
      payload: { kind: "engineering", step: "created", number: "IT-1002", title: "x", requester_user_id: "123456", ticket_id: "t2" } }, "https://x").text;
    expect(plain).not.toContain("Reported by");
  });
});
