import { describe, expect, it } from "vitest";
import { buildCustomerEmail, type EmailContext } from "@/lib/email/templates";

const ctx: EmailContext = { appUrl: "https://shop.example", business: { en: "Abiye", am: "አብዬ" }, phone: "+251911223344", address: { en: "Bole, Addis Ababa", am: "ቦሌ" } };
const order = { order_id: "11111111-1111-1111-1111-111111111111", order_number: "ET-10042", total_etb: 1530, fulfillment: "pickup" };
const EVENTS = [
  "customer_order_placed", "customer_order_confirmed", "customer_order_payment_rejected", "customer_order_ready_for_pickup",
  "customer_order_out_for_delivery", "customer_order_completed", "customer_order_cancelled", "customer_order_expired",
];

describe("customer emails", () => {
  it("builds every event in English only (no Amharic since 2026-11-23) with a link", () => {
    for (const event_type of EVENTS) {
      const e = buildCustomerEmail({ event_type, payload: { ...order } }, ctx);
      expect(e, event_type).not.toBeNull();
      expect(e!.html).toContain('lang="en"');
      expect(e!.html).not.toContain('lang="am"');
      expect((e!.html + e!.subject + e!.text).match(/.{0,30}[\u1200-\u137F]+/)?.[0] ?? null, event_type).toBeNull();
      expect(e!.text).toContain("https://shop.example/");
      expect(e!.subject.length).toBeLessThanOrEqual(200);
    }
  });
  it("order placed: amount, bank details, deadline and receipt link", () => {
    const e = buildCustomerEmail({ event_type: "customer_order_placed", payload: { ...order, payment_due_at: "2026-11-20T09:00:00Z",
      bank: { bank_name: "CBE", account_holder: "Abiye Trading", account_number: "1000123456789" } } }, ctx)!;
    expect(e.subject).toContain("ET-10042");
    expect(e.subject).toContain("1,530");
    expect(e.html).toContain("1000123456789");
    expect(e.html).toContain("Abiye Trading");
    expect(e.html).toContain("/order-success/11111111-1111-1111-1111-111111111111");
    expect(e.text).toContain("10:00"); // 09:00 UTC = 10:00 Warsaw time (winter)
  });
  it("escapes everything that comes from data", () => {
    const e = buildCustomerEmail({ event_type: "customer_order_payment_rejected", payload: { ...order, note: '<script>alert("x")</script> & co' } }, ctx)!;
    expect(e.html).not.toContain("<script>");
    expect(e.html).toContain("&lt;script&gt;");
    expect(e.text).toContain('<script>alert("x")</script> & co'); // plain text is not HTML
  });
  it("unknown events are ignored", () => {
    expect(buildCustomerEmail({ event_type: "something_else", payload: {} }, ctx)).toBeNull();
  });
});

describe("stock emails", () => {
  const product = { product_id: "33333333-3333-3333-3333-333333333333", name: "Phone charger <fast>", name_am: "የስልክ ቻርጀር", sku: "CH-1", slug: "phone-charger", stock: 3, threshold: 5 };
  it("back in stock: English with a product link, escaped", () => {
    const e = buildCustomerEmail({ event_type: "customer_back_in_stock", payload: product }, ctx)!;
    expect(e.subject).toContain("Back in stock");
    expect(e.html).not.toContain('lang="am"');
    expect(e.html).toContain("https://shop.example/products/phone-charger");
    expect(e.html).toContain("Phone charger &lt;fast&gt;");
    expect(e.html).toContain("asked us to");
  });
  it("staff low-stock / sold-out alerts: English, admin link, staff footer", () => {
    const low = buildCustomerEmail({ event_type: "staff_low_stock", payload: product }, ctx)!;
    expect(low.subject).toBe("Low stock: Phone charger <fast> (3 left)"); // subjects are plain text
    expect(low.html).not.toContain('lang="am"');
    expect(low.html).toContain("/admin/products/33333333-3333-3333-3333-333333333333");
    expect(low.html).toContain("Staff alert");
    const out = buildCustomerEmail({ event_type: "staff_out_of_stock", payload: { ...product, stock: 0 } }, ctx)!;
    expect(out.subject).toContain("Sold out");
  });
});

describe("personal discount email", () => {
  it("shows the code, discount, minimum, expiry and note (English)", () => {
    const e = buildCustomerEmail({ event_type: "customer_promo_gift", payload: {
      code: "MEKDES-7K2Q", discount_type: "fixed", discount_value: 150, min_order_etb: 1000, ends_at: "2026-12-04T09:00:00Z",
      note: "Thank you <3", name: "Mekdes Alemu" } }, ctx)!;
    expect(e.subject).toBe("A discount just for you: MEKDES-7K2Q");
    expect(e.html).toContain("MEKDES-7K2Q");
    expect(e.html).toContain("Mekdes, here is a discount just for you");
    expect(e.html).toContain("Thank you &lt;3");
    expect(e.html).not.toContain('lang="am"');
    expect(e.text).toMatch(/orders from 1,000/);
    expect(e.text).toContain("Valid until");
    const pct = buildCustomerEmail({ event_type: "customer_promo_gift", payload: { code: "GIFT-AB23", discount_type: "percent", discount_value: 10, min_order_etb: 0 } }, ctx)!;
    expect(pct.html).toContain("10% off");
    expect(pct.text).not.toContain("orders from");
  });
  it("payment approved: names the partner shop of each item (escaped)", () => {
    const e = buildCustomerEmail({ event_type: "customer_order_confirmed", payload: { ...order, fulfillment: "delivery",
      sellers: [{ shop: "Bole <Gadgets>", items: [{ name_en: "Leather case", name_am: "መያዣ", quantity: 2 }] }] } }, ctx)!;
    expect(e.html).toContain("<strong>Bole &lt;Gadgets&gt;</strong> — 2× Leather case");
    expect(e.html).toContain("2× Leather case");
    expect(e.text).toContain("partner shops");
    const plain = buildCustomerEmail({ event_type: "customer_order_confirmed", payload: { ...order, fulfillment: "delivery" } }, ctx)!;
    expect(plain.html).not.toContain("Sold by");
  });

  it("shop bank change: shop, bank and last 4 digits only, escaped", () => {
    const e = buildCustomerEmail({ event_type: "shop_bank_changed", payload: { shop: "A&B <Shop>", bank: "Dashen", account_ending: "3333", changed_by: "Owner" } }, ctx)!;
    expect(e.subject).toContain("A&B <Shop>: bank account changed");
    expect(e.html).toContain("A&amp;B &lt;Shop&gt;");
    expect(e.html).not.toContain("<Shop>");
    expect(e.html).toContain("ending <strong>3333</strong>");
    expect(e.html).toContain("call the Abiye office");
  });
  it("partner request answered: number, status and note, escaped", () => {
    const e = buildCustomerEmail({ event_type: "partner_request_decided", payload: { number: "RQ-1001", kind: "Bank account change", status: "rejected", note: "Call <us>", shop: "S" } }, ctx)!;
    expect(e.subject).toContain("Request RQ-1001 was not approved");
    expect(e.html).toContain("Call &lt;us&gt;");
  });
});

describe("account code emails and Supabase templates (0181)", () => {
  it("code email: the code big, escaped, with the security note and a plain-text part", async () => {
    const { buildCodeEmail } = await import("../../src/lib/email/branded");
    const m = buildCodeEmail("042917", "reset", { business: "Abiye <b>", appUrl: "https://www.abiye.site", minutes: 10 });
    expect(m.subject).toBe("042917 — Abiye <b>: reset your password");
    expect(m.html).toContain(">042917<");
    expect(m.html).toContain("Abiye &lt;b&gt;");
    expect(m.html).not.toContain("Abiye <b>");
    expect(m.html).toContain("10 minutes");
    expect(m.text).toContain("Your code: 042917");
    for (const p of ["signup", "signin", "device"] as const) expect(buildCodeEmail("111111", p, { business: "Abiye", appUrl: "https://x.y", minutes: 10 }).html).toContain(">111111<");
  });

  it("supabase/templates are generated from the same design (npm: node --experimental-strip-types scripts/email-templates.mjs)", async () => {
    const { readFileSync } = await import("node:fs");
    const { authTemplates } = await import("../../src/lib/email/branded");
    for (const t of authTemplates()) {
      const file = readFileSync(`supabase/templates/${t.file}`, "utf8");
      expect(file, `${t.file} is out of date`).toBe(t.html);
      expect(file).toContain("{{ .TokenHash }}");
      expect(file).toContain("{{ .SiteURL }}/auth/confirm");
    }
  });
});

describe("email verification and activation (0192)", () => {
  it("Supabase email change + magic link templates: the right link types; config.toml uses them", async () => {
    const { readFileSync } = await import("node:fs");
    const { authTemplates } = await import("../../src/lib/email/branded");
    const byFile = Object.fromEntries(authTemplates().map((t) => [t.file, t]));
    expect(byFile["email_change.html"].html).toContain("type=email_change");
    expect(byFile["email_change.html"].html).toContain("{{ .NewEmail }}");
    expect(byFile["magic_link.html"].html).toContain("type=email&");
    const config = readFileSync("supabase/config.toml", "utf8");
    for (const f of ["email_change.html", "magic_link.html"]) expect(config).toContain(`./supabase/templates/${f}`);
  });

  it("activation email: a button with the one-time link, the app named, the name escaped, no password", async () => {
    const { buildActivationEmail, buildCodeEmail } = await import("../../src/lib/email/branded");
    const link = "https://www.abiye.site/auth/confirm?token_hash=abc&type=invite&app=courier";
    const m = buildActivationEmail("courier", { name: "Abebe <i>Kebede</i>", link }, { business: "Abiye", appUrl: "https://www.abiye.site" });
    expect(m.subject).toBe("Activate your Abiye account");
    expect(m.html).toContain(`href="${link}"`);
    expect(m.html).toContain("Activate my account");
    expect(m.html).toContain("courier app");
    expect(m.html).toContain("Abebe, your account");
    expect(m.html).not.toContain("<i>");
    expect(m.html).not.toMatch(/temporary password/i);
    expect(m.text).toContain(link);
    expect(buildActivationEmail("staff", { link }, { business: "Abiye", appUrl: "https://x.y" }).html).toContain("staff portal");
    expect(buildCodeEmail("123456", "verify", { business: "Abiye", appUrl: "https://x.y", minutes: 10 }).subject).toContain("verify your email");
  });
});
