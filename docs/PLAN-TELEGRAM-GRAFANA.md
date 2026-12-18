# Plan: Telegram rebuild + Grafana and New Relic side by side (agreed 2026-12-18)

## Goal

- **The same numbers and the same dashboard in both Grafana and New Relic.** The one-minute heartbeat (0143) sends each snapshot to both.
  One list of pages and panels in the code builds both dashboard files.
- **Monitoring problem alerts reach Telegram only from Grafana**, through one alert rule per alert type plus a
  "website not reporting" rule. Each alert sends 🚨 when it starts, 🔁 every 4 h while it lasts and ✅ when it is fixed.
  - New Relic only shows the numbers. It has no alert workflows (turn off any you created).
  - Abiye stops sending its own `monitoring_alert` messages. The admin panel still lists the active problems.
- **Event messages stay with Abiye**, because Grafana only sees numbers: support, new orders, payments to approve,
  top-ups, refunds, receipts, Excel files, security events, locked accounts, shop orders.

## Telegram today (code + Vercel on 2026-12-18)

| Group | Bot in Vercel | Messages |
|---|---|---|
| A Support | `TELEGRAM_SUPPORT_…` | tickets, replies, ratings, accounts waiting, applications, courier/shop requests, engineering tickets |
| B Orders | `TELEGRAM_BOT_TOKEN` + `TELEGRAM_ADMIN_CHAT_ID` | payment approved, wallet-paid orders, operations (shop late / shop cancelled / no courier) |
| C Payments (Finance) | none → falls back to `TELEGRAM_RECEIPTS_…` | payment to approve, re-sent/rejected, top-ups, online payment review, refunds, receipts |
| D Excel exports | none → falls back to `TELEGRAM_RECEIPTS_…` | every Excel file |
| E Monitoring | none → falls back to `TELEGRAM_SECURITY_…` | security, locked accounts, critical changes, PIN alerts, documents, low stock / sold out, monitoring alerts |
| Shops | `TELEGRAM_SHOPS_BOT_TOKEN` (the shop bot) | each shop's own group: its paid orders, group linked/removed |

Not used by the code: `TELEGRAM_DELIVERY_BOT_TOKEN` / `TELEGRAM_DELIVERY_CHAT_ID`.

Duplicate today: low stock, sold out and documents arrive in E as their own message **and** as a monitoring alert.

## Decisions to make at the start of the session

1. Do C (Finance), D (Excel) and E (Monitoring) get their own Telegram groups, or keep sharing the receipts and security groups?
2. Should the delivery group be used (e.g. operations alerts: shop late, shop cancelled, no courier), or should its two settings be deleted from Vercel?
3. Low stock / sold out / documents: send them only as Grafana alerts, or only as Abiye messages?
4. Anything else to change in "which message goes to which group" (the table above).

## Owner preparation (browser only; never paste keys or tokens into chat)

1. **Grafana Cloud:** sign in at grafana.com → **My Account** → check that your stack still exists (or create a free one).
   Then go to the stack → **OpenTelemetry → Configure**. Note down the **OTLP endpoint** URL and the **Instance ID**. Press
   **Generate now** to create a token. Keep the token page open, or save the token somewhere safe. It goes into Vercel tomorrow.
2. **Telegram (only if you want new groups for decision 1):** in @BotFather create one bot per new group
   (`/newbot`), create the group, add the bot, and keep each token safe. Chat IDs are found together tomorrow.
3. **New Relic:** nothing to do. If you created a workflow or destination under Alerts, deactivate it.

## Engineering steps (tomorrow)

1. `src/lib/monitoring/grafana.ts`: push the same metrics to Grafana Cloud over OTLP/HTTP.
   - New Vercel settings: `GRAFANA_OTLP_URL`, `GRAFANA_INSTANCE_ID`, `GRAFANA_OTLP_TOKEN`.
   - The heartbeat route pushes to both tools in parallel.
   - The admin panel shows "numbers sent" for each.
2. `dashboard.ts`: one panel list builds both dashboard files.
   - New Relic uses NRQL; Grafana uses PromQL (`abiye_*` names).
   - Add a "Download the Grafana dashboard" button.
3. Alert metric: `abiye_alert{alert, title, severity, ids, action, page}`, so one Grafana rule can raise a separate
   Telegram message per alert type with today's wording, and no message is needed for each new alert type.
4. Migration: stop queueing `monitoring_alert` for Telegram (keep the alert list for the admin panel).
   Apply the Telegram routing decisions above.
5. `docs/GRAFANA.md`: copy-paste steps for the contact point (group E bot + chat), message template,
   the alert rule (`abiye_alert > 0`, grouped by `alert`, repeat 4 h, resolved on) and the "no data for 5 min" rule.
6. Tests (unit, db, e2e monitoring with a Grafana mock), docs, PROGRESS, the owner's SQL file.
