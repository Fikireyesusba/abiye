import type { OnlineProviderId } from "./providers";

/** What the website gives a provider to open its payment page. The amount always comes from the database. */
export interface CheckoutInput {
  txRef: string;
  amountEtb: number;
  orderNumber: string;
  customer: { email: string | null; name: string; phone: string | null };
  /** Where the provider sends the customer back to (we check the payment again there). */
  returnUrl: string;
  /** Where the provider sends its message (webhook). */
  webhookUrl: string;
  testMode: boolean;
}

/** The payment as the PROVIDER reports it when our server asks it directly (never taken from the browser). */
export interface VerifyResult {
  status: "paid" | "failed" | "cancelled" | "pending";
  amountEtb: number | null;
  currency: string | null;
  providerReference: string | null;
  /** Kept for staff (trimmed, no secrets). */
  data: Record<string, unknown>;
}

/**
 * One provider's code. Every provider implements the same three steps, so the rest of the website
 * (orders, notifications, admin) never changes when a provider is added.
 */
export interface OnlinePaymentProvider {
  id: OnlineProviderId;
  /** All its keys are set in Vercel. */
  configured(): boolean;
  /** Open a payment page at the provider; returns the address to send the customer to. */
  startCheckout(input: CheckoutInput): Promise<{ checkoutUrl: string }>;
  /** Ask the provider about this payment (server to server). */
  verify(txRef: string, testMode: boolean): Promise<VerifyResult>;
  /**
   * Check that a webhook really comes from the provider (signature) and read which payment it is about.
   * Returns null when the signature is wrong. The message is only a hint: the payment is always checked with verify().
   */
  readWebhook(rawBody: string, headers: Headers): { eventKey: string; txRef: string | null } | null;
}
