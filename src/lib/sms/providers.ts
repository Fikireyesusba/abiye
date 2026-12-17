/**
 * SMS companies the website is prepared for (Admin → SMS verification). Safe for the browser: names and the Vercel key
 * NAMES only. `connected` becomes true only when the company's code (src/lib/sms/<id>.ts) is written and tested; until
 * then the Super Admin cannot switch SMS verification on with it.
 */
export const SMS_PROVIDER_IDS = ["afromessage", "geezsms", "twilio"] as const;
export type SmsProviderId = (typeof SMS_PROVIDER_IDS)[number];

export interface SmsProviderInfo {
  id: SmsProviderId;
  label: string;
  envVars: readonly string[];
  connected: boolean;
  note: string;
}

export const SMS_PROVIDERS: Record<SmsProviderId, SmsProviderInfo> = {
  afromessage: {
    id: "afromessage", label: "AfroMessage", envVars: ["AFROMESSAGE_TOKEN", "AFROMESSAGE_SENDER", "AFROMESSAGE_IDENTIFIER_ID"], connected: false,
    note: "Ethiopian SMS company (Ethio Telecom and Safaricom numbers). Needs an Ethiopian business account and an approved sender name.",
  },
  geezsms: {
    id: "geezsms", label: "GeezSMS", envVars: ["GEEZSMS_TOKEN", "GEEZSMS_SENDER"], connected: false,
    note: "Ethiopian SMS company. Alternative to AfroMessage.",
  },
  twilio: {
    id: "twilio", label: "Twilio", envVars: ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_FROM"], connected: false,
    note: "International; sign-up from abroad is possible, but SMS to Ethiopia costs more and delivery is less reliable.",
  },
};

export const isSmsProviderId = (v: unknown): v is SmsProviderId => SMS_PROVIDER_IDS.includes(v as SmsProviderId);
