# Plan: Telegram rebuild + Grafana and New Relic side by side (agreed 2026-12-18; built in 0145 on 2026-12-19, see PROGRESS)

## Goal

- **Grafana:** keeps the setup the owner already has: the scrape job, the contact point to "Abiye Monitoring" and the imported
  alert rules (see the 0086–0099 version of the old `docs/GRAFANA.md` in git history, commit before c442468).
  - Bring back `/api/metrics`, which 0143 removed. It serves the same numbers as the New Relic push, from the same
    `collectMetrics()`.
  - Super Admin makes a new token. The owner puts it in the existing scrape job (password).
- **New Relic: monitoring only.** It gets the numbers and the dashboard, with no alerts or workflows.
- **The same dashboard in both.** One page/panel list in the code builds both files: NRQL for New Relic and PromQL for Grafana.
  Re-import both (Grafana: Overwrite).
- **Only Grafana sends monitoring problem alerts to Telegram** (the "Abiye Monitoring" group).
  - Abiye stops sending `monitoring_alert`, `low_stock`, `out_of_stock` and `document_expiry`.
  - Abiye also stops `delivery_pin_alert`, because Grafana already has the locked-orders and wrong-PIN rules.
  - The admin pages keep showing these problems.
  - The Grafana rule file is updated to match the alert list in `src/lib/monitoring/alerts.ts`. Sign-in, admin-change and
    waiting-courier alerts are not sent (Telegram policy).
- **Event messages stay with Abiye.**

## Telegram groups after the rebuild (owner decisions 2026-12-18: reuse the existing bots, no deletions needed)

| Group | Telegram chat | Bot / Vercel | Messages |
|---|---|---|---|
| Support | Abiye Support | `TELEGRAM_SUPPORT_…` (unchanged) | tickets, replies, ratings, accounts waiting, applications, requests, engineering tickets |
| Orders | Orders | `TELEGRAM_BOT_TOKEN` + `TELEGRAM_ADMIN_CHAT_ID` (unchanged) | payment approved, wallet-paid orders |
| Operations | Deliveries | `TELEGRAM_DELIVERY_…` (already in Vercel, now used) | shop has not accepted, shop cancelled (refund needed), no courier accepted |
| Finance | Abiye Receipts → rename to "Abiye Finance" | receipts bot (`TELEGRAM_RECEIPTS_…`, unchanged) | payment to approve, re-sent / rejected, top-ups, online payments, refunds, receipts |
| Excel exports | Abiye Stock → rename to "Abiye Excel" (stock alerts move to Grafana) | the Abiye Stock bot → new `TELEGRAM_EXPORTS_BOT_TOKEN` + `TELEGRAM_EXPORTS_CHAT_ID` | every Excel file |
| Security | Security Alerts | `TELEGRAM_SECURITY_…` (unchanged) | security events, locked accounts, critical admin changes, promotions |
| Monitoring | Abiye Monitoring | in Grafana only (contact point) | all monitoring problem alerts + "website or database down" |
| Shops | each shop's group (e.g. Abiye Shop) | `TELEGRAM_SHOPS_BOT_TOKEN` (unchanged) | that shop's paid orders |

Still to decide: the Security group gets many "ADMIN ACTION" messages (203 unread). Should it keep only critical changes?

## Owner preparation

1. **Today:** Grafana is sending "Website or database down" because 0143 removed the link it reads. The website is not down.
   To stop the repeats until tomorrow: Grafana → **Alerting → Silences → New silence** → label `alertname` = `Website or database down`
   → duration `1d` → **Save**.
2. **Telegram:** rename "Abiye Receipts" to "Abiye Finance" and "Abiye Stock" to "Abiye Excel" (group info → Edit).
   In @BotFather → `/mybots` → the stock bot → **API Token**: keep it ready for Vercel. Never paste it in chat.
   Chat IDs are found together tomorrow.
3. **New Relic:** nothing to do. Turn off any workflow under Alerts if one was created.

## Engineering steps

1. Migration 0144:
   - Metrics token (Super Admin, fingerprint only).
   - `metrics_snapshot_for(token)`.
   - Routing: operations events → `delivery`, exports → its own group.
   - Stop queueing `monitoring_alert`, `low_stock`, `out_of_stock`, `document_expiry` and `delivery_pin_alert`.
   - The heartbeat/report keeps the admin alert list.
   - db test.
2. `/api/metrics`: Prometheus text from `collectMetrics()`, Basic auth with the token, rate limited.
3. `dashboard.ts`: one panel list → `newRelicDashboard()` + `grafanaDashboard()`. Two download buttons.
   Grafana alert rules YAML is generated from `ALERTS` (download button).
4. Telegram dispatch: add the `delivery` group (`TELEGRAM_DELIVERY_…`, falls back to Orders). Update the admin groups page.
5. Docs: restore `docs/GRAFANA.md` (new token, re-import dashboard + rules); `NEW_RELIC.md` (no alerts); ARCHITECTURE; PROGRESS.
6. Tests: unit, db, bundle, e2e (monitoring, telegram, telegram-feed, stock-alerts, documents), owner SQL file.
