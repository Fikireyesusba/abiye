import { describe, expect, it } from "vitest";
import { buildMessage } from "@/lib/telegram/format";
import { buildPush } from "@/lib/push/templates";

const details = {
  order_id: "11111111-2222-3333-4444-555555555555", order_number: "ET-20001", total_etb: 1200, payment_method: "bank_transfer",
  fulfillment: "delivery", city: "Addis Ababa", address: "Bole", customer_name: "Abebe Kebede", customer_phone: "+251911223344",
  shops: [{ name: "Corner <Shop>", phone: "+251922000000", address: "Piassa", status: "preparing", accepted: false, items: "2× Perfume" }],
};
const row = (event_type: string, extra: Record<string, unknown> = {}) =>
  ({ id: 1, event_type, attachment_bucket: null, attachment_path: null, payload: { ...details, ...extra } });

describe("Operations Telegram alerts", () => {
  it("a shop that has not accepted in time: order, shop and customer details", () => {
    const m = buildMessage(row("ops_shop_overdue", { hours: 6, late_shop: "Corner <Shop>" }), "https://x").text;
    for (const t of ["SHOP HAS NOT ACCEPTED (6 h)", "ET-20001", "Abebe Kebede", "Corner &lt;Shop&gt;", "not accepted", "2× Perfume", "Bole"]) expect(m).toContain(t);
    expect(m).toContain("+251 91 122 3344");
  });
  it("a shop cancellation shows the reason and that a refund is needed", () => {
    const m = buildMessage(row("ops_shop_cancelled", { reason: "Out of stock", cancelled_by_shop: "Corner <Shop>" }), "https://x").text;
    for (const t of ["SHOP CANCELLED THE ORDER", "Out of stock", "refund is needed", "Abebe Kebede"]) expect(m).toContain(t);
  });
  it("no courier accepted", () => {
    expect(buildMessage(row("ops_no_courier", { rung: 3 }), "https://x").text).toContain("NO COURIER ACCEPTED");
  });
  it("other staff messages still hide the customer's phone", () => {
    const m = buildMessage({ ...row("delivery_open"), payload: { ...details } }, "https://x").text;
    expect(m).not.toContain("Abebe Kebede");
  });
});

describe("Customer push for the order flow", () => {
  const base = { order_id: "11111111-2222-3333-4444-555555555555", order_number: "ET-20001" };
  it("shop accepted, courier assigned and cancelled with the shop's reason", () => {
    expect(buildPush("customer_order_accepted", base, "en", "Abiye")?.title).toContain("accepted");
    expect(buildPush("customer_order_courier", { ...base, courier_name: "Dawit" }, "en", "Abiye")?.body).toContain("Dawit");
    expect(buildPush("customer_order_cancelled", { ...base, note: "Cancelled by the shop (X): out of stock" }, "am", "Abiye")?.body).toContain("out of stock");
  });
});

describe("Account locked alert (3 wrong passwords)", () => {
  const lock = (payload: Record<string, unknown>) => buildMessage({ id: 2, event_type: "account_locked", attachment_bucket: null, attachment_path: null, payload }, "https://x").text;
  it("a customer: User ID only, never the email", () => {
    const m = lock({ user_id: "123456", account: "customer", where: "customer_login", failures: 3 });
    for (const t of ["ACCOUNT LOCKED", "Customer", "123456", "Shop sign-in", "tab=locked"]) expect(m).toContain(t);
    expect(m).not.toContain("Email:");
  });
  it("a courier: named by User ID only (no email)", () => {
    const m = lock({ user_id: "654321", account: "courier", email: "rider@gmail.com", where: "admin_login", failures: 3 });
    for (const t of ["Kind of account: Courier", "User ID: 654321", "Staff / courier / Business sign-in"]) expect(m).toContain(t);
    expect(m).not.toContain("rider@gmail.com");
    expect(m.match(/User ID: 654321/g)).toHaveLength(1);
  });
});
