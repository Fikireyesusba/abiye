/**
 * Online payment providers in Ethiopia that the website is prepared for (Admin → Online payment).
 * This file is safe for the browser: names and what each one takes — never keys.
 * `connected` becomes true only when the provider's code (src/lib/payments/online/<id>.ts) is written and tested
 * with the provider's test keys; until then the Super Admin cannot switch online payment on for it.
 */
export const ONLINE_PROVIDER_IDS = ["chapa", "telebirr", "santimpay", "arifpay"] as const;
export type OnlineProviderId = (typeof ONLINE_PROVIDER_IDS)[number];

export interface OnlineProviderInfo {
  id: OnlineProviderId;
  label: string;
  /** What customers can pay with through it. */
  methods: string;
  /** Vercel environment variables it needs (names only; values are never shown). */
  envVars: readonly string[];
  connected: boolean;
  note: string;
}

export const ONLINE_PROVIDERS: Record<OnlineProviderId, OnlineProviderInfo> = {
  chapa: {
    id: "chapa", label: "Chapa", methods: "telebirr, CBE Birr, M-Pesa, bank and card payments",
    envVars: ["CHAPA_SECRET_KEY", "CHAPA_WEBHOOK_SECRET"], connected: false,
    note: "Recommended first: one connection covers most ways Ethiopians pay. Test keys are available after sign-up.",
  },
  telebirr: {
    id: "telebirr", label: "telebirr (direct)", methods: "telebirr",
    envVars: ["TELEBIRR_APP_ID", "TELEBIRR_APP_KEY", "TELEBIRR_MERCHANT_CODE", "TELEBIRR_PRIVATE_KEY"], connected: false,
    note: "Direct with Ethio Telecom: needs a merchant agreement. Can be added later next to Chapa.",
  },
  santimpay: {
    id: "santimpay", label: "SantimPay", methods: "telebirr, CBE Birr, bank and card payments",
    envVars: ["SANTIMPAY_MERCHANT_ID", "SANTIMPAY_PRIVATE_KEY"], connected: false, note: "Alternative to Chapa.",
  },
  arifpay: {
    id: "arifpay", label: "ArifPay", methods: "telebirr, CBE Birr, bank and card payments",
    envVars: ["ARIFPAY_API_KEY"], connected: false, note: "Alternative to Chapa.",
  },
};

export const isOnlineProviderId = (v: unknown): v is OnlineProviderId => ONLINE_PROVIDER_IDS.includes(v as OnlineProviderId);
