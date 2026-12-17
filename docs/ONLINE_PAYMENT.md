# Online payment (Ethiopia): prepared, switched off

The website is ready for online payment: telebirr, CBE Birr, M-Pesa and cards, through a provider such as **Chapa**.
It stays **OFF** until a provider is connected. Until then customers pay by bank transfer, as they do today.

- Admin → Finance → **Online payment** (Super Admin only) shows the status, the providers and recent online payments.
- Database: migration `20261231000136_online_payment_groundwork.sql`.

## How it works

1. The customer opens their order and clicks **Pay online**. The button appears only when online payment is ON and the provider is ready.
2. The database (`customer_start_online_payment`) checks that the order is theirs and still payable. It creates a payment attempt with a unique reference (`ABY-<order>-<random>`) and the amount **from the order total in the database**. The browser never sends an amount.
3. The provider's code opens the provider's payment page, and the customer pays there.
4. The provider tells us about the payment in two ways: a webhook (`/api/payments/webhook/<provider>`) and the customer coming back (`/api/payments/return/<provider>`). Neither message is trusted on its own. Our server always **asks the provider directly** (server to server) how the payment stands.
5. `confirm_online_payment` (database, service role only) marks the order paid **only if the paid amount equals the order total**. It uses the same result as a staff "Verify payment": confirmed, verified, the same notifications and the same courier assignment. In any other case (wrong amount, order cancelled or expired meanwhile), it marks the payment **needs review**, alerts the Payments Telegram group and does **not** confirm the order.
6. Repeats are safe. Each webhook message is stored once (`payment_webhook_events`), and confirming twice returns `already_paid`.

## Go live: owner steps (browser only)

1. **Merchant account.** Sign up with Chapa (chapa.co) as a business. You will need:
   - the trade licence;
   - the TIN;
   - the business bank account for payouts.

   Chapa gives you **test keys** straight away. **Live keys** come after approval.
2. **Connect the code.** A developer does this once, using the test keys (see the next section).
3. **Keys in Vercel.** Go to Vercel → Project → Settings → Environment Variables and add the names below. Then redeploy. Never paste keys in chat or email.

   | Provider | Variables |
   |---|---|
   | Chapa | `CHAPA_SECRET_KEY`, `CHAPA_WEBHOOK_SECRET` |
   | telebirr (direct) | `TELEBIRR_APP_ID`, `TELEBIRR_APP_KEY`, `TELEBIRR_MERCHANT_CODE`, `TELEBIRR_PRIVATE_KEY` |
   | SantimPay | `SANTIMPAY_MERCHANT_ID`, `SANTIMPAY_PRIVATE_KEY` |
   | ArifPay | `ARIFPAY_API_KEY` |

   The admin page shows ✓ or ✗ for each key name. It never shows the values.
4. **Webhook.** In the provider's dashboard, set the webhook URL to `https://abiye.site/api/payments/webhook/chapa`. Use the same secret as `CHAPA_WEBHOOK_SECRET`.
5. **Test.** Open Admin → Online payment. Add your own customer account under **Testers** (in Test mode only testers see "Pay online"). Then choose Chapa, **Test** mode and **On**. Place a small order and pay it with Chapa's test details. The order should turn *Confirmed* by itself and appear under "Recent online payments".
6. **Live.** Replace the test keys with the live keys in Vercel and redeploy. Then choose **Live** on the admin page. Watch the first real payments.
7. **Something wrong?** Choose **Off**. Customers immediately go back to bank transfer only, and orders already paid are not affected.

## Connecting a provider (developer)

Each provider is one file that implements `OnlinePaymentProvider` (`src/lib/payments/online/types.ts`):

- `startCheckout(input)`: create the payment at the provider and return its `checkoutUrl` (must be https). Use the given `txRef`, `amountEtb`, `returnUrl` and `webhookUrl`.
- `verify(txRef, testMode)`: ask the provider's API for this payment. Return `paid`, `failed`, `cancelled` or `pending`, together with the **amount and currency the provider reports**.
- `readWebhook(rawBody, headers)`: check the signature (for Chapa, an HMAC with `CHAPA_WEBHOOK_SECRET`; compare in constant time). Return `{ eventKey, txRef }`, or `null` when the signature is wrong.

Then:

1. Create `src/lib/payments/online/<id>.ts`.
2. Put it in `PROVIDERS` in `registry.ts` in place of `notConnected("<id>")`.
3. Set `connected: true` in `providers.ts`.
4. Update `tests/unit/online-payment.test.ts`. It currently checks that nothing is connected.
5. Test with the provider's test keys before switching on.

The provider's host must be allowed in the CSP only if the browser loads something from it. A redirect to its payment page needs no CSP change.

## Payments that need review

Go to Payments → **Online payments**, or the order's **Payment** tab. Staff with "verify payments" choose one of:

- **Confirm**: the money arrived; the order is confirmed. A bank receipt still waiting for that order is closed.
- **Refunded**: the money was returned in the provider's dashboard.

A note is always required. An order that is cancelled, expired or already paid cannot be confirmed: refund it instead.

## Later

- Telegram messages for online payments (wording, "Paid with: Online").
- Refunds of online payments go through the provider's dashboard. Record them with the existing refund tool (method "Other", with the provider's reference). The refund panel shows this hint for online-paid orders.
- Wallet top-ups by online payment: same pattern, not prepared yet.
