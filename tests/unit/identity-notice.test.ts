import { describe, expect, it } from "vitest";
import { buildCustomerEmail, type EmailContext } from "@/lib/email/templates";
import { buildPush } from "@/lib/push/templates";

const ctx: EmailContext = { appUrl: "https://shop.example", business: { en: "Abiye", am: "አብዬ" }, phone: "", address: { en: "", am: "" } };
const ev = "customer_identity_approved";

describe("selfie / ID document approved (0152)", () => {
  it("phone notification: which part, what is next, the right app", () => {
    const s = buildPush(ev, { part: "selfie", verified: false, other_status: "none", app: "customer", check_id: "c1" }, "en", "Abiye")!;
    expect(s.title).toBe("Selfie approved ✓");
    expect(s.body).toContain("send your ID document");
    expect(s.url).toBe("/account/verification");
    const d = buildPush(ev, { part: "document", verified: false, other_status: "pending", app: "courier", check_id: "c2" }, "en", "Abiye")!;
    expect(d.title).toBe("ID document approved ✓");
    expect(d.body).toContain("still checking your selfie");
    expect(d.url).toBe("/courier/verification");
    const v = buildPush(ev, { part: "document", verified: true, app: "shop", check_id: "c3" }, "en", "Abiye")!;
    expect(v.title).toBe("Identity verified ✓");
    expect(v.url).toBe("/business");
    expect(buildPush(ev, { part: "selfie", verified: true, app: "customer" }, "am", "Abiye")!.title).toContain("ተረጋግጧል");
    for (const m of [s, d, v]) { expect(m.title.length).toBeLessThanOrEqual(60); expect(m.body.length).toBeLessThanOrEqual(160); }
  });
  it("email: English, a button only for customers (couriers and shop users are told which app to open)", () => {
    const c = buildCustomerEmail({ event_type: ev, payload: { part: "selfie", verified: false, other_status: "none", app: "customer", name: "Abebe <b>K</b>" } }, ctx)!;
    expect(c.subject).toBe("Your selfie is approved");
    expect(c.html).toContain("Abebe, your selfie is approved");
    expect(c.text).toContain("https://shop.example/account/verification");
    expect(c.html).not.toContain("<b>K");
    const k = buildCustomerEmail({ event_type: ev, payload: { part: "document", verified: true, app: "courier" } }, ctx)!;
    expect(k.subject).toBe("Your identity is verified");
    expect(k.text).toContain("Open the Abiye courier app.");
    expect(k.text).not.toContain("https://shop.example/account");
  });
  it("rejected (0153): the reason, send a new one, the right app", () => {
    const r = "customer_identity_rejected";
    const s = buildPush(r, { part: "selfie", note: "Too dark", app: "courier", check_id: "c4" }, "en", "Abiye")!;
    expect(s.title).toBe("Selfie not accepted");
    expect(s.body).toBe("Reason: Too dark. Please send a new selfie.");
    expect(s.url).toBe("/courier/verification");
    const long = buildPush(r, { part: "document", note: "x".repeat(300), app: "customer" }, "en", "Abiye")!;
    expect(long.body.length).toBeLessThanOrEqual(160);
    expect(long.url).toBe("/account/verification");
    expect(buildPush(r, { part: "document", app: "shop" }, "am", "Abiye")!.title).toContain("አልተቀበለም");
    const e = buildCustomerEmail({ event_type: r, payload: { part: "document", note: "Blurred <i>photo</i>", app: "customer", name: "Abebe K" } }, ctx)!;
    expect(e.subject).toBe("Your ID document was not accepted");
    expect(e.html).toContain("Abebe, we could not accept your ID document");
    expect(e.html).toContain("<strong>Reason:</strong> Blurred &lt;i&gt;");
    expect(e.text).toContain("https://shop.example/account/verification");
    const k = buildCustomerEmail({ event_type: r, payload: { part: "selfie", app: "shop" } }, ctx)!;
    expect(k.text).toContain("Open the Abiye Business app and tap Verify.");
    expect(k.text).not.toContain("Reason:");
  });
  it("identity emails use the account-email design (like the password reset): steps, button into the right app", () => {
    const full = { ...ctx, courierUrl: "https://courier.example", businessUrl: "https://business.example" };
    const half = buildCustomerEmail({ event_type: ev, payload: { part: "selfie", verified: false, other_status: "pending", app: "courier" } }, full)!;
    expect(half.html).toContain("Identity check");
    expect(half.text).toContain("Selfie: Approved");
    expect(half.text).toContain("ID document: Checking");
    expect(half.text).toContain("See my verification: https://courier.example/courier/verification");
    const done = buildCustomerEmail({ event_type: ev, payload: { part: "document", verified: true, app: "shop", name: "Sara T" } }, full)!;
    expect(done.subject).toBe("Your identity is verified");
    expect(done.html).toContain("Sara, you&#39;re verified ✓");
    expect(done.text).toContain("Selfie: Approved");
    expect(done.text).toContain("Open Abiye Business: https://business.example/business");
    const no = buildCustomerEmail({ event_type: "customer_identity_rejected", payload: { part: "selfie", note: "Too dark", app: "customer" } }, full)!;
    expect(no.text).toContain("Selfie: Not accepted");
    expect(no.text).not.toContain("ID document: To send");
    expect(no.text).toContain("Send a new selfie: https://shop.example/account/verification");
    expect(no.html).toContain("You get this email because you asked Abiye to check your identity.");
    expect(no.html).not.toContain("placed an order");
  });
});
