# Technical Architecture

Ethiopian multi-service e-commerce platform: **cosmetics** and **electronics** (the printing service was removed in migration 0130), with a public storefront and a private admin dashboard in one Next.js application, backed by Supabase.

> Status of each part is tracked in [`PROGRESS.md`](../PROGRESS.md). This document describes the target design; anything marked _(Phase N)_ is designed but not yet built.

---

## 1. System overview

```mermaid
flowchart LR
  subgraph Browser
    C[Customer storefront]
    A[Admin dashboard /admin]
  end
  subgraph Vercel["Vercel (Next.js 16, Node runtime)"]
    P[proxy.ts<br/>session refresh, /admin gate]
    RSC[Server Components<br/>+ Server Actions<br/>+ Route Handlers]
    CRON[Vercel Cron<br/>/api/cron/*]
  end
  subgraph Supabase
    AUTH[Auth<br/>staff only]
    DB[(PostgreSQL<br/>RLS + SECURITY DEFINER fns)]
    ST[(Storage<br/>public + private buckets)]
  end
  TG[Telegram Bot API]

  C --> RSC
  A --> P --> RSC
  RSC -- "user session (RLS)" --> DB
  RSC -- "secret key, after validation" --> DB
  RSC --> ST
  C -. "signed upload URL" .-> ST
  CRON -- "expire orders, drain outbox" --> DB
  CRON --> TG
  A --> AUTH
```

| Concern | Choice | Why |
|---|---|---|
| App | Next.js 16 App Router, TypeScript, React 19 | One deployable for storefront + admin; server-first rendering |
| UI | Tailwind CSS v4, shadcn/ui (new-york), Lucide | Accessible primitives, tokens in CSS variables, easy rebrand |
| Validation | Zod 4 on every server entry point | Same schemas for forms and server |
| DB / Auth | Supabase Postgres + Auth + RLS | Policies enforce access even if app code has a bug |
| Files | Supabase Storage (2 public, 2 private buckets) | Private receipts/documents via short-lived signed URLs |
| i18n | next-intl, cookie-based locale (no URL prefix) | Routes stay exactly as specified (`/shop`, not `/en/shop`) |
| Notifications | Telegram Bot API via a transactional outbox | Orders never depend on Telegram being up |
| Hosting | Vercel + Supabase, custom domain | |

### Trust boundaries

1. **Browser → Next.js server.** Nothing from the browser is trusted: prices, totals, delivery fees, stock and statuses are always recomputed in the database. Inputs are Zod-validated and rate-limited.
2. **Next.js server → Postgres.** Two clients:
   - *User-session client* (publishable key + the admin's cookie session): used for all admin reads/writes, so **RLS applies** on top of the app's own permission checks (defence in depth).
   - *Privileged client* (secret key, `server-only`): used only for guest flows that have no user session — checkout, receipt submission, order lookup by token — and for cron jobs. It calls narrowly scoped `SECURITY DEFINER` functions rather than writing tables directly.
3. **Postgres.** The final authority. Money, stock and status transitions live in transactional SQL functions with row locks. RLS denies by default.

---

## 2. Database design

Migrations: [`supabase/migrations/`](../supabase/migrations). All tables have RLS enabled; default privileges for `anon`/`authenticated` are revoked and every grant is explicit.

```mermaid
erDiagram
  admin_roles ||--o{ role_permissions : has
  admin_permissions ||--o{ role_permissions : in
  admin_roles ||--o{ profiles : "role of"
  categories ||--o{ categories : "parent of"
  categories ||--o{ products : contains
  products ||--o{ product_images : has
  products ||--o{ inventory_movements : logs
  customers ||--o{ addresses : has
  customers ||--o{ orders : places
  orders ||--o{ order_items : contains
  orders ||--o{ order_status_history : logs
  orders ||--o{ order_notes : has
  orders ||--o{ payment_submissions : "paid via"
  orders ||--o{ inventory_movements : reserves
  bank_accounts ||--o{ orders : "shown on (snapshot)"
  delivery_zones ||--o{ orders : "delivered to"
  profiles ||--o{ orders : "assigned"
```

| Area | Tables | Notes |
|---|---|---|
| Staff & RBAC | `profiles`, `admin_roles`, `admin_permissions`, `role_permissions` | Staff = users with a `profiles` row. Roles → permissions are data, editable without code changes. |
| Customer accounts | `customer_accounts` (1:1 `auth.users`, auto-created on sign-up) | Email + password, email confirmation required. **Ordering requires a confirmed account** — enforced in the DB (`create_order_for_user` wrapper + BEFORE INSERT trigger); customers read only their own orders/jobs (RLS). Signing up never grants admin access. |
| Customer account management | `customer_accounts.deactivated_*`, `customer_carts`, `admin_*customer*` functions (0018) | `customers.manage` (Super Admin): reset email, invite, deactivate (Supabase ban + DB refusal + RLS), delete (only without orders). Timeline merges `audit_logs`, `auth.audit_log_entries`, orders/payments. Global activity log over `audit_logs` (`audit.view`). Stalled checkouts: unpaid orders + saved baskets older than N hours. |
| Promotions & analytics | `promotions` (+ `max_redemptions`, `once_per_customer`), `homepage_banners`, `admin_analytics()` (0019) | Codes are priced only inside `create_order` via `private.apply_promotion` (preview `quote_promotion`, server-only). **Shop promotions (0148):** `promotions.shop_id` + `review_status` (pending / approved / rejected); a shop owner creates codes for its own products (`merchant_save_promotion`, `merchant_end_promotion`, list `merchant_promotions`; Business app `/business/products/promotions`), Abiye reviews them (`admin_shop_promotions`, `admin_review_shop_promotion`; Admin → Promotions → Shop promotions, menu badge). Only approved codes work, only on that shop's lines; `create_order` puts the discount on that shop's part (`order_shop_parts.discount_etb`), commission on the price after the discount. Abiye's own codes stay paid by Abiye. Analytics: counts with `reports.operational`, money with `analytics.view`. |
| Catalog | `categories` (department + parent), `products` (incl. generated `effective_price_etb`), `product_images`, `inventory_movements` | Products are archived, not deleted, once ordered (FK `RESTRICT`). `stock_quantity` can only change via functions — the column is excluded from the `UPDATE` grant. |
| Customers | `customers` (unique normalized phone), `addresses` | Upserted at checkout. |
| Orders | `orders`, `order_items`, `order_status_history`, `order_notes` | Items snapshot name/SKU/unit price. Order snapshots bank details (`bank_snapshot`) so history survives bank edits. CHECK `total = subtotal + delivery − discount`. |
| Payments | `payment_submissions` | One pending submission per order (partial unique index). Reviewer + time recorded. Reused transaction references flagged. |
| Config | `website_settings` (key → jsonb, `is_public`), `bank_accounts`, `delivery_zones` (spec: *delivery_settings*), `promotions`, `homepage_banners` | Settings shapes validated by Zod (`src/lib/validation/settings.ts`). |
| Advertisements | `site_ads` (0135; kind image / gif / video, `media_path` `ads/<uuid>.<ext>` in the public `site-ads` bucket, 50 MB), permission `ads.manage` | RLS: anyone reads only active ads inside their dates; writes and storage upload / see / delete need `ads.manage`. `saveAd` (`src/lib/admin/ad-actions.ts`) checks the uploaded file by its first bytes (range request) and size, and deletes it when refused. |
| Online payment (prepared, off) | `online_payment_settings` (one row: `enabled` off, `provider` none/chapa/telebirr/santimpay/arifpay, `test_mode`), `payment_transactions` (one per "Pay online" attempt: `tx_ref` `ABY-…` unique, amount copied from `orders.total_etb`, status created/paid/failed/cancelled/needs_review), `payment_webhook_events` (unique provider + event key: dedupe) (0136); `orders.payment_method` may be `online` | RLS: settings readable by `payments.view` / `settings.manage`, transactions and webhook events by `payments.view`; no client writes. Functions: `admin_set_online_payment` (Super Admin; on needs a provider), `customer_start_online_payment` (own payable order, 5/hour), `record_payment_webhook`, `confirm_online_payment` (service role: paid only if the provider-reported amount equals the order total, then the same order update as staff verify, which fires the assignment triggers; otherwise `needs_review` + `online_payment_review` alert), `fail_online_payment`, `online_payment_status()` (public: on/provider/test only). 0137: `test_emails` (max 20) — in test mode only these customers may pay online (`online_payment_for_me()`, enforced again in `customer_start_online_payment`); `admin_resolve_online_payment` (payments.verify, note required: confirm a `needs_review` payment for a still-payable order, closing a pending receipt, or record `refunded`); `admin_sales_report` adds `paid_online`, `paid_online_count`, `cancelled_after_payment_online`, `by_day[].online` and counts online payments in `cash_in`. Staff UI: Payments → Online payments tab and the order's Payment tab (`src/components/admin/online-payments-list.tsx`). App: `src/lib/payments/online/` (provider interface, registry with "not connected" placeholders, service that always re-verifies server to server), routes `/api/payments/webhook/[provider]` (404 unless on and the provider is connected and has its keys) and `/api/payments/return/[provider]`, page `/admin/online-payment` (Super Admin). Guide: `docs/ONLINE_PAYMENT.md`. |
| SMS verification (prepared, off) | `sms_settings` (one row: `enabled` off, `provider` none/afromessage/geezsms/twilio, `test_mode` + `test_phones` (max 20), `signin_mode` new_device/every, `on_signup`, `auto_approve`, `daily_limit`), `sms_codes` (phone, purpose signin/signup/reset, secret + code hashes, attempts, 5-min expiry), `customer_trusted_devices` (token hash, 30 days, max 5 per user), `customer_accounts.phone_verified_at` (0138) | RLS on; settings readable by `settings.manage`; codes and devices: no client access. Service-role functions: `sms_required_for`, `sms_code_issue` (3/number/10 min, 6/day, 10/ip/hour, daily total), `sms_code_get`, `sms_code_check` (5 tries, single use, marks the phone verified, optional auto-approve), `sms_trust_device`, `sms_device_trusted`, `sms_cleanup` (nightly storage-maintenance cron). Authenticated: `admin_set_sms_settings`, `admin_sms_stats` (Super Admin), `admin_phone_verified` (`customers.approve`). App: `src/lib/sms/` (providers, registry with not-connected placeholders and a local `SMS_DEV_OUTBOX` refused on Vercel, service with the `abiye_sms` challenge cookie and `abiye_device` cookie), gates in `signUpWithPhone` / `signInCustomer` / `requestPasswordReset`, page `/account/verify` (`src/lib/account/sms-actions.ts` completes sign-in with a server-side magic link), admin `/admin/sms-verification`. Guide: `docs/SMS_VERIFICATION.md`. |
| Operations | `notifications_outbox`, `audit_logs` (append-only), `rate_limits` | Outbox + rate limits are service-role only. |
| Applications | `partner_applications` (`AP-1001…`, kind shop / courier, status new → contacted → approved / rejected, staff note) | Sent from the public `/apply` form through `submit_partner_application` (service role only, after validation, honeypot and rate limits: 5 per IP per hour, 3 per phone per day; one open application per phone and kind). Staff read with RLS (shops: `partners.manage`, couriers: `couriers.manage`) and change them only via `admin_review_application` / `admin_delete_application` (audited). The Telegram alert (security group) has the AP number, city and details, never the name or phone. |
| Carts | — | Carts live in the browser (`localStorage`, ids + quantities only); the cart page re-reads live prices/stock via a server action, and checkout recomputes everything in the DB, so a `carts` table adds no security. |

### Order lifecycle

```mermaid
stateDiagram-v2
  [*] --> awaiting_payment: create_order()<br/>stock reserved
  awaiting_payment --> pending_verification: submit_payment()
  payment_rejected --> pending_verification: resubmit
  pending_verification --> payment_rejected: admin rejects (reason required)
  pending_verification --> confirmed: admin verifies
  awaiting_payment --> expired: payment window elapsed<br/>stock released
  payment_rejected --> expired
  confirmed --> processing
  processing --> ready_for_pickup: pickup orders
  processing --> out_for_delivery: delivery orders
  out_for_delivery --> processing: failed delivery
  ready_for_pickup --> completed
  out_for_delivery --> completed
  awaiting_payment --> cancelled
  payment_rejected --> cancelled
  pending_verification --> cancelled
  confirmed --> cancelled
  processing --> cancelled: stock released
```

`payment_status` (`unpaid → pending_verification → verified | rejected`, `refunded`) is tracked separately. **A receipt never marks an order paid** — only `admin_review_payment(…, 'verified')` by a user holding `payments.verify`.

### Paid order flow: shops accept, couriers rung (0139)

When `payment_status` becomes `verified` (staff verify, or `confirm_online_payment` once the provider confirms the exact amount), `private.order_parts_sync` moves each shop part (`order_shop_parts`) to `preparing` with `accept_due_at = now() + order_flow.shop_accept_hours` (default 6). Abiye's own store gets a part too (`orders_a_house_part`, commission 0) once it has an active Business app user (`private.house_shop_online()`); until then house items keep the office flow (`order_has_own_items`).

- **Shop:** `merchant_part_accept` (or staff `admin_part_accept`, `orders.manage`) sets `accepted_at`; packing (`merchant_part_ready`) requires it (`shop_not_accepted`). `merchant_part_cancel(part, reason 5–300)` cancels the whole order with the status note "Cancelled by the shop (…): reason" (the only cancellation note shown to customers), releases stock and queues `ops_shop_cancelled` (refund needed).
- **All shops accepted** (`private.after_shop_accept`) → `orders.shops_accepted_at`, push `customer_order_accepted`. **All shops packed (0159)** → the last `merchant_part_ready` calls `private.start_courier_search`; `private.order_waiting_for_shops` (= a part still `waiting` / `preparing`) holds back `offer_next_courier`, `courier_available` / `courier_take` and `admin_ring_couriers` (`order_not_ready`). Orders without shop parts start the search at payment.
- **Courier navigation (0159):** `courier_next_stop()` (`deliveries.own`) gives the courier's next stop — the nearest `ready` shop part to collect (by `private.distance_km` from `last_lat/lng`), else the pick-up shop while `out_for_delivery`; courier Home draws it with the `roadRoute` from `courier_location_me().lat/lng` and links Google Maps directions (`/maps/dir/?api=1&destination=lat,lng`). `acceptOffer` / `takeDelivery` redirect to `/courier?go=1`, where `AutoNavigate` opens those directions once (the flag is cleared with `history.replaceState` first).
- **Courier search:** `private.offer_next_courier` inserts one `courier_offers` row (`ringing`, `expires_at = now() + courier.ring_seconds`, default 300) for the next courier of `couriers_for_order` not yet rung this `courier_search_round`: free couriers first, then the longest idle (`greatest(on_duty_since, last assignment, last delivery)`), notified with kind `offer` (courier ringer + push). `courier_offer_accept` assigns (`assign_courier`; push `customer_order_courier`), `courier_offer_decline` / expiry ring the next. Nobody left → `courier_search_failed_at`, `ops_no_courier`, the order opens in `courier_available`. Staff `admin_ring_couriers` starts a new round.
- **Distance (0154):** the ringing order is free → idle longer than `courier.idle_priority_minutes` (longest first) → nearest to the order's shops (`private.courier_shop_km`: haversine km from `courier_profiles.last_lat/lng`, fresh within `location_fresh_minutes`, to `partner_shops.lat/lng`) → unknown last; `courier_offers.distance_km`. Courier location comes from the courier app while on duty (`courier_set_location`, cleared off duty); the shop location is saved once by the owner (`merchant_set_shop_location`) or staff (`admin_set_shop_location`), with address search in `src/lib/geo/geocode.ts` (Nominatim, `GEOCODER_URL`).
- **Courier map:** Admin → Couriers & delivery → Map (`couriers.manage`) shows `admin_courier_locations()` and shops' `lat/lng` on a Leaflet map with OpenStreetMap tiles (CSP `img-src` allows `tile.openstreetmap.org`); the page refreshes every 30 s.
- **Courier routes (0155):** `admin_courier_routes()` lists each on-duty courier's shops still to collect from; the Map tab draws the road route from `src/lib/geo/route.ts` (OSRM, `ROUTER_URL`, server-side, cached 5 min) or a straight line.
- **Location duty & distance pricing (0156):** couriers go on duty only with a location (`courier_start_work`, per-phone id in localStorage; the phone that last sent a location is tracked) and are rung within `courier.radius_km` of the order's collection shops (`private.order_from_shops`). Pick-up shop delivery fee = `private.distance_delivery_fee(private.delivery_km_between(selling shops, pick-up shop))` from the Super Admin's `delivery_pricing` setting, else the city price; checkout quotes it with `pickup_shop_fees()` and sorts pick-up shops by the customer's position in the browser only. Abiye's delivery commission is fixed on the order (`courier_commission_pct`) and taken by the `courier_earnings_commission` trigger before trip pay. Home delivery is off (setting).
- **Timers:** `order_flow_tick()` (staff, courier, shop users or service role; advisory lock, at most every 15 s) expires rings, sends `ops_shop_overdue` once per part and re-rings failed searches. Called by `deliveryMonitorSoon` (admin / courier / Business layouts), `/api/cron/notifications` (daily) and `/api/cron/order-timers` (for an external every-minute scheduler).
- **Operations alerts** (`ops_*`) go to the orders group (B) and, unlike other staff messages, include the customer's name and phone (`private.ops_order_details`).
- **Staff Telegram groups (0141)** — `private.telegram_group(event)` routes each outbox row; `private.telegram_filter()` drops what is never sent:
  - A `support` (`TELEGRAM_SUPPORT_*`): tickets incl. visitor technical issues, replies, ratings, account approvals, applications, requests, internal tickets, queue moves.
  - B `orders` (`TELEGRAM_BOT_TOKEN` / `TELEGRAM_ADMIN_CHAT_ID`): `payment_verified`, `wallet_order_paid`, `ops_*`, `test_message`. No order/delivery steps (`order_status`, `delivery_update`… are dropped).
  - C `payments` (`TELEGRAM_PAYMENTS_*` → receipts bot → orders bot): `new_order` / `payment_resubmitted` (always sent; `FINANCE_EVENTS` in `format.ts` keep the customer's name and phone; each item shows its shop from `orderBreakdown`), receipt files, top-ups, online-payment reviews, refunds.
  - D `exports` (`TELEGRAM_EXPORTS_*` → receipts bot): `excel_export` (the file).
  - E `monitoring` (`TELEGRAM_MONITORING_*` → security bot): `account_locked`, `security_event` only for `upload_blocked` / `scan_unavailable`, critical `admin_action` (whitelist in `private.feed_admin_action`, User IDs only via `actor_user_id` / `subject_user_id`, no before/after for profiles), `promotion_alert`. Sign-in events, `security_alert`, stock, document-expiry and delivery-PIN alerts are not sent (New Relic in part 4).
  - Group config and fallbacks: `GROUP_ENV`, `ownGroupConfig`, `groupConfig` in `src/lib/telegram/dispatch.ts`; tests via `admin_queue_group_test(group)` (settings.manage).
- **Visitor tickets (0141)** — `support_tickets.source = 'visitor'` (no `user_id`; `visitor_name`, `visitor_contact` required by `support_tickets_visitor_check`), category `technical`. Created only by `visitor_create_ticket` (service role) from the `visitorTechnicalTicket` server action (zod, phone normalised, `rateLimitAll` per IP and per contact, blocked-email check). The Telegram payload has no contact; `admin_ticket` shows it to staff.
- **Monitoring (0143, New Relic; 0145 brought Grafana and `/api/metrics` back, see below)** — `admin_monitoring_start(url)` / `admin_monitoring_stop()` (Super Admin + MFA) schedule / unschedule the pg_cron job and make / forget the token (only in `private.monitoring`, no grants). `/api/monitoring/heartbeat` (anon client; the token is checked by `monitoring_heartbeat` / `monitoring_report`; the secret-key client is used only afterwards, to dispatch):
  - numbers: `collectMetrics()` (`src/lib/monitoring/metrics.ts`) → `toNewRelic()` (`newrelic.ts`): gauges `abiye.*` with attributes, `abiye.alert{alert, ids}`, `abiye.up`; EU keys (`eu…`) use the EU endpoint; `NEW_RELIC_METRIC_API_URL` only for tests.
  - alerts: `activeAlerts()` (`alerts.ts`: id alerts from `alert_ids` / `alert_details` + thresholds; sign-ins, admin changes and scans are not sent) → `monitoring_report` keeps `private.monitoring_alerts` (0143 queued `monitoring_alert` for group E; since 0145 Grafana sends the alerts).
  - Dashboard file for New Relic import: `newRelicDashboard(accountId)` (`dashboard.ts`), served by `/admin/notifications/newrelic-dashboard?account=` (Super Admin).
  - The test database emulates `cron.job` / `cron.schedule` / `net.http_post` (`00_supabase_stub.sql`); every UPDATE / DELETE needs a WHERE (Supabase safeupdate).
- **Grafana + New Relic side by side (0145)** — one set of numbers, two tools; monitoring alerts reach Telegram only from Grafana.
  - `/api/metrics` (GET, rate limit `metrics-ip` 180/h, Bearer or Basic auth with the Grafana token): `metrics_snapshot_for(token)` (anon client; checks the fingerprint in `private.monitoring.metrics_token_hash`, records `metrics_read_at`) → `toPrometheus()` (`src/lib/monitoring/prometheus.ts`): the same `collectMetrics()` as New Relic, plus `abiye_alert{alert,title,severity,summary,ids,details,action,link}` for every `ALERTS` key (count when `activeAlerts()` has it, else 0), `abiye_alerts_active`, `abiye_up`.
  - Token: `admin_create_metrics_token()` (returns it once) / `admin_remove_metrics_token()` (Super Admin + MFA); `admin_monitoring_status()` adds `grafana_token`, `grafana_token_at`, `grafana_read_at`, `grafana_late`.
  - One dashboard definition: `DASHBOARD_PAGES` (`dashboard.ts`, widgets = metric + viz) → `newRelicDashboard(accountId)` (NRQL) and `grafanaDashboard()` (PromQL); alert rules from `ALERTS`: `grafanaAlertRules()` (one rule per alert + "Website or database down"). Downloads: `/admin/notifications/{newrelic-dashboard,grafana-dashboard,grafana-alerts}` (Super Admin).
  - `monitoring_report` now only keeps `private.monitoring_alerts` (admin panel list) and returns 0; `telegram_filter` drops `monitoring_alert`.
  - Telegram group F `delivery` (`TELEGRAM_DELIVERY_…`, else `TELEGRAM_OPERATIONS_…`, else the orders group): `ops_shop_overdue`, `ops_shop_cancelled`, `ops_no_courier`, `operations_test`. Group E (`monitoring` key) is shown as "Security".
- **Collect at the seller shop (0146)** — a basket from ONE marketplace shop (no Abiye items) can be collected at that shop: free, no courier.
  - Checkout offers it when the shop's city = the customer's city (`customer_accounts.default_zone_id`, Personal details; else the delivery city picked at checkout). `getCartDetails` → `collectShop` from `public.collect_shop(p_shop)` (anon; selling, active, non-house shop in an active city).
  - `create_order`: `fulfillment.collect_shop_id` (method `pickup`) → `orders.collect_shop_id`, `partner_shop_id` null (so no courier is rung: `auto_assign_on_payment` / `offer_next_courier` skip it), fee 0, no zone; `partner_snapshot` = the shop's address + `"collect": true` (order page, emails). Refused (`invalid_pickup_point`) for another shop, Abiye items or two shops.
  - PIN at payment (`delivery_pin_at_payment`). Business app: accept → Packed (`merchant_part_ready` → order `ready_for_pickup`, `at_shop_at`) → `merchant_part_collect(part, pin)` (5 wrong PINs lock) → completed; the shop earns its share via `order_parts_sync`; no handling fee or courier earning. `merchant_parts()` adds `collect`, `customer_name` / `customer_phone` (open parts only), `pin_locked`.
  - The order page loads the full order for the signed-in customer who placed it (it used to show the trimmed token view in the placing browser, hiding the pickup shop and PIN).
- **Customer side menu** — Home · Personal details (`/account/details`: name, phone, email, city, address, User ID, ID document) · My account (Wallet, My discounts, My orders) · Settings (`/account/settings`: theme, notifications, app version, privacy; `/account/profile` redirects there) · Contact (Help & support, Contact, About us) · Terms & Agreement · Language · Sign out. The old `/account` hub is retired (redirects to `/`); sub-pages use `BackLink` (history back, else Home).
- **View / Edit permissions (0142)** — `role_permissions.access` / `profile_permissions.access` = `'view' | 'edit'` (default `'edit'`; keys matching `\.view(_|$)` are always stored as `'edit'`, see `private.permission_is_read_only`).
  - `private.has_permission` / `require_permission` = **Edit only** (everything that changes data). `private.can_view` / `require_view` = View or Edit (lists, pages, read policies).
  - 0142 rewrote every public STABLE/IMMUTABLE function (except `my_admin_context`, `admin_agent_ticket_check`, `admin_is_staff_account`, `admin_app_user_guard`), `private.can_see_internal_ticket` / `can_view_order` / `ticket_readable`, and all SELECT policies to use `can_view`; every other policy got an extra `<name>_view` SELECT policy. **New migrations: reads use `can_view` / `require_view`, writes `has_permission` / `require_permission`.** Volatile read RPCs still need Edit.
  - `my_admin_context()` returns `permissions` (View or Edit) and `edit_permissions`. App: `AdminContext.editable`, `canEdit`, `requireEdit()` (every server action; returns a context whose `permissions` = Edit set), `viewOnlyRoutes` / `ROUTE_EDIT` / `EXTRA_SECTIONS` in `src/lib/auth/permissions.ts`; `ViewOnlyProvider` / `ViewOnlyBanner` (`src/components/admin/view-only.tsx`) and `ActionForm` (disabled, "View only") in view-only sections.
  - Saving: `admin_save_role(id, name, description, p_permissions = Edit, p_view = View)` and `admin_set_member_permissions(user, p_permissions, p_view)`; the old 4/2-argument versions keep existing View grants. An approved access request sets `'edit'`. Permissions page: `input[name=perm]` = Edit, `input[name=view]` = View.
- **Caller tickets (0142)** — Engineering `internal_tickets` can carry who phoned Operations: `caller_kind` (customer|courier|shop), `caller_profile_id`, `caller_phone`, `caller_order_id`, `caller_shop_id` (`internal_tickets_caller_check`). `staff_create_ticket(p.caller = {kind, user_id, phone, order_number})` finds the account (User ID → phone → order's customer) and checks it is of that kind. `internal_ticket_caller(ticket)` (requester, Engineering, Super Admin) returns name and phone for the ticket page; the Telegram payload has only kind, User ID, order number and shop. Order page link: `/admin/internal-tickets?tab=new&kind=engineering&caller=customer&order=…`.
- **Settings:** `admin_set_order_flow(ring minutes 1–30, accept hours 1–72)` (`orders.manage`), read with `order_flow_settings()`. Permission sets: Engineering has `orders.manage`; Operations has `orders.view_all` only.

### Key database functions (`20261118000007_business_functions.sql`)

| Function | Caller | What it guarantees |
|---|---|---|
| `create_order(jsonb)` | server (secret key) | Idempotent per client key; locks product rows in id order (no deadlocks); recomputes prices, delivery fee, free-delivery threshold; reserves stock + logs movements; snapshots bank account; upserts customer. |
| `submit_payment(jsonb)` | server | Verifies order access-token hash; enforces payment deadline; idempotent on same receipt hash; enqueues `new_order` / `payment_resubmitted` notification in the same transaction. |
| `expire_unpaid_orders()` | cron | `SKIP LOCKED`, releases reserved stock idempotently. |
| `claim_notifications(n)` / `complete_notification(id, ok, err)` | cron worker | `SKIP LOCKED` claims, exponential backoff, `dead` after max attempts. |
| `check_rate_limit(key, limit, window)` | server | Fixed-window counter shared by all serverless instances. |
| `admin_review_payment` | admin (`payments.verify`) | Locks order then submission; reason required to reject; audit + notification. |
| `admin_update_order_status` | admin | State machine above; staff limited to fulfillment on assigned orders; cancel needs `orders.manage` + reason, releases stock. |
| `admin_adjust_stock`, `admin_assign_order`, `admin_set_staff_role` | admin | Permission-checked; no self-escalation; never removes the last Super Admin. |
| `bootstrap_super_admin(user, name)` | service role only | Works only while no active Super Admin exists. |

Errors are raised as stable codes (e.g. `out_of_stock`) that the app maps to translated messages (`src/lib/errors.ts`, `messages/*.json`).

---

## 3. Security model

### Roles & permissions

| Permission | Super Admin | Manager | Staff |
|---|:-:|:-:|:-:|
| dashboard.view | ✓ | ✓ | ✓ |
| products.view / products.manage / categories.manage | ✓ | ✓ | |
| inventory.manage | ✓ | ✓ | |
| orders.view_all / orders.manage | ✓ | ✓ | |
| orders.view_assigned | ✓ | | ✓ |
| orders.update_fulfillment | ✓ | ✓ | ✓ |
| payments.view / payments.verify | ✓ | ✓ ¹ | |
| customers.view | ✓ | ✓ | |
| reports.operational | ✓ | ✓ | |
| analytics.view (revenue) | ✓ | | |
| promotions.manage | ✓ | ✓ | |
| staff.manage, settings.manage, bank_accounts.manage, audit.view | ✓ | | |

¹ *Decision for the owner:* managers can verify payments by default (they "manage orders"). Remove two rows from `role_permissions` to restrict verification to Super Admins.

### Controls

| Threat | Control |
|---|---|
| Price/total tampering | Browser sends only product ids + quantities; DB recomputes everything. Zod strips unknown keys. |
| Overselling | Row locks (`FOR UPDATE`) + `CHECK (stock_quantity >= 0)`; reservation at order creation, release on cancel/expiry. |
| Order enumeration | `ET-10001` numbers are display-only. Access requires a 256-bit token (order link) or order number + 50-bit tracking code (typed), rate-limited. Only SHA-256 hashes are stored. |
| Unauthorized admin access | `proxy.ts` gate → `requirePermission()` in every page/action → RLS/permission check inside each SQL function. Unauthorized pages return 404. |
| Privilege escalation | Role changes only via `admin_set_staff_role` (needs `staff.manage`, cannot modify self, keeps ≥1 Super Admin). Public sign-ups disabled. |
| Malicious uploads | Type detected from magic bytes, size limits at bucket + app level, server-generated file names, private buckets, signed URLs with short expiry. |
| Large uploads on Vercel (4.5 MB body limit) | Server issues a **signed upload URL** for a server-chosen path; browser uploads directly to the private bucket; server then downloads and verifies content (magic bytes, SHA-256, PDF page count) before calling the DB function. |
| Secret leakage | Secrets only in server env; `server-only` imports; env validated by name (values never logged). |
| XSS | React escaping; the only `dangerouslySetInnerHTML` is product JSON-LD with `<` escaped; Telegram messages sent as escaped HTML. CSP added in Phase 7. |
| CSRF | Server Actions are POST-only with Origin checks (Next.js); admin auth cookies are `SameSite=Lax`. |
| SQL / filter injection | Parameterized PostgREST/RPC calls only; catalog search terms stripped to letters/digits/spaces/hyphens before entering an `or=` filter; `SECURITY DEFINER` functions pin `search_path = ''` and fully qualify objects. |
| Brute force / abuse | `check_rate_limit` on checkout, receipt upload, tracking lookups, admin login. |
| Password guessing (0140) | `login_lockouts`: 3 wrong passwords in a row (24 h) lock the sign-in name for every account kind. Server-only `login_is_locked` / `login_record_failure` / `login_record_success` (service role, after the rate limit, in `src/lib/security/login-lock.ts`); `account_locked` Telegram alert to the security group (User ID only). Unlock: `account_unlock_after_reset()` after the reset link, or `admin_unlock_account` (security.manage, Admin → Security → Locked accounts). |
| Lost notifications | Transactional outbox; retries with backoff; dedupe key prevents duplicates. |
| Repudiation | Append-only `audit_logs` (trigger blocks UPDATE/DELETE) for bank accounts, settings, prices, roles, payment decisions, stock, status changes. |
| Clickjacking / transport | `X-Frame-Options: DENY`, HSTS, `nosniff`, strict Referrer-Policy, Permissions-Policy. |

---

## 4. Page structure

### Public (no auth)

| Route | Purpose | Data source |
|---|---|---|
| `/` | Hero, departments, featured products, offers. Before sign-in also the landing sections (numbers, why-us, how it works, sell/deliver with us, reviews, visit us), all switchable in Admin → Settings → Landing page (`website_settings.landing`). The announcement bar (same setting) is on every page. Signed-in customers get the side menu (☰, top left); its header shows the name with the User ID number beside it and a Personal details link under it. Signed-out visitors get no menu: Home, Knowledge base, About us and Contact sit in the top bar (on phones a row of their own under the logo, while the EN / አማ switch stays next to the basket), with the EN / አማ switch and the basket. There is no Sign in button in the top bar; visitors sign in from the buttons on the main page (or are sent to sign-in by pages that need an account). Visitors never see My orders. There are no department links in the bar, and the shop pages use the full screen width. The announcement bar and the header stay together at the top while scrolling (one sticky block). The announcement text scrolls from right to left; it pauses on hover and stays still for reduced motion. Signing in (password, phone sign-up or the email-confirm link) always lands on the main page. Signed-out visitors also see one advertisement (`site_ads`, `src/components/shop/hero-ads.tsx`) on the right of the top banner (under the buttons on phones): the live ad with the lowest priority (`sort_order`, 1 first). A visitor can close it; two minutes later the next by priority appears (state in `localStorage` key `abiye.ads`, read with `useSyncExternalStore`). Videos start muted with a sound button. "Why shop with us" sits between "Grow with us" and "Visit or contact us". The visitor "Ask Fiki" on the home page is a floating button fixed bottom-right (`SupportChat` `floating`). | `website_settings`, `homepage_banners`, `promotions`, products |
| `/shop`, `/cosmetics`, `/electronics` | Catalog with search, category filter, price sort, and a "For: Everyone / Women / Men / Kids" filter (`?for=`; `products.audience` is women / men / unisex / kids, and Unisex shows under Women and Men, not Kids). The home page links "Shop for: Women / Men / Kids" to `/shop?for=…` once any product has it. Staff set "For" in the product form; shops set it in the Business app (`merchant_product_fields`, migration 0133), and a change to a live product waits for approval like the other details. | `products` (RLS: active only) |
| `/products/[slug]` | Gallery, bilingual description, stock, quantity | `products`, `product_images` |
| `/cart` | Basket (localStorage), totals preview | display mirror `src/lib/pricing/cart.ts` |
| `/checkout` | Signed-in customers only: contact (prefilled), fulfillment, accept terms → creates order | `create_order_for_user` |
| `/account`, `/account/login`, `/account/signup`, `/account/forgot-password`, `/account/reset-password`, `/account/verify` | Customer accounts, my orders; `/account/verify` asks for the SMS code when SMS verification is on | Supabase Auth, RLS |
| `/auth/confirm` | Email links (confirm sign-up, reset password) via `token_hash` | `verifyOtp` |
| `/order-success/[orderId]?t=token` | Bank instructions, copy button, receipt upload, tracking code. A "Pay online" box above the bank details only when online payment is on and its provider is connected (owner of the order only; off today) | `submit_payment` |
| `/track-order` | Order number + tracking code → status | rate-limited lookup |
| `/apply` (`?type=courier`) | "Become a partner / courier" application form (shop form only while the shop is open); the landing page's sell / courier cards link here. Staff handle them in Admin → Applications. | `submit_partner_application` |
| `/about`, `/contact`, `/privacy`, `/terms` | Content; contact shows phone, email, WhatsApp, Telegram, Instagram, TikTok, Facebook and the bank accounts to pay into; terms/privacy edited in admin | `website_settings`, active `bank_accounts` (safe columns, server-side) |

### Admin (`/admin/*`, all server-guarded)

`/admin/login`, `/admin` (dashboard), `/admin/products` (+ `/new`, `/[id]/edit`), `/admin/categories`, `/admin/inventory`, `/admin/orders` (+ `/[id]`), `/admin/payments`, `/admin/customers`, `/admin/analytics`, `/admin/promotions`, `/admin/ads` (ads.manage), `/admin/staff`, `/admin/settings`. Navigation and required permissions: `ADMIN_ROUTES` in `src/lib/auth/permissions.ts`. Menu groups (`ADMIN_GROUPS`): Sales & orders · **Users** (Customers `/admin/app-users/customers`, Staff, Couriers `/admin/app-users/couriers`, Shops `/admin/partners`, Shop users `/admin/app-users/shop-users`, Account approvals, Payouts due `/admin/finance`, Expiring documents `/admin/documents`) · Products · Shops & marketplace (Product approvals, Marketplace (commission) `/admin/marketplace`, Applications) · Delivery (… Vehicles `/admin/vehicles`) · Finance · Staff tools · Support · Reports · Security (… Signed-in users) · System. User lists (`app-users/list.tsx` `AppUserList`) have status tabs All / Active / Deactivated / Add new. A shop's page (`/admin/partners/[id]`) has tabs Overview / Payments (`PayeeCard`, unpaid, adjustments) / Billing (`ShopBillingTab`, billing.manage) / Documents (documents.manage); a courier's account has Earnings & payments and Documents & HR. Payouts due lists only payees with something due, held, a refund warning or a bank account they changed (`?all=1` shows everyone). Old addresses (`/admin/billing`, `/admin/hr` stays unlisted, `/admin/documents?tab=…`, `/admin/documents/vehicles/[id]`, `/admin/app-users?tab=…`, `/admin/customers`, `/admin/partners?tab=marketplace`) redirect. Admin reads/writes use the signed-in user's Supabase session (RLS enforced); the secret-key client is used only for creating staff auth accounts and listing staff emails, after `requirePermission('staff.manage')`. Dashboard aggregates come from `admin_dashboard_stats()` (permission-scoped). `/admin/account` lets staff change their password.

### Server endpoints

| Endpoint | Purpose |
|---|---|
| Server Actions | Checkout, payment submission, admin mutations (each re-checks auth) |
| `prepareReceiptUpload` / `submitPaymentProof` (Server Actions) | Signed upload URL for a server-chosen private path, then content verification + `submit_payment` |
| `GET /api/cron/expire-orders` | Vercel Cron, `CRON_SECRET` bearer (constant-time check) |
| `GET /api/cron/notifications` _(Phase 6)_ | Drain the Telegram outbox |
| `GET /api/metrics` | Grafana Cloud Metrics Endpoint, every minute; Basic auth (user `grafana`, password = the Super Admin's Grafana token) → `metrics_snapshot_for` → Prometheus text (0145) |
| `POST /api/monitoring/heartbeat` | Every minute from Supabase (pg_cron job `abiye-monitoring` → `private.monitoring_ping()` → pg_net), bearer = the database's own token (`private.monitoring`). `monitoring_heartbeat` (timers + snapshot) → New Relic Metric API (`NEW_RELIC_LICENSE_KEY`) → `monitoring_report` (alert diff) → dispatch (0143) |
| `GET /api/cron/order-timers` | `CRON_SECRET` bearer: `order_flow_tick` + `delivery_monitor_tick`, then sends Telegram / push (for an external every-minute scheduler) |
| `GET /api/cron/storage-maintenance` | Delete abandoned receipt uploads, old security events and unsent Telegram feed messages |

---

## 5. UI design system

- **Palette** (`src/app/globals.css`): ivory background, deep emerald primary (trust/premium), warm gold accent; department hues — cosmetics rose, electronics blue. All colors are OKLCH CSS variables consumed through Tailwind tokens (`bg-primary`, `text-cosmetics`, …). Dark tokens exist for the admin.
- **App finish** (`globals.css`): `.app-surface` (colour wash + dots behind the customer account, Business and courier screens), `.app-header` (gradient line), `.app-list` + `.app-icon` (coloured icon tiles by row), `.app-stats` (tinted tiles); dark "banner" cards (`bg-sidebar` + `bg-lines` + blurred glows) for profile, key totals and menu headers. Visitor home banner is pinned under the header on md+ (`md:sticky` + `--site-top`, z-0) and `home-content` (z-10) slides over it; catalog pages reached from a category show a Back button (`BackButton` + `NavMemory`); the Ask button hops every 4 s (`.fiki-bounce`).
- **Typography**: Inter (Latin) + Noto Sans Ethiopic (Ge'ez script), self-hosted via `next/font`; Amharic gets taller line-height.
- **Components**: shadcn/ui (new-york) in `src/components/ui`; status pills via `StatusBadge` (translated + color-coded).
- **Principles**: mobile-first (most Ethiopian shoppers are on phones and slower networks), large tap targets, prices always shown as `4,500 ETB` / `4,500 ብር`, reduced-motion respected, server-rendered pages with minimal client JS.

---

## 6. Internationalization

`next-intl` without URL prefixes. Locale = `NEXT_LOCALE` cookie → `Accept-Language` → English. UI strings in `messages/en.json` / `messages/am.json` (key parity enforced by a unit test). Catalog content is stored bilingually in the DB (`name_en`/`name_am`, …); `localized()` picks the active language with English fallback. Order/payment statuses and every DB error code are translated (enforced by tests).

### Knowledge base & Fiki

**Help center outside the apps (0157).** The knowledge base is never shown inside the courier or Business app. Their help centers are public pages on the customer address: `/help/courier` and `/help/business` (`src/app/(shop)/help/[app]`), like `/kb` for customers. Links use `helpUrl(app, slug?)` (`src/lib/fikir/links.ts`: the customer address from `CUSTOMER_HOST`, relative when the hosts are not split) and open with `target="_blank"`, so the installed app hands them to the browser: Profile / Shop settings → Help center, Support → Help center, and every article link in Fiki's answers. The old `/courier/kb` and `/business/kb` addresses redirect there. Customers: Support → Help center opens `/kb` in a new tab.

**No explanation texts in the apps.** Screens show the features only (titles, fields, data, buttons, errors and status messages). How-to explanations belong in the help center articles. The courier and Business apps use one settings-list design (`src/components/app-ui/menu.tsx`: `MenuGroup` / `MenuRow`). **App shell (0158):** both apps open from a ☰ side menu at the top left (`src/components/app-ui/app-drawer.tsx`; `CourierMenu`, `BusinessMenu`), with the profile header (photo / Verify, name, User ID, Personal details), grouped rows with badges, language and Sign out; there is no bottom tab bar. Each feature has exactly one place: payouts and bank only on Payouts & bank, Telegram only in Business Settings, Start work / Go off duty only on courier Home, no duplicate rows or back links on pages. Page layout parts are in `src/components/app-ui/details.tsx` (`AppPageTitle`, `ProfileCard`, `DetailGroup` / `DetailRow`, `StatGrid`). The customer side menu (`AccountMenu`, `src/components/shop/header-client.tsx`) and account pages (`/account/details`, `/account/wallet`, `/account/orders`, `/account/offers`, `/account/settings`) use the same drawer style and layout parts, with no back links on pages opened from the menu. Courier Home is a Leaflet map (`src/components/courier/home-map.tsx`, OSM tiles) of `courier_map_shops()` (active shops with a location: sells / pick-up; `deliveries.own` only) with a bottom sheet holding the round GO button; Business Home is Orders. Admin `PageHeader` descriptions carry only data (counts, IDs, dates), and `Field` hints are not used for explanations.

`kb_categories` (0147; per app, English + Amharic name, order; public read, writes need `kb.manage`; articles reference it by `(app, name_en)`, renaming cascades, a used category cannot be deleted, "General" is the default) and `kb_articles` (per app: customer / courier / shop; RLS: published customer articles are public, since 0157 published articles of every app are public — the help center opens in the phone's browser, outside the apps — drafts only for `kb.manage` / `fikir.rules` / `fikir.insights`; writes need `kb.manage`). Fiki (shown name since 0134; it comes from `fikir_settings.name`; the code, tables and permission keys keep the `fikir` names) (`src/lib/fikir/`) is an in-process search engine, with no external AI:
- `text.ts`: normalising, stemming and typos.
- `engine.ts`: section index, `Retriever` interface (lexical now, semantic later), and `respond()`.
- `load.ts`: settings and the index, cached per instance and rebuilt when articles' `updated_at` change.
- `actions.ts`: the chat server actions. These check auth and rate limits, then write `fikir_conversations` / `fikir_messages` with the service role. Staff read them with `fikir.conversations`.

Answers quote article sections and never generate text. "No answer" hands off to the existing ticket RPCs.

Customers meet Fikir only on **Help & support** (`/support`, `src/components/fikir/support-chat.tsx`), not as a floating button. In every app the chat starts closed, as a card with an **"Ask {name}"** button (the name from Fikir settings). Tapping it opens the chat with the cursor in the box, and the ✕ in its header closes it again without losing the conversation. Fikir's job is to solve basic issues with knowledge base articles, so a ticket is offered only when it cannot. There is no ticket button before the first question, and asking for a person or a ticket first gets "tell me the problem first". After an answer, Fikir asks "anything else?". "No" (button or typed) closes the chat and marks the answer helpful. "That didn't help" marks it not helpful and starts the ticket. While Fikir is on, the plain ticket form (`SupportChat`'s `form` prop) appears under the chat only once Fikir could not help (no answer, or the ticket steps started).  After three questions, or when nothing is found or the customer asks for a person, Fikir creates a ticket. It asks for the topic, then the order (for order / payment / delivery; optional for wallet / product), a title, how bad it is, and the details, then shows a summary to send. `fikirTicket` validates these, creates the ticket as the customer, sets the impact and links the conversation. The classic form is offered under "Fill in the ticket yourself" only after Fikir could not help, and it is the only form while Fikir is off. The courier and Business apps have the same guided chat on **Support** (`/courier/requests`, `/business/requests`, `src/components/fikir/partner-support.tsx`), with their own topics and no order step, plus a **Help center** row that opens the public help center in the browser. Their tickets go through `partner_ticket_create` + `ticket_set_impact`. There is no floating Fikir button anywhere. **Visitors who are not signed in** get the same chat in visitor mode (`SupportChat` `visitor` prop, `src/components/fikir/visitor-fiki.tsx`) on the home page (floating button, bottom-right), `/kb`, each article, `/contact` and `/about`: `fikirVisitorSend` answers from the public customer articles only, stores nothing, is limited per IP (10 a minute, up to 40 a day), and instead of a ticket offers "Sign in to ask our team" / "Contact us".

Admin permissions (migration 0132), each tab of Admin → Knowledge base & Fikir needs its own:
- `kb.manage`: articles.
- `fikir.settings`: on/off, name, texts, limits.
- `fikir.rules`: synonyms and intents.
- `fikir.insights`: unanswered questions and insights, as counts and questions only, through `admin_fikir_activity`.
- `fikir.conversations`: reading whole chats.

The first run of 0132 gives everyone who had `kb.manage` the settings and rules permissions, and everyone who had `fikir.conversations` the insights permission.

---

## 7. Testing strategy

| Suite | Command | Covers |
|---|---|---|
| Database | `npm run test:db` | Spins up a throwaway PostgreSQL, emulates Supabase roles/auth/storage, applies all migrations + seed, runs SQL assertions: RLS per role, permissions, checkout pricing, idempotency, oversell, payment review, state machine, expiry, outbox, rate limits, storage policies. |
| Unit | `npm test` | Phone normalization, money, cart price mirrors, tokens, upload sniffing, Zod schemas, TS↔SQL consistency (permissions, error codes, enum translations). |
| Static | `npm run lint`, `npm run typecheck`, `npm run build` | |
| E2E _(Phase 7)_ | Playwright | Checkout → receipt → admin verification on mobile viewports |

---

## 8. Phased implementation plan

| Phase | Scope | Exit criteria |
|---|---|---|
| **1 Planning & foundation** | Architecture, schema + RLS + functions, storage, security model, design tokens, i18n, Supabase clients, auth guards, validation libs, test harnesses | Migrations apply; DB + unit tests, lint, typecheck, build pass |
| **2 Storefront** | Layout (header, search, cart icon, language switcher, footer), homepage from settings, catalog/filter/sort/search, product page, cart (localStorage) | Real data from Supabase, mobile-first, bilingual |
| **3 Checkout** | Checkout form, `create_order` action, bank instructions + copy, signed receipt upload + verification, success page, tracking, expiry cron | Full guest purchase works end-to-end against Supabase |
| **4 Admin** | Login, layout, dashboard, products/images, categories, inventory, orders, payments review (signed receipt URLs), customers, staff invites, settings, super-admin bootstrap script | Each role verified against the permission matrix |
| **6 Telegram** | Bot service, outbox worker (cron), receipt attachment, failure handling | Notifications delivered; outages retried without data loss |
| **7 Finalization** | Promotions/analytics polish, CSP, security review, E2E + mobile testing, deployment docs, production checklist | Production deploy on custom domain |

## Courier vehicles (0140)
The vehicle register (`vehicles`) is the single source of truth for what a courier rides. `private.sync_courier_vehicle` copies the courier's active vehicle (one per courier) into `courier_profiles` (vehicle, plate, make, model, insurance), so older screens keep working. Trigger `courier_profiles_duty_vehicle` refuses going on duty without an active vehicle (`no_vehicle`); `vehicles_sync_courier` re-syncs on every vehicle change and ends the shift (with a courier message) when the vehicle is taken back, put in repair or retired. Staff with `vehicles.manage` use `admin_assign_vehicle` (new bicycle with no details / register vehicle / take back) and `admin_vehicle_choices`; `admin_update_courier` now only sets phone and driving licence.

## Order feedback (0147)

`order_feedback` (one row per order: rating 1–5, comment ≤ 1000, `user_id`). Customers read only their own (RLS) and write only through `submit_order_feedback` (order must be theirs and `completed`; changeable for 7 days, then `feedback_closed`). Staff read all through `admin_order_feedback` (`reviews.manage`, Admin → Reviews → Order feedback). A shop reads feedback on orders that have an `order_shop_parts` row for it through `merchant_order_feedback` (no customer name; Business app → Sales & pay → Customer feedback). UI: `src/components/shop/order-feedback.tsx` on the order page, action `src/lib/orders/feedback-actions.ts` (rate limited).

In-store sales (0147): recording is switched off (`admin_create_instore_sale` revoked); past `channel = 'in_store'` orders remain and can be voided from the admin order page (`admin_void_instore_sale`).

## Excel exports for every feature (0149)

All Excel downloads live on **Reports → Excel exports** (`/admin/exports`), Super Admin only, grouped like the admin menu. Three routes build them:
- `/admin/exports/download?kind=…` — the original hand-built exports (orders, customers, products, wallet, KPIs, payouts, …).
- `/admin/exports/feature?kind=…` — one per feature (`src/lib/admin/feature-exports.ts` lists them: kind, menu group, permissions any-of, dated). Rows come from `public.admin_feature_export(kind, from, to)`, which returns `row_to_json` rows whose keys are the column names in order (people as User IDs; no ID-card numbers, IP hashes, receipt files or access codes).
- `/admin/exports/account?type=customer|courier|staff|shop_user&member=<User ID>` or `?shop=<id>` — everything about one account or shop (a box per type on the page; the route refuses a User ID of another type; customers can also be found by phone or email), one sheet each, from `public.admin_account_export` (`{title, sheets: {name: rows}}`; the sheets a role may see depend on the account kind and the caller's permissions, e.g. HR only with `hr.manage`).

Both SQL functions refuse anyone but the Super Admin with two-step login (aal2), then check the feature's permission (`private.require_any_view(text[])`). `src/lib/admin/xlsx.ts` turns rows into sheets (times in Warsaw wall clock, booleans yes/no, sheet names ≤ 31 chars) with the standard header style. Every download is recorded by `admin_log_export` (`export_<kind>`, `export_account` with the User ID or shop) and a copy goes to the receipts Telegram group (`sendExportCopy`). Rate limit: 20 per kind per hour (30 account files per hour).

## Identity verification (0150)

- `identity_checks` (one pending per user) holds the selfie/document paths and the ID number; only `identity.verify` can read it (RLS) or the `identity-checks` bucket. Users call `my_identity()` (never returns paths or the number) and `submit_identity_check()`; files are uploaded by the server action `src/lib/identity/actions.ts` after type check, rate limit and virus scan.
- `customer_accounts.identity_due_at / identity_verified_at / photo_path`. `private.identity_ok(uid)`: switched off (`website_settings.identity_verification`), not an app user (staff), verified, or still inside the grace period. `private.require_identity()` is called by `create_order_for_user`, `courier_offer_accept`, `private.partner_shop_required` and the `courier_profiles_aa_identity` trigger (going on duty).
- Approve (`admin_review_identity`) copies the selfie into the `profile-photos` bucket (`<user>/<uuid>.jpg`, owner and staff may read) and sets `photo_path`. UI: `src/components/identity/*`, admin `/admin/identity`, `app-users/[id]/identity-card.tsx`.
- 0151: the selfie and the ID document are separate checks (`identity_checks.part`), each approved or rejected on its own; `selfie_verified_at` + `document_verified_at` → `identity_verified_at` when both are set. `private.identity_part(user, part)` gives approved / pending / rejected / none. UI: `SelfieForm` and `DocumentForm` in `src/components/identity/identity-form.tsx`, server actions `submitIdentitySelfie` / `submitIdentityDocument`.
- 0152: an AFTER UPDATE trigger on `identity_checks` (pending → approved) queues `customer_identity_approved` through `private.enqueue_customer_email` (email + push; payload part / verified / other_status / app) and, for couriers, a `courier_notifications` row of kind `identity`.
- 0153: the same trigger also handles pending → rejected: `customer_identity_rejected` (payload part / note / app) and a courier notification with the reason.
- `IdentityBanner` (shop header, courier and Business layouts) appears only when the person is blocked (days over, nothing waiting for review) and never on `/…/verification`; before that the profile circle says Verify. The document form's photo inputs are `DocFile` upload buttons.

## Business app Home / Orders (0161)

- `/business` = Home: orders in progress only (`partner_orders` active stages + open `merchant_parts`), with numbers (in progress count + shop's share, to accept / to pack / packed / courier coming / ready for pickup / coming soon). `/business/orders` = history from `business_order_history(p_days)` (finished sold parts and pick-up orders, no customer details). Menu: Home, Orders, …, Payments (`/business/billing`, was “Fees”).
- Courier menu: Home (house icon), Money, Help, Settings; Notifications are a row inside Settings (unread badge on Settings).

## App sounds (0160)

- Sending: `uploadAppSound` calls `telegramSoon()` (the change is an admin_action for the Monitoring group). Safety net for any queued message: `/api/metrics` (Grafana, every minute) runs `dispatchSoon()` when `notifications_backlog` > 0 and fills the alert's details with the waiting kinds (`Telegram: admin action ×2`); an active alert's details are never empty ("–").
- One admin page, `/admin/app-sounds` (System group; courier sounds need `couriers.manage`, the shop sound `partners.manage`), for every app sound. Kinds: `courier_ring` (stored as before in `website_settings.courier.ringtone_path`, read by `courier_me`), `courier_online`, `courier_offline`, `shop_new_order` (in `website_settings.app_sounds`). `admin_set_app_sound(kind, path)` checks the permission and the path (`^(ringtones|sounds)/<uuid>.(mp3|ogg|wav|m4a)$`) and audits `app_sound_set`. Files: public bucket `app-sounds`, uploaded by `uploadAppSound` (`src/lib/admin/app-sound-actions.ts`) with the secret key only after `requireEdit` and a magic-byte audio check (max 2 MB). The Couriers & delivery Ringtone tab was removed (one place).
- Apps read `app_sounds()` (signed-in users). Courier: `AppSoundsProvider` in the layout; `StartWork` and `GoOffDuty` (`goOffDuty` action) unlock audio inside the tap (`prepareSound`, `src/lib/app-sound/play.ts`) and play the online / offline sound once the server answers; no file = built-in WebAudio tones (rising / falling).
- Business app: `NewOrderRinger` (selling shops) refreshes every 20 s and rings (file or built-in chime, repeating, vibration, “New order!” banner) while `merchant_new_order_signal()` (newest unaccepted `preparing` part, payment time in epoch seconds) is newer than the last one acknowledged on this phone (`localStorage` `business:ack-new-order`); it stops when tapped or when the order is accepted. `document.documentElement.dataset.lastSound` records the last sound for e2e tests.

## Admin help (top-right “Help”)

- Content lives in `src/content/admin-help/` (`manifest.json`, `articles/<slug>.md`, `screens/<name>.jpg`, `reviewed.json`) and is read from disk at request time (`src/lib/admin/help/articles.ts`, server only; `next.config.ts` `outputFileTracingIncludes` ships it with `/admin/help/**`).
- Pages: `/admin/help` (index + search), `/admin/help/[slug]` (article, `notFound()` unless `canRead`), `/admin/help/screens/[name]` (route handler: `requireAdmin`, the screenshot's article must be readable, `private` cache, `nosniff`). Renderer: `src/components/admin/help-body.tsx` (small Markdown subset, links only to `/admin/…` and `help:slug`).
- `canRead`: an article with `route` follows `ADMIN_ROUTES` anyOf + `SUPER_ADMIN_ONLY`; overviews use `anyOf` (any staff when missing). `helpRoutes(ctx)` gives the Help button `[address, slug]` pairs (route + `also`), longest first.
- Keeping it current: `scripts/admin-help-sync.mjs` (hashes of the `sources` code and of the article; `npm run help:sync`, `--check`, `--force <slug>`) and `scripts/admin-help-screens.cjs` (Playwright, local server only, `click` opens the first entry for detail pages). `tests/unit/admin-help.test.ts` enforces coverage and freshness.

## Working hours (0163)

`profiles.work_status` (available/break/meeting/lunch) while on duty; trigger `profiles_work_log` writes `staff_work_log` periods (on_duty/break/meeting/lunch) — no API writes. `staff_set_work_status`, `staff_work_report` (site time zone days). Only Available staff are auto-assigned. Duty/status changes are not row-audited as profile changes (no security-group "Admin action"). UI: header `DutyToggle` menu, `/admin/account/hours`, Duty board → Working hours, Excel `/admin/duty/hours-export` (Super Admin).
- Shop product take-down (0164): `admin_take_down_product` / `admin_restore_product` (products.approve) mark `products.taken_down_at`; the shop cannot relist (review rejected) until Abiye approves again. Admin shop page tabs: Overview, Products (`admin_shop_products`), Promotions, Payments, Billing, Documents.
- Admin look: `PageHeader` = dark `admin-hero` banner, `SubTabs` = pills, `StatCard strong`, shell `app-surface` + `app-header` (globals.css admin section). Form fields use `admin-field` (base-layer width) so width utilities override it.
- Support tickets (0165): closed = invisible to the ticket's customer/courier/shop (RLS + partner_ticket_visible); only `customer_ticket_to_rate` reaches a closed ticket (24 h, number only). Admin export: `admin_support_tickets_export` + `admin_support_ticket_messages` (sheet Conversations).
- Ticket availability (0166): `private.ticket_agents.available` follows duty: on duty + work_status 'available' + queue member (triggers on profiles and ticket_queue_members). No UI switch; the top bar shows a shift timer.
- Dates (0167): one format everywhere, dd.mm.yyyy (time 24 h, Warsaw). Display through `src/lib/datetime.ts` helpers only; form fields through `DateInput` (sends ISO values); Excel through `excelDates()`. Never `toLocaleDateString` with month names.

- 0168: resolved support tickets close automatically 24 h after being resolved (`close_stale_tickets`); closed tickets are hidden from all three apps (0165).
- 0170: `rate_limits` is UNLOGGED; monitoring bookkeeping writes only on change or every 2–5 minutes; pg_cron run history kept 2 days (`abiye-cron-cleanup`).

- News (0171): `news_posts` (RLS: public reads published posts whose time has come; writes need `news.manage`) + public `site-news` bucket; admin `/admin/news` (`src/lib/admin/news-actions.ts`, browser uploads checked server-side), public `/news` and `/news/[slug]` (`src/lib/news/news.ts`), home strip for signed-out visitors; CSP frame-src only youtube-nocookie.
- Careers (0172): `job_posts` (RLS: public reads published, time reached, not past `closes_on`; writes need `careers.manage`), one-row `careers_page` (heading, intro, background) + public `site-careers` bucket; admin `/admin/careers` (`src/lib/admin/careers-actions.ts`), public `/careers` (in-memory search/filter, `src/lib/careers/careers.ts`) and `/careers/[slug]`. Footer contact = icon buttons with a client pop-up card (`src/components/shop/footer-contact.tsx`).

**Biometric login (Courier / Business apps).** A Supabase WebAuthn MFA factor per phone (Settings → Biometric login) replaces the 6-digit authenticator code at `/admin/mfa` on that phone (aal2 from Supabase, so RLS and `private.session_alive` are unchanged); the phone stores its factor id in localStorage; offered only to the `courier` / `partner` permission sets; the code stays available. Needs WebAuthn MFA + relying party (`abiye.site`) switched on in Supabase Auth.

**Admin scrolling (laptop).** `src/app/admin/(panel)/layout.tsx` is `lg:h-dvh`: the page scrolls inside `admin-scroll`; `Table scroll` adds `.admin-fill` (and `Searchable` `.admin-fill-wrap`), which, as a direct child of `main.admin-main`, fills the remaining height (globals.css). Sticky elements in pages use `lg:top-0`.

**Admin list tools.** `Searchable` (client) filters rows already on the page: prefix word search, column dropdowns (`FACET_HEADERS`, badges, `[data-facet]`), From/To on row dates (`data-date` or first dd.mm.yyyy). Server-side search/filters stay the source of truth for lists bigger than one page.

**HR portal (0174).** Separate address `HR_HOST` (surface `hr`, `src/lib/security/hosts.ts`) serving `/hr` only (`src/app/hr`, own layout, every page `requirePermission("hr.manage")`). Employees live in `public.employees` (+ `employee_events`), written only through `hr_*` RPCs. Onboarding / leave / return / termination create Engineering `internal_tickets` from `hr_ticket_templates` (Super Admin, `/admin/hr-portal`). `private.hr_sync` (after each change + hourly pg_cron `abiye-hr-sync`) switches the linked profile's `is_active` by date. Photos: private bucket `employee-photos`, uploaded server-side after type check + virus scan, shown via 1-hour signed links (`src/lib/hr/photos.ts`).

**Timesheets + My team (0175).** Weekly `timesheets` built from `staff_work_log` by `private.ts_days` (site time zone; worked = on_duty + meeting), corrections in `timesheet_adjustments`, submit → supervisor approves / returns. Supervisor = role `manager` over `profiles.manager_id` (or Super Admin), checked by `private.is_supervisor_of`; pages guarded by `requireSupervisor()` (`/admin/team`). Shared UI `src/components/timesheet/timesheet-view.tsx` (employee, manager, HR). `employees.manager_id` ↔ `profiles.manager_id` synced by triggers.

**HR portal credentials (0176).** HR signs in with a separate HR password (`private.hr_passwords`); the server checks it (`hr_password_check`), opens a Supabase session with an unsent magic link (`auth.admin.generateLink` + `verifyOtp`) and records it in `private.hr_sessions`. `private.session_is_hr()` confines such a session to `hr.manage` (no role). `public.end_my_other_sessions()` implements one-device-per-account per session kind (HR vs everything else), used by `endOtherSessions()`.

**Service portal (0177).** Surface `service` (`SERVICE_HOST`) serving `/service` (`src/app/service`, layout = `StaffShell` with `SERVICE_ROUTES`). Records are the existing tables: `internal_tickets` (record_type incident / request / change, urgency, affected_service, assignment_group, resolution fields; changes in `service_changes`) and `support_tickets` (always request). Numbers come from `private.service_number()` (before insert, GUC `abiye.record_type`). `private.service_resolution_guard()` refuses resolved / closed without a resolution code unless the requester or the system closes it. All writes go through `service_*` RPCs (`src/lib/service/actions.ts`). Service portal sessions are recorded in `private.portal_sessions` (`mark_portal_session`, service_role) so `end_my_other_sessions()` only ends sessions of the same kind (main / hr / service).


## HR self-service (0178)

- `private.my_employee_id()` finds the employee row of `auth.uid()`; the employee RPCs (`my_employee`, `my_documents`, `my_document_path`, `my_course*`, `leave_*`, `my_leave_summary`, `hr_news_ack`) use it. HR RPCs (`hr_news_save/delete`, `hr_course_save/assign/unassign`, `leave_hr_decide`, `hr_set_leave_allowance`) need `hr.manage`.
- Tables: `hr_news` + `hr_news_reads`; `hr_courses`, `hr_course_questions` (HR-only: the right answers never reach employees; `my_course` returns questions without them) and `hr_course_assignments`; `hr_leave_requests` (pending_manager → pending_hr → approved / rejected / cancelled; `full_name` is copied so managers need no profile read).
- App: `/hr` layout lets in employees or hr.manage; menus in `src/lib/hr/nav.ts`; employee pages under `src/app/hr/me`, HR pages `/hr/leave`, `/hr/courses`, `/hr/news`; actions in `src/lib/hr/self-actions.ts` (employee: `requireAdmin` + RPC; HR: `requireEdit("hr.manage")`). `/hr` sends non-HR people to `/hr/me`.

### Portal sign-ins and calendar (0179, 0180)

- HR (`hr_sessions`) and service (`portal_sessions.portal = 'service'`) sessions are their own session kinds, opened only through `portalSignIn` with a per-portal password from `private.portal_passwords` (bcrypt), checked by the service-role-only `portal_password_check` (3 failures in 10 minutes → `locked_at` + Engineering ticket + sessions ended). Passwords are managed by `portal_access.manage` (`portal_set_password` / `portal_unlock` / `portal_remove`); a manager cannot reset their own unless Super Admin.
- `calendar_items` merges `calendar_events`, `service_changes` (planned dates) and approved `hr_leave_requests` for every office employee (`private.is_office_staff()`, which reads profiles directly because `current_role_key()` is NULL in HR sessions).


### App sign-ins by code (0181)
- `sms_codes` holds email or SMS codes (`channel`), issued by `public.code_issue` (service_role only). `src/lib/sms/service.ts` `sendCode`/`sendCodeToAccount` pick SMS when it is live for the number, else email (`src/lib/email/dispatch.ts` `sendAccountEmail`, dev file `EMAIL_DEV_OUTBOX`).
- Couriers / shop users: `src/lib/auth/app-second-step.ts` runs after the password (trusted device → done; else a device code → `/admin/mfa` AppCodeForm). `public.app_session_verify` records the session in `private.app_verified_sessions`; `private.mfa_verified()` = aal2 or such a row (courier/partner only).
- Reset by code: `/admin/password` (app surfaces or `?by=code`, `src/lib/auth/app-reset-actions.ts`) and `/account/forgot` for customers; `code_reset_ok` gates the new password for 15 minutes; `app_reset_done` ends sessions.
- Branded emails: `src/lib/email/branded.ts`; Auth templates generated into `supabase/templates/` and pasted into Supabase by the owner.


## Ticket queues without auto-assignment (0182)

- Tickets are only assigned by people: `Take` (self-assign through `admin_update_ticket`) or a member assigning another member. Triggers `support_tickets_auto_assign_staff` / `support_tickets_requeue_assign` were dropped; `private.auto_assign_ticket` returns null and `private.assign_waiting_tickets` returns 0 (kept so older callers such as `staff_heartbeat` keep working).
- Read vs write: `private.ticket_readable(level)` = any customer-service permission (all queues); `private.ticket_writable(level)` = queue permission AND `private.queue_member(auth.uid(), level)` (Super Admin always). `admin_ticket.staff` lists only queue members; `admin_update_ticket` rejects a non-member assignee (`invalid_assignee`).
- UI: `/service/queues/[queue]` (slugs in `src/lib/tickets/queues.ts` `QUEUE_SLUG`), one `SERVICE_ROUTES` entry per queue, per-queue badges from `admin_ticket_counts`. Ticket page: `TicketChat requesterOnly` + `TicketNotes` (both poll `admin_ticket_chat`; notes are `support_ticket_messages.internal`).

## Team chat — Abiye Chat (0183)

- Route group `src/app/admin/chat` (outside `(panel)`: own full-screen layout, admin session, `requireChat()` in `src/lib/chat/actions.ts` refuses HR / service sessions and courier / partner roles). Pages: `/admin/chat`, `/admin/chat/[room]`, `/browse`, `/new` (chat.create | chat.manage), `/manage` (chat.manage).
- Tables `chat_rooms` (channel | group | direct; `direct_key` = sorted pair), `chat_members` (owner | member, `last_read_id` for unread counts), `chat_messages` (text 1–4000, soft delete). RLS on with deny-all policies and no grants; every read / write goes through `chat_my_rooms`, `chat_room(room, after)` (also marks read), `chat_send/edit/delete`, `chat_direct`, `chat_create_room`, `chat_update_room`, `chat_set_member`, `chat_join/leave`, `chat_archive_room`, `chat_browse`, `chat_people`, `chat_admin_rooms`. Access helper `private.chat_user()` = `private.is_office_staff()`.
- Live updates by polling (`ChatSidebar` 5 s, `ChatRoomView` 3 s, `edited_since` carries edits / removals of the last 2 minutes). No storage bucket: the chat cannot carry files.

## Work email sign-in and All employees (0184)

- Sign-in email = `employees.work_email`: `private.work_email_follow` (AFTER UPDATE OF email on `auth.users`) copies it; `private.employee_work_email_lock` (BEFORE UPDATE OF work_email on `employees`) refuses other values for a linked record. Email change flow (`changeStaffEmail` in `src/lib/admin/staff-actions.ts`): `requireEdit("staff.manage")` + Super Admin + rate limit → `admin_staff_email_check` (staff account, valid, free) → secret-key `auth.admin.updateUserById` → `admin_staff_email_changed` (audit, drops the old email's lock row).
- New staff accounts with non-Gmail domains: `admin_staff_email_pass` inserts into `private.staff_email_passes` (5 min); `private.refuse_other_email_domains` accepts and consumes it.
- `private.employee_auto_link` (AFTER INSERT on `profiles`, staff only): link to an unlinked HR record with the same work email, else insert an `auto_started` record. `hr_link_account` deletes an `auto_started` record of that account that is `private.employee_replaceable` (no HR-made events, no reports).
- Lock: `admin_lock_staff(user, lock)` writes / deletes `login_lockouts` for the account's email (same lock as 3 wrong passwords), ends sessions on lock; `admin_staff_locks()` for the list.
- HR ownership: `private.require_staff_or_hr()` for `admin_save_team` / `admin_delete_team`; `private.employee_account_push` copies HR name and department to `profiles`; `hr_set_personal` sets date of birth / sex. UI: `src/app/hr/departments`, HR employee page renders `PersonHr` (staff_hr + documents).

## Employee emergency contact (0185)

- `employees.emergency_name` / `emergency_phone` (+international), written by `hr_set_emergency` (hr.manage) from `saveEmployee` in `src/lib/hr/actions.ts`. The HR portal employee page renders only `DocumentList` (no `HrForm` / `staff_hr`); `PersonHr` stays for couriers and shop users in App users.

## Team chat in the service portal (0186, code only)

- `src/app/service/chat/*` (moved from `src/app/admin/chat`), rendered inside `src/app/service/layout.tsx` (`StaffShell`); the chat layout uses negative margins to fill the content area. `requireChat()` (`src/lib/chat/actions.ts`) needs `ctx.serviceSession`. The service layout no longer 404s office staff without `SERVICE_ANY_OF` (chat-only menu, brand home `/service/chat`); `/service` redirects them to the chat. Proxy forwards `/admin/chat…` → `/service/chat…`.

## Staff email code (0186)

- Office staff second step = emailed code (purpose `staff`, sent by `sendStaffCode` to the session's own email right after the password in `signIn` / `portalSignIn`) + authenticator. `getMfaState().needsEmailCode` drives the `/admin/mfa` page; `verifyStaffCode` checks the code and calls `staff_code_verify` (secret key, after the code) to mark the session in `private.staff_code_sessions`. `private.mfa_verified()` requires both for office staff, so every RLS/permission check enforces it; `getMfaState().verified` follows the database value.

## App users: password only

- `signIn` accepts an email or an Ethiopian phone number; phones resolve to the login via `code_account_for` (kind `app` only). Courier / partner roles call `finishAppSecondStep(…, "device")` right after the password (`app_session_verify` marks the session; `how` keeps its 0181 values). Biometric code stays but is not part of sign-in.

### Wrong-password locks (0187)
`login_lockouts` has `locked_until` and `lock_count`. `private.login_locked_now(row)` = locked_at set and (locked_until null or in the future). Automatic locks last 15 min → 1 h → 24 h; `last_where = 'staff'` (All employees → Lock) forces `locked_until` null (trigger). `recordLoginFailure` ignores failures beyond 10 an hour per network (rate limit `login-fail:net:<ip hash>`).

### Privacy consent (0188)
`public.privacy_acceptances (user_id, policy_hash, source signup|app, accepted_at)`; RLS: own rows readable, written only by `accept_privacy()` (signed-in) and `record_signup_consent(uuid)` (service_role, after sign-up validation + rate limit). `private.privacy_policy_hash()` = sha256 of `website_settings.legal -> privacy`. `getPendingTerms()` returns `{ terms, accepted, termsDone, privacy }`; the gate asks for whatever is missing.

### Commission and seller privacy (0189)
- Abiye's commission is staff-only. Partner/courier RPCs never return it. The commission columns of `order_shop_parts`, `partner_shops` and `courier_earnings` are excluded from `authenticated`'s column grants. **A new column on these tables needs an explicit `grant select (col)` to authenticated** before the app can read it directly.
- Customers never learn which shop sells an item before payment. There are no public shop RPCs or pages. `collect_shop()` returns the city only. `private.orders_collect_seller` (BEFORE INSERT / UPDATE OF payment_status) strips seller details from `partner_snapshot` on unpaid collect orders and fills them in when `payment_status` becomes verified.

### Portal sign-in and sessions (0190)
- One email + password for the Admin (operations), OCS (staff), HR and Service portals. Each portal has its own sign-in action. A just-opened session is recorded with `portal_mark_session` (service role, after the password check + rate limit) as 'admin' / 'ocs' / 'hr' / 'service'. Unmarked sessions (apps, shop, local dev without hosts) are kind 'main'.
- `end_my_other_sessions` (after the second step) deletes only other sessions of the same kind. Staff sign-outs and sign-in refusals must use `signOut({ scope: "local" })`. The default global scope would end every portal.


### Identity check emails (branded)

`buildCustomerEmail` hands the two identity events to `buildIdentityEmail` (`src/lib/email/branded.ts`), so they share the account-email frame with the code emails. `EmailContext` carries optional `courierUrl` / `businessUrl` (from `surfaceUrl`) so the button opens the courier or business app; without an address the email names the app instead.

### Checkout area search

`searchPickupPlaces` is a public server action (validated, rate-limited per IP hash) that only forwards the typed text to the geocoder. The position it returns, like the browser's own location, stays in the browser and only sorts the pick-up points client-side (`kmBetween`); prices still come from the server.

### Android apps (Trusted Web Activity)

The store/test apps are PWABuilder TWAs of each address. `/.well-known/assetlinks.json` is answered per host from `ANDROID_APP_*` / `ANDROID_CERT_*` so the app opens without a browser bar; see `docs/ANDROID_APPS.md`.

## Email verification and activation (0192)

Every account has one verified email in `email_verifications` (sign-in email for email accounts, contact email for phone accounts). The shop / Courier / Business layouts render `EmailCheckGate` instead of the app while `email_verification_status().verified` is false. Proof of ownership is recorded by the service role only: right emailed codes (`checkSmsCode` → `email_mark_verified`) and followed email links (`/auth/confirm`). Accounts created by staff are made with `auth.admin.generateLink({type: "invite"})` and receive the website's own activation email (`buildActivationEmail`); the link lands on `/auth/confirm?app=…`, then `/account/reset-password?activate=…`, then the app's sign-in. Re-sends use a recovery link.

## Self-service account deletion (0193)

`DeleteAccountSection` (shop / Courier / Business Settings) reads `my_account_delete_check()`; `deleteMyAccount` re-checks the password with a non-persistent client, rate-limits, then calls `account_self_delete` with the secret key. That function refuses while `private.account_delete_blockers` is non-empty and otherwise anonymises in place, returning storage paths to remove and whether records (orders, wallet, earnings) must stay. With no records the auth user is deleted; otherwise it is scrubbed (dead email, random password, ban). `/delete-account` is the public explanation page used for the app stores.

## Monitoring of the newer features (0194)

`private.metrics_more()` adds numbers and `alert_ids` for ID checks, email verification, activation, self-deletion, service SLA and HR leave without rewriting the large `metrics_snapshot()`; `private.metrics_full()` merges them (alert IDs merged key by key) with `alert_details()`, and both monitoring entry points return it. `alertLink()` sends `/service` and `/hr` alert links to those portals' hosts.

## Team chat Directory (0195)

`chat_directory()` is the only read path for staff contact cards: a security-definer function that picks safe columns from `profiles` + `employees` (+ the sign-in email) for office staff, so `employees` keeps its HR-only RLS. The page signs `employee-photos` links with the secret key only after `requireChat()` and a rate limit.

## Staff password reset by email (0196)

`requestStaffReset` / `finishStaffReset`: rate limits first, then `staff_reset_account()` (service role) decides whether an email code is sent (always the same answer). The authenticator code is verified without the password by verifying a server-generated magic-link token in a non-persistent client and calling `mfa.challengeAndVerify`; only then is the email code consumed and the password set with the admin API, followed by `app_reset_done` (sessions removed, lock cleared, audit).

## Team chat mentions (0197)

Mentions are tokens in the message body (`<@uuid>`, `<@all>`); the client converts @Name ↔ tokens using the room's member list. `chat_send`/`chat_edit` call `private.chat_record_mentions()`, which writes `chat_mentions` rows only for current members other than the author (@all: channels and groups). Unread mention counts use the member's `last_read_id`, so opening a room clears them. `ChatNotifier` compares each room's `last_mention.id` between polls to choose the mention tone + toast over the message tone.

## Careers in the HR portal (0198)

`/hr/careers` (requirePermission careers.manage) replaces `/admin/careers` (now a redirect). HR portal sessions filter permissions to an allow-list in `private.has_permission`, `private.can_view` and `my_admin_context`: `hr.manage` and `careers.manage`. Storage uploads to `site-careers` and the `job_posts` / `careers_page` RLS therefore work from an HR session.
