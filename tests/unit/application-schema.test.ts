import { describe, expect, it } from "vitest";
import { applicationSchema } from "@/lib/validation/application";

const base = { locale: "en", fullName: "Abebe Kebede", phone: "0911223344", city: "Addis Ababa", hasLicence: true, consent: true };

describe("application form", () => {
  it("accepts a shop with a business name and a courier with a vehicle", () => {
    const shop = applicationSchema.safeParse({ ...base, kind: "shop", businessName: "Corner", products: "Phones" });
    expect(shop.success).toBe(true);
    if (shop.success) expect(shop.data.phone).toBe("+251911223344");
    expect(applicationSchema.safeParse({ ...base, kind: "courier", vehicle: "motorbike" }).success).toBe(true);
  });
  it("rejects missing shop name / vehicle, bad phone, bad email and no consent", () => {
    expect(applicationSchema.safeParse({ ...base, kind: "shop", businessName: "" }).success).toBe(false);
    expect(applicationSchema.safeParse({ ...base, kind: "courier" }).success).toBe(false);
    expect(applicationSchema.safeParse({ ...base, kind: "courier", vehicle: "plane" }).success).toBe(false);
    expect(applicationSchema.safeParse({ ...base, kind: "courier", vehicle: "car", phone: "12345" }).success).toBe(false);
    expect(applicationSchema.safeParse({ ...base, kind: "courier", vehicle: "car", email: "nope" }).success).toBe(false);
    expect(applicationSchema.safeParse({ ...base, kind: "courier", vehicle: "car", consent: false }).success).toBe(false);
  });
});
