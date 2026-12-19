-- 0145: Grafana reads the numbers with a Super Admin token; monitoring alerts are not queued by the website;
-- operations alerts go to the Deliveries group.
\ir _helpers.sql
alter table public.notifications_outbox enable trigger notifications_outbox_telegram_filter;

-- Grafana token: Super Admin only, shown once, only the fingerprint kept
select pg_temp.login(:manager);
select pg_temp.throws($$select public.admin_create_metrics_token()$$, 'forbidden%', 'only the Super Admin makes the Grafana token');
reset role;
select pg_temp.login(:super);
select public.admin_create_metrics_token() as gtok \gset
select pg_temp.ok((public.admin_monitoring_status() ->> 'grafana_token')::boolean and public.admin_monitoring_status()::text not like '%' || :'gtok' || '%',
  'status: token made, never the token itself');
reset role;
select pg_temp.ok(char_length(:'gtok') = 64 and (select metrics_token_hash = encode(sha256(convert_to(:'gtok', 'UTF8')), 'hex') from private.monitoring),
  'only the fingerprint is stored');
set role anon;
select pg_temp.throws($$select public.metrics_snapshot_for('wrong-wrong-wrong-wrong-wrong-wrong-wrong')$$, 'forbidden%', 'a wrong token is refused');
select pg_temp.throws($$select public.metrics_snapshot_for('short')$$, 'forbidden%', 'a short token is refused');
select pg_temp.ok((public.metrics_snapshot_for(:'gtok') ? 'payments_pending') and (public.metrics_snapshot_for(:'gtok') ? 'alert_details'),
  'the right token gets the same numbers as New Relic');
reset role;
select pg_temp.ok((select metrics_read_at > now() - interval '1 minute' from private.monitoring), 'last read recorded');
select pg_temp.login(:super);
select public.admin_remove_metrics_token();
reset role;
set role anon;
select pg_temp.throws(format($$select public.metrics_snapshot_for(%L)$$, :'gtok'), 'forbidden%', 'after removing, the token is refused');
reset role;

-- Telegram: monitoring alerts are never sent by the website; operations alerts → Deliveries group
delete from public.notifications_outbox;
select private.enqueue_notification('monitoring_alert', 'mon:test', '{"alert":"late","state":"firing"}');
select pg_temp.ok(not exists (select 1 from public.notifications_outbox where event_type = 'monitoring_alert'), 'monitoring_alert is dropped (Grafana sends it)');
select pg_temp.ok(private.telegram_group('ops_shop_overdue') = 'delivery' and private.telegram_group('ops_shop_cancelled') = 'delivery'
                  and private.telegram_group('ops_no_courier') = 'delivery', 'operations alerts go to the Deliveries group');
select pg_temp.ok(private.telegram_group('payment_verified') = 'orders' and private.telegram_group('wallet_topup') = 'payments'
                  and private.telegram_group('excel_export') = 'exports' and private.telegram_group('account_locked') = 'monitoring',
  'the other groups are unchanged');
select pg_temp.login(:super);
select public.admin_queue_group_test('delivery');
reset role;
select pg_temp.ok(exists (select 1 from public.notifications_outbox where event_type = 'operations_test'), 'Deliveries group test message is queued');
select pg_temp.ok((select count(*) from public.claim_telegram_groups(array['delivery'], 10)) = 1, 'and claimed by the Deliveries group');
delete from public.notifications_outbox;
