import { describe, expect, it } from "vitest";
import { assetLinks } from "@/lib/pwa/asset-links";
import { pathAllowed } from "@/lib/security/hosts";

const FP = Array.from({ length: 32 }, (_, i) => (i * 7 % 256).toString(16).padStart(2, "0").toUpperCase()).join(":");

describe("Android app link (assetlinks.json)", () => {
  it("names the address's own app from the Vercel settings", () => {
    const env = { ANDROID_APP_COURIER: "site.abiye.courier.twa", ANDROID_CERT_COURIER: `${FP.toLowerCase()}, ${FP}` };
    const [link] = assetLinks("courier", env);
    expect(link.target.package_name).toBe("site.abiye.courier.twa");
    expect(link.target.sha256_cert_fingerprints).toEqual([FP, FP]);
    expect(link.relation).toEqual(["delegate_permission/common.handle_all_urls"]);
    expect(assetLinks("business", env)).toEqual([]); // another address: not this app
  });
  it("empty when not set or not valid", () => {
    expect(assetLinks("courier", {})).toEqual([]);
    expect(assetLinks("courier", { ANDROID_APP_COURIER: "not a package", ANDROID_CERT_COURIER: FP })).toEqual([]);
    expect(assetLinks("courier", { ANDROID_APP_COURIER: "site.abiye.courier", ANDROID_CERT_COURIER: "AB:CD" })).toEqual([]);
  });
  it("every address serves it", () => {
    for (const s of ["customer", "courier", "business", "staff", "super", "hr", "service"] as const) expect(pathAllowed(s, "/.well-known/assetlinks.json")).toBe(true);
  });
});
