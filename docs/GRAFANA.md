# Monitoring alerts with Grafana (browser only)

Since migration **0145**:
- **Grafana sends every monitoring alert to Telegram** (the "Abiye Monitoring" group): 🚨 when a problem starts (or new items
  join it), repeated **every 5 minutes** while it lasts, ✅ when it is fixed (owner's choice, 2026-12-19). Each message has the details (time in Warsaw, order / SKU /
  plate / User ID, reason), what to do, and an **Open in admin** link.
- **New Relic shows the same numbers and the same dashboard**, without alerts (docs/NEW_RELIC.md).
- The website no longer sends monitoring alerts itself. It also does not send low stock, sold out, documents or wrong PINs as
  separate messages; Grafana sends them.

Grafana reads the numbers every minute from the website's **private metrics link** `https://www.abiye.site/api/metrics`.
It returns totals and IDs only (no names, phones, emails or order contents), and only to someone who has the token.

> Use the **www** address: `abiye.site` redirects to `www.abiye.site`, and Grafana does not follow redirects.

## Alerts

| Alert | When |
|---|---|
| Website or database down | Grafana got no numbers for 5 minutes |
| Payment waiting too long / Top-up waiting | a receipt waits more than 1 hour |
| Paid orders without a courier | 30 minutes without a courier |
| No courier online | orders wait and nobody is on duty (15 minutes) |
| Late deliveries | the delivery monitor's limits (5 minutes) |
| Orders locked by wrong PINs / Many wrong PINs today | 5 wrong PINs on an order / more than 3 today |
| Products sold out / Products low on stock | stock 0 / at or below the product's low-stock level |
| Documents expiring / Documents expired | within 30 days / already expired |
| Notifications stuck / failing | not sent after 10 minutes (for 15 minutes) / failed for good |
| Daily job did not run | more than 26 hours |
| Suspicious email (possible attack) | many failed sign-ins or codes for one email, not blocked |
| Money to give back | cancelled after payment and not refunded for a day |
| Accounts waiting for approval | more than 2 hours |
| Database nearly full | over 450 MB (free plan limit 500 MB) |
| ID check waiting (0194) | a selfie / document waits more than a day for review |
| Account never activated (0194) | an account an admin created was not opened for 7 days |
| Tickets past their target (0194) | an open request or incident is past its resolution target (P1 4 h, P2 8 h, P3 3 days, P4 5 days) |
| Leave waiting for HR (0194) | the manager approved it 2+ days ago and HR has not decided |

Dashboard page **Accounts, service desk, HR** (0194): ID checks to review, emails not verified / verified today, accounts never
activated, accounts deleted today / this month, tickets past their target, leave waiting for HR. Links of the ticket and
leave alerts open the Service / HR portal's own address.

**After a change like 0194: import both files again** (dashboard → Overwrite; alert rules → replaces the `abiye` group). New
Relic: import its dashboard file again too.

Never sent: sign-ins, which stay under Admin → Security. Locked accounts, critical admin changes and blocked uploads still go to
the **Security** group from the website.

## 1. Token (Super Admin)

operations.abiye.site → **Admin → Notifications → Telegram groups & alerts → Monitoring → Create Grafana token**.
The token (64 letters / digits) is shown **once**. Copy it now. Only its fingerprint is stored. If it is lost, press
**Create a new Grafana token** and put the new one in Grafana. **Remove Grafana token** switches the link off.

## 2. Grafana — the scrape job (already set up: only change the password)

Grafana → **Connections → Metrics Endpoint** (or Connections → your `abiye` scrape job) → **Edit**:
- URL: `https://www.abiye.site/api/metrics`
- Authentication: **Basic**. Username: `grafana`. Password: **the token**.
- Scrape interval: every minute.
- **Test connection** → **Save**.

New setup: **Connections → Add new connection → Metrics Endpoint** → add a scrape job with the values above.
Within two minutes the admin panel shows **Grafana: … last read …**.

## 3. Dashboard (the same as New Relic's)

Admin panel → **Download the Grafana dashboard file**. Grafana → **Dashboards → New → Import** → upload the file → choose
your Prometheus data source (`grafanacloud-…-prom`) → **Import** (choose **Overwrite** if it asks).

## 4. Alert rules

Admin panel → **Download the Grafana alert rules file**. Grafana → **Alerting → Alert rules → More → Import**
("Import to Grafana-managed rules") → *YAML file* → upload it → your Prometheus data source → folder `Abiye` → **Import**.
Importing again replaces the `abiye` group, which removes old rules such as the sign-in alerts.

## 5. Telegram contact point (already set up: check the message template)

Grafana → **Alerting → Contact points** → your Telegram contact point (`Telegram – Abiye`, the "Abiye Monitoring" group)
→ **Edit** → Optional settings → **Parse mode: HTML**, **Message**:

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

If **Test** reports a template error on the 🕒 line, replace that line with `🕒 Since {{ .StartsAt.Format "02 Jan 15:04 MST" }}`.
The time is then shown in UTC.

Leave **Disable resolved message** off, so a ✅ message arrives when a problem is fixed.

**Notification policies** → Default policy → **⋯ → Edit** → contact point `Telegram – Abiye`, Group by `alertname`,
Timing options: Group wait `30s`, **Group interval `30s`**, **Repeat interval `5m`** → **Update default policy**.
A problem is then repeated every 5 minutes until it is fixed. Long-lasting ones (low stock, documents expiring) repeat too:
fix them, or silence one for a while under **Alerting → Silences**.

## 6. Remove the silence

If you silenced "Website or database down" while the link was missing: **Alerting → Silences** → **Expire**.
