-- =============================================================================
-- 0083 REVENUE IN SYNC + GRAFANA TAKES SECURITY ALERTS
--   * One revenue rule for the dashboard and Grafana: an order counts with what was paid minus refunds; an order
--     cancelled after payment counts 0 (its money goes back to the customer). "Paid orders" leaves cancelled ones out.
--     New figures: refunds total, paid-then-cancelled amount, money still to give back (cancelled, not paid by balance,
--     not yet refunded).
--   * Grafana metrics: high-risk emails, staff sign-ins today, sensitive admin changes (15 min / today), refunds due,
--     orders cancelled after payment this month.
--   * "Monitoring alerts are sent by Grafana" now also stops the website's security (sign-ins, suspicious emails) and
--     "admin changed something" Telegram messages. Work messages stay (payments, printing, support, receipts, Excel,
--     account approvals, promotions, internal requests).
-- =============================================================================

-- Revenue of one order (ETB): paid − refunded; 0 when it was cancelled after payment.
create or replace function private.order_net_revenue(o public.orders)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select case when o.payment_status not in ('verified', 'refunded') or o.status = 'cancelled' then 0
              else greatest(o.total_etb - coalesce(o.refunded_etb, 0), 0) end
$$;
-- Money still owed back for an order cancelled after payment (orders paid from the balance are refunded to it automatically).
create or replace function private.order_refund_due(o public.orders)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select case when o.status = 'cancelled' and o.payment_verified_at is not null and o.payment_method is distinct from 'wallet'
              then greatest(o.total_etb - coalesce(o.refunded_etb, 0), 0) else 0 end
$$;
-- The activity-log entries the "admin changed something" Telegram message reports (same list as private.feed_admin_action).
create or replace function private.is_sensitive_admin_action(p_action text, p_entity_type text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_action in ('email_blocked', 'email_unblocked', 'security_reviewed', 'data_reset', 'audit_cleared', 'mfa_reset',
                      'wallet_adjusted', 'customer_deactivated', 'customer_reactivated', 'customer_deleted', 'password_reset_sent',
                      'receipt_archive_set', 'receipt_archive_backfill')
      or p_action like 'export\_%'
      or p_entity_type in ('profiles', 'role_permissions', 'bank_accounts', 'website_settings')
$$;
revoke all on function private.order_net_revenue(public.orders) from public;
revoke all on function private.order_refund_due(public.orders) from public;
revoke all on function private.is_sensitive_admin_action(text, text) from public;

-- ------------------------------------------------------------ dashboard
create or replace function public.admin_dashboard_stats(p_days integer default 14)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid       uuid := (select auth.uid());
  v_all       boolean := private.has_permission('orders.view_all');
  v_assigned  boolean := private.has_permission('orders.view_assigned');
  v_revenue   boolean := private.has_permission('analytics.view');
  v_days      integer := greatest(1, least(coalesce(p_days, 14), 90));
  v_today     date := (now() at time zone 'Europe/Warsaw')::date;
  v_result    jsonb;
begin
  perform private.require_permission('dashboard.view');

  with visible as (
    -- An order exists once its payment is accepted (verified or later refunded).
    select o.*, coalesce(o.payment_verified_at, o.created_at) as accepted_at from public.orders o
    where (v_all or (v_assigned and o.assigned_to = v_uid))
      and o.payment_status in ('verified', 'refunded')
  )
  select jsonb_build_object(
    -- Paid orders that were later cancelled are not counted (shown separately).
    'orders_total', (select count(*) from visible where status <> 'cancelled'),
    'orders_today', (select count(*) from visible where status <> 'cancelled' and (accepted_at at time zone 'Europe/Warsaw')::date = v_today),
    'orders_cancelled_paid', (select count(*) from visible where status = 'cancelled'),
    'awaiting_processing', (select count(*) from visible where status in ('confirmed', 'processing')),
    'awaiting_payment', 0,
    'pending_payments', case when private.has_permission('payments.view')
        then (select count(*) from public.payment_submissions where status = 'pending') end,
    'products_active', case when private.has_permission('products.view')
        then (select count(*) from public.products where status = 'active') end,
    'low_stock', case when private.has_permission('products.view') or private.has_permission('inventory.manage')
        then (select count(*) from public.products where status = 'active' and track_inventory
              and stock_quantity > 0 and stock_quantity <= low_stock_threshold) end,
    'out_of_stock', case when private.has_permission('products.view') or private.has_permission('inventory.manage')
        then (select count(*) from public.products where status = 'active' and track_inventory and stock_quantity = 0) end,
    'printing_open', case when private.has_permission('printing.view')
        then (select count(*) from public.printing_jobs where status in ('awaiting_quote', 'printing', 'ready')) end,
    -- Revenue = paid orders − refunds, without orders cancelled after payment (same rule as Grafana).
    'revenue_verified_total', case when v_revenue
        then (select coalesce(sum(private.order_net_revenue(o)), 0) from public.orders o where o.payment_status in ('verified', 'refunded')) end,
    'revenue_verified_period', case when v_revenue
        then (select coalesce(sum(private.order_net_revenue(o)), 0) from public.orders o where o.payment_status in ('verified', 'refunded')
              and (o.payment_verified_at at time zone 'Europe/Warsaw')::date > v_today - v_days) end,
    'revenue_gross_total', case when v_revenue
        then (select coalesce(sum(total_etb), 0) from public.orders where payment_status in ('verified', 'refunded')) end,
    'refunds_total', case when v_revenue then (select coalesce(sum(amount_etb), 0) from public.order_refunds) end,
    'cancelled_paid_etb', case when v_revenue
        then (select coalesce(sum(total_etb), 0) from public.orders where payment_status in ('verified', 'refunded') and status = 'cancelled') end,
    'refunds_due_etb', case when v_revenue
        then (select coalesce(sum(private.order_refund_due(o)), 0) from public.orders o where o.status = 'cancelled' and o.payment_verified_at is not null) end,
    'daily', (
      select jsonb_agg(jsonb_build_object(
               'day', d.day,
               'orders', (select count(*) from visible v where (v.accepted_at at time zone 'Europe/Warsaw')::date = d.day),
               'revenue', case when v_revenue then (
                   select coalesce(sum(private.order_net_revenue(o)), 0) from public.orders o
                    where o.payment_status in ('verified', 'refunded')
                      and (o.payment_verified_at at time zone 'Europe/Warsaw')::date = d.day) end)
             order by d.day)
      from (select generate_series(v_today - (v_days - 1), v_today, interval '1 day')::date as day) d
    )
  ) into v_result;
  return v_result;
end;
$$;

-- ------------------------------------------------------------ Grafana metrics
create or replace function public.metrics_snapshot()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with t as (
    select date_trunc('day', now() at time zone 'Europe/Warsaw') at time zone 'Europe/Warsaw' as day,
           date_trunc('month', now() at time zone 'Europe/Warsaw') at time zone 'Europe/Warsaw' as month
  )
  select jsonb_build_object(
    'orders_by_status', (select coalesce(jsonb_object_agg(s, n), '{}'::jsonb) from (
        select status::text as s, count(*) as n from public.orders
         where status not in ('completed', 'cancelled', 'expired') or updated_at >= (select day from t) group by 1) x),
    'orders_paid_today', (select count(*) from public.orders where payment_verified_at >= (select day from t)),
    'orders_created_today', (select count(*) from public.orders where created_at >= (select day from t)),
    'orders_completed_today', (select count(*) from public.orders where status = 'completed' and updated_at >= (select day from t)),
    'orders_cancelled_today', (select count(*) from public.orders where status = 'cancelled' and cancelled_at >= (select day from t)),
    -- Revenue = orders paid in the period, minus refunds, without orders cancelled after payment (same rule as the dashboard).
    'revenue_today_etb', (select coalesce(sum(private.order_net_revenue(o)), 0) from public.orders o where o.payment_status in ('verified', 'refunded') and o.payment_verified_at >= (select day from t)),
    'revenue_month_etb', (select coalesce(sum(private.order_net_revenue(o)), 0) from public.orders o where o.payment_status in ('verified', 'refunded') and o.payment_verified_at >= (select month from t)),
    'revenue_gross_month_etb', (select coalesce(sum(total_etb), 0) from public.orders where payment_status in ('verified', 'refunded') and payment_verified_at >= (select month from t)),
    'orders_cancelled_after_payment_month', (select count(*) from public.orders where status = 'cancelled' and payment_verified_at is not null and cancelled_at >= (select month from t)),
    'refunds_due_etb', (select coalesce(sum(private.order_refund_due(o)), 0) from public.orders o where o.status = 'cancelled' and o.payment_verified_at is not null),
    'refunds_today_etb', (select coalesce(sum(amount_etb), 0) from public.order_refunds where created_at >= (select day from t)),
    'refunds_month_etb', (select coalesce(sum(amount_etb), 0) from public.order_refunds where created_at >= (select month from t)),
    'payments_pending', (select count(*) from public.payment_submissions where status = 'pending'),
    'payments_oldest_pending_minutes', (select coalesce(extract(epoch from now() - min(submitted_at)) / 60, 0)::int from public.payment_submissions where status = 'pending'),
    'topups_pending', (select count(*) from public.wallet_topups where status = 'pending'),
    'deliveries', (select jsonb_build_object(
        'waiting_courier', count(*) filter (where status in ('confirmed', 'processing') and courier_id is null),
        'to_pick_up', count(*) filter (where status in ('confirmed', 'processing') and courier_id is not null),
        'on_the_way', count(*) filter (where status = 'out_for_delivery'),
        'at_partner_shops', count(*) filter (where status = 'ready_for_pickup' and partner_shop_id is not null),
        'locked', count(*) filter (where status in ('out_for_delivery', 'ready_for_pickup') and (delivery_code_tries >= 5 or handoff_tries >= 5)))
        from public.orders where payment_status = 'verified' and (fulfillment_method = 'delivery' or partner_shop_id is not null)
          and status in ('confirmed', 'processing', 'out_for_delivery', 'ready_for_pickup')),
    'deliveries_late', (select coalesce(jsonb_object_agg(kind, n), '{}'::jsonb) from (select kind, count(*) as n from private.delivery_overdue() group by 1) x),
    'delivered_today', (select count(*) from public.orders where status = 'completed' and delivered_at >= (select day from t)),
    'couriers_online', (select count(*) from public.courier_profiles cp join public.profiles p on p.id = cp.profile_id and p.is_active where cp.on_duty),
    'couriers_active', (select count(*) from public.profiles p join public.admin_roles r on r.id = p.role_id and r.key = 'courier' where p.is_active and p.removed_at is null),
    'wrong_pins_today', (select count(*) from public.audit_logs where action = 'pin_wrong' and created_at >= (select day from t)),
    'printing_jobs', (select coalesce(jsonb_object_agg(s, n), '{}'::jsonb) from (
        select status::text as s, count(*) as n from public.printing_jobs where status not in ('completed', 'cancelled') group by 1) x),
    'support_open', (select count(*) from public.support_tickets where status in ('open', 'in_progress')),
    'accounts_pending_approval', (select count(*) from public.customer_accounts where approval_status = 'pending'),
    'signups_today', (select count(*) from public.customer_accounts where created_at >= (select day from t)),
    'customers_total', (select count(*) from public.customer_accounts),
    'products_active', (select count(*) from public.products where status = 'active'),
    'products_low_stock', (select count(*) from public.products where status = 'active' and track_inventory and stock_quantity > 0 and stock_quantity <= low_stock_threshold),
    'products_out_of_stock', (select count(*) from public.products where status = 'active' and track_inventory and stock_quantity <= 0),
    'notifications_24h', (select coalesce(jsonb_object_agg(s, n), '{}'::jsonb) from (
        select status::text as s, count(*) as n from public.notifications_outbox where created_at > now() - interval '24 hours' group by 1) x),
    'notifications_backlog', (select count(*) from public.notifications_outbox where status in ('pending', 'failed') and created_at < now() - interval '10 minutes'),
    'security_high_risk_emails', (select count(*) from (select distinct lower(s.email) as e from public.security_events s
        where s.created_at > now() - interval '24 hours' and s.email is not null and s.kind <> 'admin_login_success') x
        where not private.email_is_blocked(x.e) and private.email_risk_24h(x.e) >= 6),
    'staff_signins_today', (select count(*) from public.security_events where kind = 'admin_login_success' and created_at >= (select day from t)),
    'admin_changes_15m', (select count(*) from public.audit_logs a where a.created_at > now() - interval '15 minutes' and private.is_sensitive_admin_action(a.action, a.entity_type)),
    'admin_changes_today', (select count(*) from public.audit_logs a where a.created_at >= (select day from t) and private.is_sensitive_admin_action(a.action, a.entity_type)),
    'security_events_24h', (select coalesce(jsonb_object_agg(kind, n), '{}'::jsonb) from (
        select kind, count(*) as n from public.security_events where created_at > now() - interval '24 hours' group by 1) x),
    'upload_scans_24h', (select coalesce(jsonb_object_agg(result, n), '{}'::jsonb) from (
        select result, count(*) as n from public.upload_scans where created_at > now() - interval '24 hours' group by 1) x),
    'documents_expiring_30d', (select count(*) from private.expiring_items(30) where expires_on >= current_date),
    'documents_expired', (select count(*) from private.expiring_items(0) where expires_on < current_date),
    'cron_last_run_age_seconds', (select coalesce(jsonb_object_agg(name, extract(epoch from now() - last_run_at)::int), '{}'::jsonb) from public.cron_runs),
    'cron_last_ok', (select coalesce(jsonb_object_agg(name, case when last_ok then 1 else 0 end), '{}'::jsonb) from public.cron_runs),
    'monitor_last_scan_age_seconds', coalesce(extract(epoch from now() - nullif(private.setting('delivery_monitor') ->> 'last_scan_at', '')::timestamptz)::int, -1),
    'database_size_bytes', pg_database_size(current_database()),
    'at', now())
$$;
revoke all on function public.metrics_snapshot() from public, anon, authenticated;
grant execute on function public.metrics_snapshot() to service_role;

-- ------------------------------------------------------------ Telegram: Grafana takes security + admin-change alerts
create or replace function private.telegram_filter()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.channel <> 'telegram' then return new; end if;
  if new.event_type in ('order_placed', 'order_status', 'printing_status', 'order_cancelled', 'payment_rejected', 'notification_copy', 'printing_request') then
    return null;
  end if;
  -- Monitoring alerts handed over to Grafana (no duplicates).
  -- 0083: security (sign-ins, suspicious emails) and sensitive admin changes too — Grafana alerts on their counts.
  if new.event_type in ('delivery_alert', 'delivery_pin_alert', 'document_expiry', 'low_stock', 'out_of_stock',
                        'security_event', 'security_alert', 'admin_action')
     and coalesce((private.setting('monitoring') ->> 'grafana_alerts')::boolean, false) then
    return null;
  end if;
  if new.event_type in ('new_order', 'payment_resubmitted') then
    -- Printing orders are marked (own title in Telegram) and always announced.
    if exists (select 1 from public.order_items i
                where i.order_id = case when coalesce(new.payload ->> 'order_id', '') ~ '^[0-9a-fA-F-]{36}$' then (new.payload ->> 'order_id')::uuid end
                  and i.item_type = 'printing') then
      new.payload := new.payload || jsonb_build_object('printing', true);
    elsif not private.feed_on('pending_payments') then
      return null;
    end if;
  end if;
  return new;
end;
$$;
