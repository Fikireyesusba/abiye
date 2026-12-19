# Monitoring with New Relic (browser only)

Since migration **0145** New Relic is for **viewing only**. It shows the same numbers and the same dashboard as Grafana.
**Alerts reach Telegram only from Grafana** (docs/GRAFANA.md), so New Relic needs no alert policies or workflows.
If you created any under **Alerts**, deactivate them.

How the numbers get there (0143):
- **Every minute Supabase calls the website** (pg_cron + pg_net). The call carries a secret that only the database knows.
  It is made when the Super Admin presses **Start monitoring**.
- Each call **runs the order and delivery timers** (courier rings, shops that did not accept, late deliveries) and **sends the
  numbers to New Relic**. Totals and IDs only — never names, phones or emails.

## 1. Supabase — migrations 0143 and later

SQL Editor → paste each migration → **Run**. If 0143 stops with an error about **pg_cron** or **pg_net**:
Supabase → **Database → Extensions** → switch on **pg_cron** and **pg_net** → run the file again.

## 2. New Relic — licence key

Click your name (bottom left) → **API keys** → the key of type **INGEST - LICENSE** → **⋯ → Copy key**.
Vercel → Settings → Environment Variables → `NEW_RELIC_LICENSE_KEY` = the key (Production, **Sensitive**) → **Redeploy**.

## 3. Start monitoring (Super Admin)

operations.abiye.site → **Admin → Notifications → Telegram groups & alerts → Monitoring → Start monitoring**.
Within a minute the panel shows **last check …** and **New Relic: numbers sent …**. If the key is wrong, the panel says why.

## 4. Dashboard (the same as Grafana's)

In the same panel type your **New Relic account ID** (a number of about 7 digits: Administration → Access management → the
"Account" rows, or the number after `accounts/` in the address bar) → **Download the New Relic dashboard file**.
In New Relic: **Dashboards → Import dashboard** → paste the file's contents → **Import dashboard**.
Already imported? Delete the old "Abiye" dashboard first, or import and delete the older copy.

Your own charts: **Query your data** → e.g. `SELECT latest(abiye.payments_pending) FROM Metric WHERE app = 'abiye' TIMESERIES`.
All numbers are named `abiye.*`; the active alerts are `abiye.alert` (attributes `alert` and `ids`).

## Stop

**Stop monitoring** stops the every-minute call. New Relic gets no more numbers, and the timers run only while someone has the admin,
courier or Business app open, plus once a day. Grafana keeps reading its own link.
