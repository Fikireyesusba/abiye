# Monitoring with New Relic (browser only)

Monitoring moved from Grafana to New Relic in migration **0143**. How it works:

- **Every minute Supabase calls the website** (the database's own scheduler, pg_cron + pg_net). The call carries a secret
  that only the database knows; it is made when the Super Admin presses **Start monitoring**.
- Each call **runs the order and delivery timers** (courier rings, shops that did not accept, late deliveries). You no longer
  need cron-job.org for `/api/cron/order-timers`.
- It **sends the numbers to New Relic** (revenue, payments waiting, deliveries by stage, couriers online, stock, documents,
  notifications, database size …). Totals and IDs only — never names, phones or emails.
- It **sends problems to the Telegram group E. Monitoring**: 🚨 when a problem starts (or new items join it), 🔁 every 4 hours
  while it lasts, ✅ when it is fixed. Each message has the details (time in Warsaw, order / SKU / plate / User ID, reason),
  what to do, and an **Open in admin** link.

| Alert in E. Monitoring | When |
|---|---|
| Payment waiting too long / Top-up waiting | a receipt waits more than 1 hour |
| Paid orders without a courier | 30 minutes without a courier |
| No courier online | orders wait and nobody is on duty |
| Late deliveries / Orders locked by wrong PINs / Many wrong PINs today | the delivery monitor's limits; 5 wrong PINs; more than 3 today |
| **Products sold out / Products low on stock** | stock 0 / at or below the product's low-stock level |
| **Documents expiring / Documents expired** | within 30 days / already expired |
| Notifications stuck / failing | not sent after 10 minutes / failed for good |
| Daily job did not run | more than 26 hours |
| Suspicious email (possible attack) | many failed sign-ins or codes for one email, not blocked |
| Money to give back | cancelled after payment and not refunded for a day |
| Accounts waiting for approval | more than 2 hours |
| Database nearly full | over 450 MB (free plan limit 500 MB) |

Not sent as monitoring alerts: sign-ins (they stay under Admin → Security), and what group E already gets as its own message
(locked accounts, critical admin changes, blocked uploads).

## 1. Supabase — run migration 0143

SQL Editor → paste `supabase/migrations/20261231000143_new_relic_monitoring.sql` → **Run**.
If it stops with an error about **pg_cron** or **pg_net**: Supabase → **Database → Extensions** → switch on **pg_cron** and
**pg_net** → run the file again.

## 2. New Relic — account and licence key

1. Create a free account at **newrelic.com** (choose the EU or US region; both work).
2. Click your name (bottom left) → **API keys** → find the key of type **INGEST - LICENSE** → **⋯ → Copy key**.

## 3. Vercel — the key

Project → Settings → Environment Variables → add `NEW_RELIC_LICENSE_KEY` = the key (Production, mark **Sensitive**) → **Redeploy**.

## 4. Start monitoring (Super Admin)

operations.abiye.site → **Admin → Notifications → Telegram groups & alerts → Monitoring (New Relic) → Start monitoring**.
Within a minute the panel shows **last check …** and **New Relic: numbers sent …**.

- "no check for 5 minutes": the site address could not be reached by Supabase — press **Restart monitoring**.
- "New Relic refused the licence key": copy the **INGEST - LICENSE** key again into Vercel and redeploy.

## 5. Dashboard

In the same panel type your **New Relic account ID** (New Relic → your name → Administration, or the number in the address bar
after `accounts/`) → **Download the dashboard file**. In New Relic: **Dashboards → Import dashboard** → paste the file's
contents → **Import dashboard**. Pages: Shop today, Deliveries, Customers / stock / support / documents, System / money back / security.

Your own charts: **Query your data** → e.g. `SELECT latest(abiye.payments_pending) FROM Metric WHERE app = 'abiye' TIMESERIES`.
All numbers are named `abiye.*`; the active alerts are `abiye.alert` (attributes `alert` and `ids`).

## 6. "Website not reporting" alert (recommended)

If the website or the database is down, nothing can send messages — New Relic notices that the numbers stopped and tells
Telegram directly.

1. New Relic → **Alerts → Alert policies → New alert policy** → name `Abiye`.
2. **New alert condition → Write your own query**:
   `SELECT latest(abiye.up) FROM Metric WHERE app = 'abiye'`
   - Threshold: **Critical**, query result **is below 1** for **at least 5 minutes**.
   - **Signal loss**: ✔ *Open new "lost signal" incident* after **5 minutes**.
   - Name: `Abiye website not reporting`.
3. **Alerts → Destinations → Webhook**: name `Telegram Monitoring`, URL
   `https://api.telegram.org/bot<the monitoring bot token>/sendMessage`
   (the token of the bot in group E — `TELEGRAM_MONITORING_BOT_TOKEN`, else `TELEGRAM_SECURITY_BOT_TOKEN`; type it here only).
4. **Alerts → Workflows → Add a workflow** → filter: policy `Abiye` → **Notify: Webhook → Telegram Monitoring** → payload:

```
{
  "chat_id": "<the group's chat id, starts with -100>",
  "text": {{ json annotations.title.[0] }}
}
```

   → **Test workflow** (a message arrives in group E) → **Activate workflow**.

## Stop

Admin → Notifications → Monitoring → **Stop monitoring** (no more numbers, no monitoring alerts; the timers still run whenever
someone has the admin, courier or Business app open, and once a day).
