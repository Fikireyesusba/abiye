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
    expect(e.html).toContain("Abebe, we could not accept your ID document.");
    expect(e.html).toContain("Reason: Blurred &lt;i&gt;");
    expect(e.text).toContain("https://shop.example/account/verification");
    const k = buildCustomerEmail({ event_type: r, payload: { part: "selfie", app: "shop" } }, ctx)!;
    expect(k.text).toContain("Open the Abiye Business app and tap Verify.");
    expect(k.text).not.toContain("Reason:");
  });
});
