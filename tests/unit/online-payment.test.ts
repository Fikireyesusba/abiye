import { afterEach, describe, expect, it } from "vitest";
import { ONLINE_PROVIDERS, ONLINE_PROVIDER_IDS, isOnlineProviderId } from "@/lib/payments/online/providers";
import { providerCode, providerKeys, providerReady } from "@/lib/payments/online/registry";

const saved = { ...process.env };
afterEach(() => { process.env = { ...saved }; });

describe("online payment groundwork", () => {
  it("knows the Ethiopian providers and rejects anything else", () => {
    expect(ONLINE_PROVIDER_IDS).toEqual(["chapa", "telebirr", "santimpay", "arifpay"]);
    expect(isOnlineProviderId("chapa")).toBe(true);
    expect(isOnlineProviderId("none")).toBe(false);
    expect(isOnlineProviderId("__proto__")).toBe(false);
  });

  it("no provider is connected yet, so none can be switched on — even with keys set", () => {
    for (const id of ONLINE_PROVIDER_IDS) {
      expect(ONLINE_PROVIDERS[id].connected).toBe(false);
      for (const k of ONLINE_PROVIDERS[id].envVars) process.env[k] = "test-value";
      expect(providerCode(id).configured()).toBe(true);
      expect(providerReady(id)).toBe(false);
    }
  });

  it("placeholders never take a payment and reject every webhook", async () => {
    const chapa = providerCode("chapa");
    await expect(chapa.verify("ABY-TEST-123456", true)).rejects.toThrow(/not connected/);
    await expect(chapa.startCheckout({} as never)).rejects.toThrow(/not connected/);
    expect(chapa.readWebhook("{}", new Headers())).toBeNull();
  });

  it("shows key names and whether they are set, never the values", () => {
    delete process.env.CHAPA_SECRET_KEY;
    process.env.CHAPA_WEBHOOK_SECRET = "super-secret-value";
    const keys = providerKeys("chapa");
    expect(keys).toEqual([{ name: "CHAPA_SECRET_KEY", set: false }, { name: "CHAPA_WEBHOOK_SECRET", set: true }]);
    expect(JSON.stringify(keys)).not.toContain("super-secret-value");
  });
});
