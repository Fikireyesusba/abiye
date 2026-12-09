# Grafana monitoring (Grafana Cloud, browser only)

> Use the **www** address: `abiye.site` redirects to `www.abiye.site`, and Grafana does not follow redirects ("did not return a valid response").

The website has a **private metrics link** — `https://www.abiye.site/api/metrics` — that Grafana Cloud reads every minute.
It returns **totals only** (no names, phones, emails or order contents) and only to someone who has the token.
Until the Super Admin creates a token, the link refuses everyone.

## 1. Make the token (once) — in the admin, no Vercel variable needed

Run migrations **0077, 0078 and 0079** in Supabase first. Then, signed in as **Super Admin** at operations.abiye.site:
**Admin → Notifications → Telegram groups & alerts → "Grafana metrics link" → Create Grafana token**.
The token (40 letters / digits) is shown **once** — copy it into your password manager. Only its fingerprint is stored, so nobody
(not even you) can read it again; if it is lost, press **Create a new token** and put the new one in Grafana.
**Remove token** switches the link off.


## 2. Check

Open `https://www.abiye.site/api/metrics` in the browser — it must ask for a user name and password (401). That is correct.

## 3. Grafana Cloud

1. Create a free account at grafana.com → it creates your stack (e.g. `abiye.grafana.net`).
2. **Connections → Add new connection → "Metrics Endpoint"** → Install / Add new scrape job:
   - Scrape job name: `abiye`
   - Scrape job URL: `https://www.abiye.site/api/metrics`
   - Type of authentication: **Basic** — Username: `grafana` (anything), Password: **the token**
   - Scrape interval: **every minute**
   - **Test connection** → **Save scrape job**.
3. **Dashboards → New → Import** → upload `docs/grafana/abiye-dashboard.json` (download it from GitHub: open the file → "Download raw file")
   → choose the Prometheus data source (`grafanacloud-…-prom`) → **Import**.

The dashboard: Shop today (website up, revenue, paid orders, payments to verify and how long the oldest waits, orders by status),
Deliveries (waiting for a courier, late, couriers online, delivered today, wrong PINs, locked orders, by stage / problem),
Customers, stock, support and documents, System health and security (stuck / failed notifications, virus scan problems,
delivery monitor and daily jobs running, database size, security events), Money back and security alerts (refunds this month,
money to give back, cancelled after payment, high-risk emails, staff sign-ins, admin changes). Revenue = paid − refunds, without
orders cancelled after payment — exactly the same figure as the admin dashboard.

**Already imported the dashboard before?** Import the file again and choose **Overwrite** to get the new panels.

## 4. Alerts from Grafana to Telegram

Grafana sends the **monitoring alerts** (numbers crossing a limit). The website keeps sending the **event messages**
(payments with the receipt, printing documents, support tickets, Excel files, account approvals, promotions, internal requests).
Security (failed sign-ins, suspicious emails) and sensitive admin changes also come from Grafana once the switch is on; the details
are in Admin → Security and the Activity log.

### 4a. Telegram contact point

Use one of your existing bots and groups (or make a new "Abiye Monitoring" group with @BotFather → /newbot, add the bot to the group).

1. Grafana → **Alerting → Contact points → + Add contact point** → Name `Telegram – Abiye` → Integration **Telegram**.
2. **BOT API Token**: the bot's token (from @BotFather; also in Vercel as `TELEGRAM_BOT_TOKEN` / `TELEGRAM_SECURITY_BOT_TOKEN` — type it here, in Grafana only).
3. **Chat ID**: the group's id (in Vercel as `TELEGRAM_ADMIN_CHAT_ID` or `TELEGRAM_SECURITY_CHAT_ID`, starts with `-100…`).
4. Optional settings → **Parse mode: HTML**, and **Message**:

```
{{ range .Alerts }}{{ if eq .Status "firing" }}🚨 <b>{{ .Labels.alertname }}</b>{{ else }}✅ <b>Resolved: {{ .Labels.alertname }}</b>{{ end }}
🕒 {{ if eq .Status "firing" }}Since {{ .StartsAt | tz "Europe/Warsaw" | date "02 Jan 15:04" }}{{ else }}Fixed {{ .EndsAt | tz "Europe/Warsaw" | date "02 Jan 15:04" }}{{ end }} (Warsaw time)
{{ .Annotations.summary }}{{ if .Annotations.details }}
<b>Details</b> (newest first):
{{ .Annotations.details }}{{ end }}
👉 {{ .Annotations.action }}{{ if .Annotations.link }}
🔗 <a href="{{ .Annotations.link }}">Open in admin</a>{{ end }}
Severity: {{ .Labels.severity }}
{{ end }}
```

(If **Test** reports a template error on the 🕒 line, your Grafana is older: replace that line with
`🕒 Since {{ .StartsAt.Format "02 Jan 15:04 MST" }}` — the time is then in UTC; the times in **Details** stay in Warsaw time.)

**What the Details lines say** (migration 0099; up to 5 newest items, then "… and N more"):

`time (Warsaw) · item · what happened · user <User ID it is about> · by <User ID who did it> (<role>) · reason`

| Alert | Example line |
|---|---|
| Payment waiting too long | `09 Dec 13:02 · ET-10012 · receipt sent, 2400 ETB · user 459631 · by 459631 (customer) · not verified for 1 h+` |
| Paid orders without a courier | `09 Dec 12:40 · ET-10013 · paid, Addis Ababa · user 459631 · by 361237 (Operations) · no courier 30 min+ after payment` (by = who verified the payment) |
| Late deliveries | `09 Dec 11:10 · ET-10013 · Adama · user 459631 · by 700800 (courier) · courier has not picked it up` |
| Orders locked by wrong PINs | `09 Dec 14:01 · ET-10014 · order locked · user 459631 · by 700800 (Courier) · 5 wrong PINs (courier app)` |
| Staff sign-in failed | `09 Dec 14:03 · network ab12cd · failed staff sign-in · user 361237 · (Operations) · wrong two-step code` |
| Customer sign-in failed | `09 Dec 14:03 · network ab12cd · failed sign-in · user 459631 · wrong email / phone or password` |
| Suspicious email | `09 Dec 14:05 · 7 security event(s) in 24 h · user no account · risk score 8 · customer login failed, rate limited` |
| Sensitive admin change | `09 Dec 14:05 · Changed — Bank account · user bank account · by 100200 (Super Admin) · changed: account_number` |
| Money to give back | `08 Dec 10:00 · ET-10015 · 2400 ETB to give back · user 459631 · by 361237 (Operations) · cancelled: customer asked` |
| Stock / documents / approvals / top-ups | SKU + stock and limit, document + expiry date, waiting account / top-up with its time |

"network ab12cd" is a short fingerprint of the sign-in address (never the address itself): the same code means the same
network, so you can see when many attempts come from one place. Still never names, emails or phone numbers — open the admin
link for the full record (Admin → Security, Activity log, the order).

An alert's text changes only when something new happens (a new item, a new attempt), so Telegram gets a fresh message with
the new line — and a ✅ for the previous version.

5. **Test** (a test message arrives in the group) → **Save contact point**.
6. **Alerting → Notification policies** → Default policy → **Edit** → Default contact point `Telegram – Abiye`
   → Group by `alertname`; Group wait `30s`; Repeat interval `4h` (a firing alert is repeated every 4 h until fixed) → **Update default policy**.
   (Optional: a second contact point for the security group and a nested policy `severity = critical` → that group.)

### 4b. Alert rules (25)

**Already imported the rules before?** Import the file again (it replaces the `abiye` group) to add the new rules and the **details** annotation (0099).

**Fastest:** Grafana → **Alerting → Alert rules** → **More → Import** (“Import to Grafana-managed rules”) → *YAML file* →
upload **docs/grafana/abiye-alert-rules.yaml** (download it from GitHub → "Download raw file") → choose the Prometheus data source
→ target folder `Abiye` → **Import**. (If your Grafana has no Import button, create the rules by hand from the table below:
Alert rules → **New alert rule** → query = the expression, condition "is above 0" is already in the expression → folder `Abiye`,
evaluation group `abiye` every `1m`, pending period as listed, labels `severity`, annotations `summary` and `action` from the YAML file.)

| Alert | Expression | Pending | Severity |
|---|---|---|---|
| Website or database down | `max(abiye_up) < 1 or absent(abiye_up)` | 5m | critical |
| Payment waiting too long | `abiye_alert{alert="payments_waiting_1h"} > 0` | 0m | warning |
| Top-up waiting | `abiye_alert{alert="topups_waiting_1h"} > 0` | 0m | warning |
| Paid orders without a courier | `abiye_alert{alert="no_courier_30m"} > 0` | 0m | warning |
| Late deliveries | `abiye_alert{alert="late"} > 0` | 5m | warning |
| Orders locked by wrong PINs | `abiye_alert{alert="locked"} > 0` | 0m | critical |
| Many wrong PINs today | `max(abiye_wrong_pins_today) > 3` | 0m | warning |
| No courier online | `abiye_alert{alert="waiting_courier"} > 0 and on() (max(abiye_couriers_online) < 1)` | 15m | warning |
| Products sold out | `abiye_alert{alert="sold_out"} > 0` | 0m | warning |
| Products low on stock | `abiye_alert{alert="low_stock"} > 0` | 0m | info |
| Documents expiring | `abiye_alert{alert="documents_expiring"} > 0` | 0m | info |
| Documents expired | `abiye_alert{alert="documents_expired"} > 0` | 0m | warning |
| Notifications stuck | `max(abiye_notifications_backlog) > 0` | 15m | warning |
| Notifications failing | `max(abiye_notifications_24h{status="dead"}) > 0` | 0m | warning |
| Virus scan not working | `max(abiye_upload_scans_24h{result="unavailable"}) > 0` | 0m | critical |
| Infected upload blocked | `max(abiye_upload_scans_24h{result="blocked"}) > 0` | 0m | critical |
| Daily job not running | `max(abiye_job_last_run_age_seconds) > 93600` | 0m | warning |
| Many failed staff sign-ins | `sum(abiye_security_events_24h{kind=~"admin_login_failed\|admin_mfa_failed\|admin_login_not_staff"}) > 10` | 0m | critical |
| Customer sign-in failed | `abiye_alert{alert="signin_customer"} > 0` | 0m | info |
| Staff sign-in failed | `abiye_alert{alert="signin_staff"} > 0` | 0m | warning |
| Suspicious email (possible attack) | `abiye_alert{alert="suspicious_emails"} > 0` | 0m | critical |
| Sensitive admin change | `abiye_alert{alert="admin_changes"} > 0` | 0m | info |
| Money to give back | `abiye_alert{alert="refunds_due_1d"} > 0` | 0m | warning |
| Accounts waiting for approval | `abiye_alert{alert="accounts_waiting_2h"} > 0` | 0m | info |
| Database nearly full | `max(abiye_database_size_bytes) > 450000000` | 0m | warning |

### 4c. Grafana is the only source (migration 0086)

The website no longer sends its own Telegram messages for late deliveries, wrong PINs / locked orders, documents, low /
sold-out stock, failed sign-ins, suspicious emails or admin changes — Grafana does (there is no switch any more). Every
alert names what it is about — **User IDs** (6 digits), order / top-up numbers, SKUs or vehicle plates (never names or
emails) — and has an **Open in admin** link. The yellow "action needed" markers, Delivery monitor, Documents, Security
and Activity log pages keep working as before.

### 4d. Delivery alerts to the delivery group (optional)

The 5 delivery rules (paid orders without a courier, late deliveries, locked orders, wrong PINs, no courier online) carry
the label `team = delivery`. To send them to the delivery Telegram group instead of Abiye Monitoring:
1. **Contact points → + Add contact point** → `Telegram – Delivery` → the delivery bot's token and the delivery group's Chat ID
   (same message template as above) → **Test** → **Save**.
2. **Notification policies → Default policy → + Add route** (child policy) → matcher `team` `=` `delivery` → contact point
   `Telegram – Delivery` → **Save policy**.

## Which alert goes where

| Telegram group | Sent by | What |
|---|---|---|
| **Abiye Monitoring** | Grafana | All 25 alert rules: website down; payment / top-up waiting over an hour; paid orders without a courier for 30 min; late deliveries; locked orders and wrong PINs; no courier online; sold out / low stock; documents expiring / expired; notifications stuck / failing; virus scan; daily jobs; failed customer sign-ins; failed staff sign-ins; many failed staff sign-ins; suspicious email; sensitive admin change; money to give back; accounts waiting for approval; database nearly full. 🚨 when it starts, ✅ Resolved when fixed, repeated every 4 h while unresolved. |
| **Orders & payments** | Website | Payments to verify (with the receipt; switch: Admin → Notifications), payment verified, wallet top-ups, refunds. |
| **Delivery** (new bot) | Website + Grafana | Delivery steps (picked up, delivered, declined, could not deliver, at the partner shop); with the route in 4d also Grafana's delivery alerts. |
| **Security & admin** | Website | New account waiting for approval, promotions changed / used, internal requests, test messages. |
| **Printing** | Website | Printing documents once the payment is verified. |
| **Support** | Website | New support tickets, customer replies, ratings. |
| **Receipts** | Website | Copy of every verified / rejected receipt, every Excel export. |

The old **Stock** bot and group are no longer used (remove `TELEGRAM_STOCK_BOT_TOKEN` and `TELEGRAM_STOCK_CHAT_ID` from Vercel).

## 5. Optional: Supabase server metrics

Grafana Cloud → **Connections → Add new connection → "Supabase"** → follow its steps (project reference + the Supabase **secret
(service role) key** as the password; it is stored in Grafana only). Adds database CPU, memory, connections and disk charts.
Only do this if you are comfortable keeping that key in Grafana; the shop metrics above do not need it.

## Metrics list (for your own panels)

`abiye_up`, `abiye_orders{status}`, `abiye_orders_created_today`, `abiye_orders_paid_today`, `abiye_orders_completed_today`,
`abiye_orders_cancelled_today`, `abiye_revenue_today_etb`, `abiye_revenue_month_etb` (after refunds & cancellations), `abiye_revenue_gross_month_etb`,
`abiye_refunds_today_etb`, `abiye_refunds_month_etb`, `abiye_refunds_due_etb`, `abiye_orders_cancelled_after_payment_month`,
`abiye_security_events_15m{kind}`, `abiye_security_high_risk_emails`, `abiye_staff_signins_today`, `abiye_admin_changes_15m`, `abiye_admin_changes_today`, `abiye_payments_pending`,
`abiye_payments_oldest_pending_minutes`, `abiye_topups_pending`, `abiye_deliveries{stage}`, `abiye_deliveries_late{kind}`,
`abiye_delivered_today`, `abiye_couriers_online`, `abiye_couriers_active`, `abiye_wrong_pins_today`, `abiye_printing_jobs{status}`,
`abiye_support_open`, `abiye_accounts_pending_approval`, `abiye_signups_today`, `abiye_customers_total`, `abiye_products_active`,
`abiye_products_low_stock`, `abiye_products_out_of_stock`, `abiye_notifications_24h{status}`, `abiye_notifications_backlog`,
`abiye_security_events_24h{kind}`, `abiye_upload_scans_24h{result}`, `abiye_documents_expiring_30d`, `abiye_documents_expired`,
`abiye_job_last_run_age_seconds{job}`, `abiye_job_last_ok{job}`, `abiye_delivery_monitor_last_check_age_seconds`, `abiye_database_size_bytes`.

To stop: Admin → Notifications → Telegram groups & alerts → **Remove token**. To change it: **Create a new token**, then put it in the Grafana scrape job.
