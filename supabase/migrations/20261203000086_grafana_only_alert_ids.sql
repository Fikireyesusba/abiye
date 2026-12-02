-- =============================================================================
-- 0086 GRAFANA IS THE ONLY MONITORING ALERT SOURCE + IDs IN EVERY ALERT
--   * metrics_snapshot.alert_ids: for each Grafana alert, what it is about — User IDs (6 digits), order / ticket /
--     top-up numbers, SKUs, vehicle plates. Never names or emails. /api/metrics adds a link to the admin page.
--   * The website no longer posts monitoring / security / admin-change / stock messages to Telegram at all
--     (the "Monitoring alerts are sent by Grafana" switch and the stock group are removed). Every event is still
--     recorded (Security, Activity log, Delivery monitor, Documents, Inventory).
-- =============================================================================

-- User ID of the account with this email (null when there is none).
create or replace function private.member_of_email(p_email text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select private.member_of(u.id) from auth.users u where lower(u.email) = lower(p_email) limit 1
$$;
revoke all on function private.member_of_email(text) from public;

-- What an expiring item is, without names: User ID for people's documents / licences, plate for vehicles.
create or replace function private.expiring_ref(p_item text, p_ref uuid, p_who text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_item like 'courier\_%' then coalesce(private.member_of(p_ref), 'courier')
    when p_item like 'vehicle\_%' then coalesce(p_who, 'vehicle')
    else coalesce((select coalesce(private.member_of(d.profile_id), v.plate_number) from public.documents d
                    left join public.vehicles v on v.id = d.vehicle_id where d.id = p_ref), 'document')
  end
$$;
revoke all on function private.expiring_ref(text, uuid, text) from public;

-- ------------------------------------------------------------ Grafana metrics (+ alert_ids)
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
    -- 0085: last 15 minutes by kind (one Grafana alert per failed sign-in burst).
    'security_events_15m', (select coalesce(jsonb_object_agg(kind, n), '{}'::jsonb) from (
        select kind, count(*) as n from public.security_events where created_at > now() - interval '15 minutes' group by 1) x),
    'security_events_24h', (select coalesce(jsonb_object_agg(kind, n), '{}'::jsonb) from (
        select kind, count(*) as n from public.security_events where created_at > now() - interval '24 hours' group by 1) x),
    'upload_scans_24h', (select coalesce(jsonb_object_agg(result, n), '{}'::jsonb) from (
        select result, count(*) as n from public.upload_scans where created_at > now() - interval '24 hours' group by 1) x),
    'documents_expiring_30d', (select count(*) from private.expiring_items(30) where expires_on >= current_date),
    'documents_expired', (select count(*) from private.expiring_items(0) where expires_on < current_date),
    'cron_last_run_age_seconds', (select coalesce(jsonb_object_agg(name, extract(epoch from now() - last_run_at)::int), '{}'::jsonb) from public.cron_runs),
    'cron_last_ok', (select coalesce(jsonb_object_agg(name, case when last_ok then 1 else 0 end), '{}'::jsonb) from public.cron_runs),
    'monitor_last_scan_age_seconds', coalesce(extract(epoch from now() - nullif(private.setting('delivery_monitor') ->> 'last_scan_at', '')::timestamptz)::int, -1),
    -- 0086: what each Grafana alert is about — User IDs, order / ticket numbers, SKUs, plates (no names, no emails).
    'alert_ids', jsonb_build_object(
      -- "Waited too long" lists hold only items past the limit, so Grafana fires at once (no pending period to restart).
      'payments_waiting_1h', (select coalesce(jsonb_agg(o.order_number order by s.submitted_at), '[]'::jsonb)
          from public.payment_submissions s join public.orders o on o.id = s.order_id
         where s.status = 'pending' and s.submitted_at < now() - interval '60 minutes'),
      'topups_waiting_1h', (select coalesce(jsonb_agg(coalesce(t.topup_number::text, private.member_of(t.user_id)) order by t.created_at), '[]'::jsonb)
          from public.wallet_topups t where t.status = 'pending' and t.created_at < now() - interval '60 minutes'),
      'no_courier_30m', (select coalesce(jsonb_agg(order_number order by payment_verified_at), '[]'::jsonb) from public.orders
          where payment_status = 'verified' and (fulfillment_method = 'delivery' or partner_shop_id is not null)
            and status in ('confirmed', 'processing') and courier_id is null and payment_verified_at < now() - interval '30 minutes'),
      'waiting_courier', (select coalesce(jsonb_agg(order_number order by payment_verified_at), '[]'::jsonb) from public.orders
          where payment_status = 'verified' and (fulfillment_method = 'delivery' or partner_shop_id is not null)
            and status in ('confirmed', 'processing') and courier_id is null),
      'locked', (select coalesce(jsonb_agg(order_number), '[]'::jsonb) from public.orders
          where status in ('out_for_delivery', 'ready_for_pickup') and (delivery_code_tries >= 5 or handoff_tries >= 5)),
      'late', (select coalesce(jsonb_agg(distinct x.order_number), '[]'::jsonb) from private.delivery_overdue() x),
      'sold_out', (select coalesce(jsonb_agg(sku order by sku), '[]'::jsonb) from public.products
          where status = 'active' and track_inventory and stock_quantity <= 0),
      'low_stock', (select coalesce(jsonb_agg(sku order by stock_quantity, sku), '[]'::jsonb) from public.products
          where status = 'active' and track_inventory and stock_quantity > 0 and stock_quantity <= low_stock_threshold),
      'documents_expiring', (select coalesce(jsonb_agg(private.expiring_ref(e.item, e.ref_id, e.who) order by e.expires_on), '[]'::jsonb)
          from private.expiring_items(30) e where e.expires_on >= current_date),
      'documents_expired', (select coalesce(jsonb_agg(private.expiring_ref(e.item, e.ref_id, e.who) order by e.expires_on), '[]'::jsonb)
          from private.expiring_items(0) e where e.expires_on < current_date),
      'accounts_waiting_2h', (select coalesce(jsonb_agg(c.member_id::text order by c.created_at), '[]'::jsonb) from public.customer_accounts c
          where c.approval_status = 'pending' and not exists (select 1 from public.profiles p where p.id = c.id)
            and c.created_at < now() - interval '2 hours'),
      'support_open', (select coalesce(jsonb_agg(ticket_number order by created_at), '[]'::jsonb) from public.support_tickets
          where status in ('open', 'in_progress')),
      'refunds_due_1d', (select coalesce(jsonb_agg(o.order_number order by o.cancelled_at), '[]'::jsonb) from public.orders o
          where o.status = 'cancelled' and o.payment_verified_at is not null and private.order_refund_due(o) > 0
            and coalesce(o.cancelled_at, o.updated_at) < now() - interval '1 day'),
      'signin_customer', (select coalesce(jsonb_agg(distinct coalesce(private.member_of(s.user_id), private.member_of_email(s.email), 'no account')), '[]'::jsonb)
          from public.security_events s where s.kind = 'customer_login_failed' and s.created_at > now() - interval '15 minutes'),
      'signin_staff', (select coalesce(jsonb_agg(distinct coalesce(private.member_of(s.user_id), private.member_of_email(s.email), 'no account')), '[]'::jsonb)
          from public.security_events s where s.kind in ('admin_login_failed', 'admin_mfa_failed', 'admin_login_not_staff', 'staff_customer_login')
           and s.created_at > now() - interval '15 minutes'),
      'suspicious_emails', (select coalesce(jsonb_agg(coalesce(private.member_of_email(x.e), 'no account')), '[]'::jsonb) from (
          select distinct lower(s.email) as e from public.security_events s
           where s.created_at > now() - interval '24 hours' and s.email is not null and s.kind <> 'admin_login_success') x
          where not private.email_is_blocked(x.e) and private.email_risk_24h(x.e) >= 6),
      'admin_changes', (select coalesce(jsonb_agg(distinct coalesce(private.member_of(a.actor_id), 'system')), '[]'::jsonb)
          from public.audit_logs a where a.created_at > now() - interval '15 minutes' and private.is_sensitive_admin_action(a.action, a.entity_type))),
    'database_size_bytes', pg_database_size(current_database()),
    'at', now())
$$;
revoke all on function public.metrics_snapshot() from public, anon, authenticated;
grant execute on function public.metrics_snapshot() to service_role;

-- ------------------------------------------------------------ Telegram: monitoring alerts only from Grafana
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
  -- 0086: Grafana is the only source of monitoring and security alerts (no switch, no stock group any more).
  if new.event_type in ('delivery_alert', 'delivery_pin_alert', 'document_expiry', 'low_stock', 'out_of_stock', 'stock_test',
                        'security_event', 'security_alert', 'admin_action') then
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

-- The switch is gone: keep the stored setting tidy.
update public.website_settings set value = value - 'grafana_alerts' where key = 'monitoring';
drop function if exists public.admin_set_grafana_alerts(boolean);
