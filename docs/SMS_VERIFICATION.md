# SMS code verification (prepared, switched off)

Customers can create an account with a phone number instead of an email address. Today they sign in with **phone + password** and nothing is checked by SMS. Everything for SMS codes is built and tested, but it is **OFF** until an SMS company is connected.

## What changes when it is ON

For phone accounts only (email accounts never get an SMS):

| Moment | What the customer sees |
|---|---|
| **Sign up** with a phone (setting "Code at sign-up": yes) | After "Create account", a 6-digit code arrives by SMS. They type it to finish. The number is then marked **verified** (Admin → Account approvals shows "phone verified by SMS ✓"). With "Approve automatically" on, a verified new account is approved at once. |
| **Sign in** | The password is checked first: a wrong password never sends an SMS. Then: <br>• **New device only** (default): a code only on a phone/browser not used before. Ticking "Remember this device" skips the code there for 30 days (max 5 devices per account). <br>• **Every sign-in**: a code every time. |
| **Forgot password** | A code is sent; after typing it they choose a new password. (While OFF they are told to contact us for a temporary password.) |

If the SMS cannot be sent (company down, limit reached): **sign-up** still creates the account (it stays "Under verification" for staff to check, as today); **sign-in** and **forgot password** show "could not send the code, try again later". Sign-in deliberately does not skip the code, otherwise someone could use up the limits to get past it. If the SMS company is down for long, switch SMS verification **Off** on the admin page.

## Protection built in

- Codes are 6 digits, valid **5 minutes**, single use. Each code is tied to the browser that asked for it (a secret cookie), so a code alone is useless elsewhere.
- **5 wrong tries** and the code is locked; a new one must be requested.
- A new code can be asked for after **60 seconds**. The database allows at most **3 codes per number per 10 minutes**, **6 per number per day**, **10 per network per hour**, and the **daily total** set on the admin page (default 500), to cap the SMS bill.
- Codes are stored only as hashes and deleted after 30 days by the nightly maintenance job.
- Every rule is enforced in the database (`sms_code_issue`, `sms_code_check`), not just in the page.

## Admin page

Admin → Security → **SMS verification** (Super Admin only):

- status and last-24-hour numbers (sent, correct, locked, per purpose);
- the settings (company, Test/Live, testers, sign-in mode, code at sign-up, approve automatically, daily limit);
- the SMS companies, each with its Vercel key names (✓/✗, values never shown) and whether its code is connected.

**"On" cannot be chosen** until a company's code is connected and its keys are in Vercel.

**Test mode:** only the phone numbers listed under Testers (up to 20) get codes; everyone else continues as today. Use this first with your own number. **Live:** every phone account.

## SMS companies

| Company | Vercel keys | Notes |
|---|---|---|
| AfroMessage | `AFROMESSAGE_TOKEN`, `AFROMESSAGE_SENDER`, `AFROMESSAGE_IDENTIFIER_ID` | Ethiopian; Ethio Telecom and Safaricom numbers; needs a business account and an approved sender name. Recommended. |
| GeezSMS | `GEEZSMS_TOKEN`, `GEEZSMS_SENDER` | Ethiopian alternative. |
| Twilio | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM` | Can be opened from abroad; SMS to Ethiopia costs more and delivery is less reliable. |

Ask the company for its price per SMS to Ethiopian numbers. Every sign-up, new-device sign-in and password reset costs one SMS (or more with "Send a new code").

## Go-live steps (owner, browser only)

1. Open an account with the SMS company and get the sender name approved.
2. Tell the developer which company: its code is written in `src/lib/sms/<id>.ts` (implements `SmsSender`), added to `SENDERS` in `src/lib/sms/registry.ts`, and marked `connected: true` in `src/lib/sms/providers.ts`.
3. Put its keys in **Vercel → Settings → Environment Variables** (names above), then redeploy. Never paste keys in chat.
4. Admin → SMS verification: choose the company, **Test mode**, add your own number as a tester, switch **On**, save.
5. Sign up / sign in / forgot password with your number and check the codes arrive.
6. Switch to **Live**.

To switch off at any time: choose **Off** and save. Customers go back to phone + password at once.

## For developers

- DB: `supabase/migrations/20261231000138_sms_verification.sql` (`sms_settings`, `sms_codes`, `customer_trusted_devices`, `customer_accounts.phone_verified_at`); test `supabase/db-tests/99zzzzzzzz_sms_verification_test.sql`.
- App: `src/lib/sms/` (providers, registry, service), `src/lib/account/sms-actions.ts`, gates in `src/lib/account/actions.ts`, page `/account/verify`, admin `src/app/admin/(panel)/sms-verification/`.
- Local testing: `SMS_DEV_OUTBOX=/tmp/sms-outbox.log` writes messages to that file instead of sending (refused on Vercel). E2E: `tests/e2e/sms-verification.smoke.cjs`.

## Codes by email, and couriers / shop users (0181)

- The same code service also sends **codes by email** (`code_issue(channel => 'email', …)`), which work without an SMS company: email sign-up (confirm the address with a code), **Forgot password** for customers, couriers and shop users (email or phone; a phone without live SMS gets the code at the account's email).
- Limits: 3 codes per address per 10 minutes, 10 per network per hour; the daily SMS limit counts SMS only. Email codes last 10 minutes, SMS codes 5.
- **Couriers and shop users** have no authenticator app any more: password, then a 6-digit code on a new phone (`app_session_verify`, remembered 30 days, or fingerprint). Office staff keep the authenticator (aal2).
- Once an SMS company is connected and SMS is **Live**, these codes go by SMS to phone accounts automatically.
- Email look: `src/lib/email/branded.ts`; the Supabase Auth templates in `supabase/templates/` are generated by `node --experimental-strip-types scripts/email-templates.mjs` (a unit test checks they are up to date).
