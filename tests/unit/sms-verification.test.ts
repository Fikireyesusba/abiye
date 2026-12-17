import { readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { SMS_PROVIDERS, SMS_PROVIDER_IDS, isSmsProviderId } from "@/lib/sms/providers";
import { smsProviderKeys, smsProviderReady, smsSender } from "@/lib/sms/registry";
import { codeHash, maskPhone, newCode, resendWaitSeconds } from "@/lib/sms/service";

const saved = { ...process.env };
afterEach(() => { process.env = { ...saved }; });

describe("SMS verification groundwork", () => {
  it("knows the SMS companies and rejects anything else", () => {
    expect(SMS_PROVIDER_IDS).toEqual(["afromessage", "geezsms", "twilio"]);
    expect(isSmsProviderId("twilio")).toBe(true);
    expect(isSmsProviderId("none")).toBe(false);
    expect(isSmsProviderId("__proto__")).toBe(false);
  });

  it("no company is connected yet, so none can be switched on, even with keys", async () => {
    delete process.env.SMS_DEV_OUTBOX;
    for (const id of SMS_PROVIDER_IDS) {
      expect(SMS_PROVIDERS[id].connected).toBe(false);
      for (const k of SMS_PROVIDERS[id].envVars) process.env[k] = "x";
      expect(smsProviderReady(id)).toBe(false);
      await expect(smsSender(id).send("+251911223344", "hi")).rejects.toThrow(/not connected/);
    }
  });

  it("shows which key names are set, never their values", () => {
    process.env.AFROMESSAGE_TOKEN = "secret-value";
    delete process.env.AFROMESSAGE_SENDER;
    const keys = smsProviderKeys("afromessage");
    expect(keys).toContainEqual({ name: "AFROMESSAGE_TOKEN", set: true });
    expect(keys).toContainEqual({ name: "AFROMESSAGE_SENDER", set: false });
    expect(JSON.stringify(keys)).not.toContain("secret-value");
  });

  it("the local test outbox works only off Vercel", async () => {
    const file = join(tmpdir(), `sms-outbox-${process.pid}.log`);
    process.env.SMS_DEV_OUTBOX = file;
    delete process.env.VERCEL;
    expect(smsProviderReady("geezsms")).toBe(true);
    await smsSender("geezsms").send("+251911223344", "Your code 123456");
    expect(readFileSync(file, "utf8")).toContain("123456");
    rmSync(file, { force: true });
    process.env.VERCEL = "1";
    expect(smsProviderReady("geezsms")).toBe(false);
  });

  it("codes are 6 digits, hashed with the per-challenge secret, and phones are masked", () => {
    for (let i = 0; i < 50; i++) expect(newCode()).toMatch(/^\d{6}$/);
    expect(codeHash("s1", "123456")).toMatch(/^[0-9a-f]{64}$/);
    expect(codeHash("s1", "123456")).not.toBe(codeHash("s2", "123456"));
    expect(maskPhone("+251911223344")).toBe("+251 91 *** **44");
    expect(maskPhone("junk")).toBe("***");
  });

  it("a new code can be asked for after a minute", () => {
    expect(resendWaitSeconds(new Date().toISOString())).toBeGreaterThan(55);
    expect(resendWaitSeconds(new Date(Date.now() - 120_000).toISOString())).toBe(0);
  });
});
