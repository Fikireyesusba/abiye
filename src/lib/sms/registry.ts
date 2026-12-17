import "server-only";
import { appendFileSync } from "node:fs";
import { SMS_PROVIDERS, type SmsProviderId } from "./providers";

/** One SMS company's code: send one text message to one +251 number. */
export interface SmsSender {
  id: SmsProviderId;
  /** All its keys are set in Vercel. */
  configured(): boolean;
  /** Send the text; throws when the company refused it. */
  send(to: string, text: string): Promise<{ messageId: string | null }>;
}

const notConnected = (id: SmsProviderId): SmsSender => ({
  id,
  configured: () => SMS_PROVIDERS[id].envVars.every((k) => Boolean(process.env[k]?.trim())),
  send: async () => { throw new Error(`${SMS_PROVIDERS[id].label} is not connected yet`); },
});

/**
 * Local tests only: SMS_DEV_OUTBOX=<file> writes each message to that file instead of sending it, and counts as
 * "connected". Never on Vercel (refused there even if the variable is set).
 */
const devOutbox = () => (!process.env.VERCEL && process.env.SMS_DEV_OUTBOX?.trim()) || null;
const devSender = (id: SmsProviderId, file: string): SmsSender => ({
  id,
  configured: () => true,
  send: async (to, text) => {
    appendFileSync(file, `${JSON.stringify({ at: new Date().toISOString(), to, text })}\n`);
    return { messageId: null };
  },
});

/**
 * The code for each company. To connect one: write src/lib/sms/<id>.ts implementing SmsSender, put it here, set
 * `connected: true` in providers.ts, and test it (see docs/SMS_VERIFICATION.md).
 */
const SENDERS: Record<SmsProviderId, SmsSender> = {
  afromessage: notConnected("afromessage"),
  geezsms: notConnected("geezsms"),
  twilio: notConnected("twilio"),
};

export function smsSender(id: SmsProviderId): SmsSender {
  const dev = devOutbox();
  return dev ? devSender(id, dev) : SENDERS[id];
}

/** Ready to send real codes: its code is connected and its keys are in Vercel. */
export function smsProviderReady(id: SmsProviderId): boolean {
  if (devOutbox()) return true;
  return SMS_PROVIDERS[id].connected && SENDERS[id].configured();
}

/** Which keys are set (names → yes/no), for the admin page. Values are never read out. */
export function smsProviderKeys(id: SmsProviderId): { name: string; set: boolean }[] {
  return SMS_PROVIDERS[id].envVars.map((name) => ({ name, set: Boolean(process.env[name]?.trim()) }));
}
