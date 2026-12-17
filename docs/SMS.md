# SMS codes (later)

Phone accounts already work without SMS (migration 0089): a customer signs up with their +251 phone and a password,
the account waits for staff approval ("Under verification" — staff can call the number), and they sign in with the
phone (any format: 09…, 9…, +251…). Forgotten password: staff give a temporary password (Customers → person →
Manage → "Give a temporary password"); the customer must choose their own at the next sign-in.

## What is left for SMS

1. **Choose an SMS company** — a local Ethiopian gateway (e.g. AfroMessage, Ethio Telecom bulk SMS) is cheaper and
   delivers better than Twilio / Vonage. Open an account in its web dashboard and ask for a sender name ("Abiye").
2. **Keys** — its API token goes into Vercel (1–2 variables). Never in the chat.
3. **Build** (one round):
   - sign-up with phone: 6-digit code sent, entered before the account is created (then approval can become
     optional for verified phones);
   - forgot password with phone: code by SMS → choose a new password;
   - existing customers: confirm their phone once (one code) on the next sign-in;
   - protection: limits per number / device / day, a resend wait, a daily SMS budget, and a monitoring number for SMS volume.

Where it plugs in: `signUpWithPhone` and `requestPasswordReset` in `src/lib/account/actions.ts`; the hidden login
address helpers in `src/lib/account/phone-login.ts`.
