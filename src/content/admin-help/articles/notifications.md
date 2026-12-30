Messages the system sends: Telegram groups, shop bot, customer emails and phone notifications, receipts and monitoring.

![Notifications](notifications)

## Messages

Every message sent, by category (each Telegram group, **Shops**, **Customer messages**), with its status. The page opens on the first category with a failed message. Search by order or job number, email, event or error. **Retry** a failed message. **Clear these notifications** removes sent / failed ones for a date range, only after their Excel export was downloaded.

## Telegram groups & alerts

What each staff group gets:

- **A. Support tickets** — new tickets, replies and ratings, accounts to approve, applications, internal requests.
- **B. Orders** — new paid orders only (no status changes).
- **C. Payments (Finance)** — payments and top-ups waiting for approval, refunds.
- **D. Data export (Excel)** — a copy of every Excel export.
- **E. Security** — locked accounts, blocked uploads, critical admin changes. No sign-in messages.
- **F. Deliveries (operations)** — shops not accepting in time, shop cancellations, no courier accepted.

**Send test message** checks a group. Staff are named by User ID only.

**Shop bot (paid orders to shops)** — tells partner shops about paid orders. **Connect the bot to this site again** if shops stop getting messages.

**Monitoring (Grafana + New Relic)** — download the Grafana dashboard and alert rules files and the New Relic dashboard file to import them. **Stop monitoring** pauses New Relic numbers; **Remove Grafana token** stops Grafana reading. Tokens are added only in Vercel.

**New in monitoring**: a page **Accounts, service desk, HR** (ID checks to review, emails not verified, accounts never activated, accounts deleted, tickets past their target, leave waiting for HR) and four alerts: **ID check waiting** (1 day), **Account never activated** (7 days), **Tickets past their target**, **Leave waiting for HR** (2 days). Download the files again and import them over the old ones.

**Notifications stuck** (Monitoring alert): messages not sent after 10 minutes. Each time Grafana reads the numbers (every minute) the website sends whatever is waiting, so this alert means a bot is not set up or Telegram / email refuses the messages — its **Details** list the kind of message and the channel (for example *Telegram: admin action ×2*).

## Customer emails & phone

**Send test email** checks the email service (Resend).

## Receipt archive

**Archive email address** — every receipt is also sent there (**Save address**). **Send past receipts** sends older ones.
