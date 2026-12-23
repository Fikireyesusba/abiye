Codes by SMS for phone accounts (Super Admin).

> **Codes by email work now, without an SMS company** (0181): new email accounts confirm their address with a 6-digit code, and customers, couriers and shop users reset their password with a code (by email, or by SMS once SMS is live — with a phone number too). Couriers and shop users get a code when they sign in on a new phone. This page only switches the **SMS** codes.

![SMS verification](sms-verification)

## Settings

- **Mode** — **Off — phone + password only**, **Test — only the tester numbers below get codes**, or **Live — every phone account**.
- **Tester numbers (test mode, max 20)** — one per line, +251 9…
- **Code at sign-in** — **Only on a new device (remembered 30 days)** (fewer SMS, recommended) or **Every sign-in** (safest).
- **Code when creating an account** — confirm the number before the first sign-in.
- **Approve new phone accounts** — **Staff approve them** (in [Account approvals](help:approvals)) or **Automatically once the number is verified by code**.
- **Daily limit** — all SMS per 24 hours; protects against SMS fraud costs.

Numbers at the top: codes sent (24 h), entered correctly, **Locked (5 wrong tries)**, daily limit used.

## SMS companies

Each company shows **Connected** or **Not yet**. Keys go only in Vercel.

## How to go live

Add the keys in Vercel, test with tester numbers, then choose Live.
