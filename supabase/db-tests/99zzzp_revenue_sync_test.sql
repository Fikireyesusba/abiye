-- 0083: one revenue rule (dashboard = Grafana): paid − refunds, cancelled-after-payment counts 0; Grafana takes security alerts.
\ir _helpers.sql
select pg_temp.login(:super);
select public.admin_dashboard_stats(14) as d0 \gset
reset role;
select public.metrics_snapshot() as m0 \gset

-- three paid orders: A kept, B cancelled after payment (bank), C partly refunded
set role service_role;
create temp table t_o as
  select n, public.create_order_for_user(:customer, pg_temp.order_payload(gen_random_uuid(),
    jsonb_build_array(jsonb_build_object('type', 'product', 'product_id', '20000000-0000-0000-0000-000000000007', 'quantity', 1)), 'pickup')) as r
    from generate_series(1, 3) n;
reset role;
create temp table t_ids as select n, (r ->> 'order_id')::uuid as id from t_o;
grant select on t_ids to authenticated;
update public.orders set status = 'confirmed', payment_status = 'verified', payment_verified_at = now(), payment_method = 'bank_transfer'
 where id in (select id from t_ids);
select total_etb as total from public.orders where id = (select id from t_ids where n = 1) \gset
update public.orders set status = 'cancelled', cancelled_at = now() where id = (select id from t_ids where n = 2);
select pg_temp.login(:super);
select public.admin_refund_order((select id from t_ids where n = 3), 200, 'cash', 'damaged', 'Scratched box', null);
select public.admin_dashboard_stats(14) as d1 \gset
reset role;
select public.metrics_snapshot() as m1 \gset

select pg_temp.ok((:'d1'::jsonb ->> 'revenue_verified_total')::numeric - (:'d0'::jsonb ->> 'revenue_verified_total')::numeric = 2 * :total - 200,
  'dashboard revenue: A + C − refund; the order cancelled after payment counts 0');
select pg_temp.ok((:'d1'::jsonb ->> 'revenue_verified_period')::numeric - (:'d0'::jsonb ->> 'revenue_verified_period')::numeric = 2 * :total - 200,
  'last 14 days: same rule');
select pg_temp.ok((select (x ->> 'revenue')::numeric from jsonb_array_elements(:'d1'::jsonb -> 'daily') x order by x ->> 'day' desc limit 1)
                - (select (x ->> 'revenue')::numeric from jsonb_array_elements(:'d0'::jsonb -> 'daily') x order by x ->> 'day' desc limit 1) = 2 * :total - 200,
  'daily chart bar for today: same rule');
select pg_temp.ok((:'d1'::jsonb ->> 'orders_total')::int - (:'d0'::jsonb ->> 'orders_total')::int = 2
                  and (:'d1'::jsonb ->> 'orders_cancelled_paid')::int - (:'d0'::jsonb ->> 'orders_cancelled_paid')::int = 1,
  'paid orders: 2 (the cancelled one shown separately)');
select pg_temp.ok((:'d1'::jsonb ->> 'refunds_due_etb')::numeric - (:'d0'::jsonb ->> 'refunds_due_etb')::numeric = :total,
  'money still to give back: the cancelled bank-paid order');
select pg_temp.ok((:'m1'::jsonb ->> 'revenue_today_etb')::numeric - (:'m0'::jsonb ->> 'revenue_today_etb')::numeric = 2 * :total - 200
                  and (:'m1'::jsonb ->> 'revenue_month_etb')::numeric - (:'m0'::jsonb ->> 'revenue_month_etb')::numeric = 2 * :total - 200,
  'Grafana revenue today / month = dashboard rule');
select pg_temp.ok((:'m1'::jsonb ->> 'refunds_due_etb')::numeric - (:'m0'::jsonb ->> 'refunds_due_etb')::numeric = :total
                  and (:'m1'::jsonb ->> 'refunds_today_etb')::numeric - (:'m0'::jsonb ->> 'refunds_today_etb')::numeric = 200,
  'Grafana: refunds today and money still to give back');

-- refunding the cancelled order clears what is due; revenue unchanged
select pg_temp.login(:super);
select public.admin_refund_order((select id from t_ids where n = 2), :total, 'bank_transfer', 'cancelled', 'Order cancelled', 'FT-1');
select public.admin_dashboard_stats(14) as d2 \gset
reset role;
select pg_temp.ok((:'d2'::jsonb ->> 'refunds_due_etb')::numeric = (:'d0'::jsonb ->> 'refunds_due_etb')::numeric
                  and (:'d2'::jsonb ->> 'revenue_verified_total')::numeric = (:'d1'::jsonb ->> 'revenue_verified_total')::numeric,
  'cancelled order refunded: nothing due any more, revenue not reduced twice');

-- Grafana takes security + admin-change alerts when the switch is on
insert into public.website_settings (key, value, is_public) values ('monitoring', '{"grafana_alerts": true}', false)
  on conflict (key) do update set value = public.website_settings.value || '{"grafana_alerts": true}';
delete from public.notifications_outbox where event_type in ('security_event', 'admin_action', 'security_test', 'internal_ticket');
select private.enqueue_notification('security_event', 'test:sec:1', '{"kind":"admin_login_failed"}');
select private.enqueue_notification('admin_action', 'test:adm:1', '{"action":"insert"}');
select private.enqueue_notification('security_test', 'test:sectest:1', '{}');
select private.enqueue_notification('internal_ticket', 'test:it:1', '{}');
select pg_temp.ok((select count(*) from public.notifications_outbox where event_type in ('security_event', 'admin_action')) = 0
                  and (select count(*) from public.notifications_outbox where event_type in ('security_test', 'internal_ticket')) = 2,
  'Grafana on: no website security / admin-change messages; test message and work messages still sent');
update public.website_settings set value = value || '{"grafana_alerts": false}' where key = 'monitoring';
select private.enqueue_notification('security_event', 'test:sec:2', '{"kind":"admin_login_failed"}');
select pg_temp.ok((select count(*) from public.notifications_outbox where event_type = 'security_event') = 1, 'Grafana off: security messages come from the website again');
select pg_temp.ok((public.metrics_snapshot() ->> 'admin_changes_15m')::int >= 1, 'Grafana metric: sensitive admin changes in the last 15 minutes');
-- 0085: failed sign-ins in the last 15 minutes (Grafana alerts on these once the website stops posting them)
insert into public.security_events (kind, email) values ('customer_login_failed', 'someone@gmail.com'), ('customer_login_failed', 'someone@gmail.com');
insert into public.security_events (kind, email, created_at) values ('customer_login_failed', 'old@gmail.com', now() - interval '1 hour');
select pg_temp.ok((public.metrics_snapshot() -> 'security_events_15m' ->> 'customer_login_failed')::int = 2,
  'Grafana metric: failed customer sign-ins in the last 15 minutes (older ones not counted)');
rollback;
