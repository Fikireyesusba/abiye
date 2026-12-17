import "server-only";
import { ONLINE_PROVIDERS, type OnlineProviderId } from "./providers";
import type { OnlinePaymentProvider } from "./types";

const notConnected = (id: OnlineProviderId): OnlinePaymentProvider => {
  const fail = () => { throw new Error(`${ONLINE_PROVIDERS[id].label} is not connected yet`); };
  return {
    id,
    configured: () => ONLINE_PROVIDERS[id].envVars.every((k) => Boolean(process.env[k]?.trim())),
    startCheckout: async () => fail(),
    verify: async () => fail(),
    readWebhook: () => null,
  };
};

/**
 * The code for each provider. To connect one: write src/lib/payments/online/<id>.ts implementing OnlinePaymentProvider,
 * put it here, set `connected: true` in providers.ts, and test with the provider's test keys (see docs/ONLINE_PAYMENT.md).
 */
const PROVIDERS: Record<OnlineProviderId, OnlinePaymentProvider> = {
  chapa: notConnected("chapa"),
  telebirr: notConnected("telebirr"),
  santimpay: notConnected("santimpay"),
  arifpay: notConnected("arifpay"),
};

export function providerCode(id: OnlineProviderId): OnlinePaymentProvider {
  return PROVIDERS[id];
}

/** Ready to take real payments: its code is connected and its keys are in Vercel. */
export function providerReady(id: OnlineProviderId): boolean {
  return ONLINE_PROVIDERS[id].connected && PROVIDERS[id].configured();
}

/** Which keys are set (names → yes/no), for the admin page. Values are never read out. */
export function providerKeys(id: OnlineProviderId): { name: string; set: boolean }[] {
  return ONLINE_PROVIDERS[id].envVars.map((name) => ({ name, set: Boolean(process.env[name]?.trim()) }));
}
