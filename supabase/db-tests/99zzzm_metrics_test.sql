-- 0077: metrics for Grafana — totals only, server (service role) only.
\ir _helpers.sql
select pg_temp.ok(not has_function_privilege('anon', 'public.metrics_snapshot()', 'execute')
                  and not has_function_privilege('authenticated', 'public.metrics_snapshot()', 'execute')
                  and has_function_privilege('service_role', 'public.metrics_snapshot()', 'execute'),
  'only the server can read the metrics');
set role service_role;
select pg_temp.ok((select (m ? 'payments_pending') and (m ? 'deliveries') and (m ? 'cron_last_run_age_seconds') and m::text !~ '@' and m::text !~ '\+2519'
                   from (select public.metrics_snapshot() as m) x), 'metrics: totals, no emails or phone numbers');
reset role;

-- 0079: token made by the Super Admin (fingerprint only)
select pg_temp.login(:manager);
select pg_temp.throws($$select public.admin_set_metrics_token(repeat('a', 64))$$, 'forbidden', 'only the Super Admin creates the Grafana token');
reset role;
select pg_temp.login(:super);
select public.admin_set_metrics_token(encode(sha256(convert_to('grafana-test-token-0123456789-abcdefghij', 'UTF8')), 'hex'));
reset role;
set role anon;
select pg_temp.ok((select public.metrics_snapshot_for('grafana-test-token-0123456789-abcdefghij') ? 'payments_pending'), 'the right token reads the totals');
select pg_temp.throws($$select public.metrics_snapshot_for('grafana-test-token-0123456789-WRONGWRONG')$$, 'forbidden', 'a wrong token is refused');
reset role;

-- 0086: Grafana is the only source of monitoring / security alerts: the website never queues them; work messages still go.
select private.enqueue_notification('low_stock', 'test-low-' || gen_random_uuid(), '{"name":"x"}');
select private.enqueue_notification('delivery_alert', 'test-late-' || gen_random_uuid(), '{"kind":"delivery_late"}');
select private.enqueue_notification('account_pending', 'test-acc-' || gen_random_uuid(), '{}');
select pg_temp.ok((select count(*) from public.notifications_outbox where dedupe_key like 'test-low-%' or dedupe_key like 'test-late-%') = 0
                  and (select count(*) from public.notifications_outbox where dedupe_key like 'test-acc-%') = 1,
  'no website copies of monitoring alerts; work messages still sent');
select pg_temp.ok(not exists (select 1 from pg_proc where proname = 'admin_set_grafana_alerts'), 'the old Grafana switch is gone');
-- alert_ids: what each alert is about — IDs only, never emails
update public.products set stock_quantity = 0 where id = '20000000-0000-0000-0000-000000000007';
insert into public.security_events (kind, email) values ('customer_login_failed', (select email from auth.users where id = :customer)),
                                                      ('customer_login_failed', 'nobody-here@gmail.com');
select public.metrics_snapshot() -> 'alert_ids' as ids \gset
select pg_temp.ok((:'ids'::jsonb -> 'sold_out') ? (select sku from public.products where id = '20000000-0000-0000-0000-000000000007'),
  'sold-out alert lists the SKU');
select pg_temp.ok((:'ids'::jsonb -> 'signin_customer') ? (select member_id::text from public.customer_accounts where id = :customer)
                  and (:'ids'::jsonb -> 'signin_customer') ? 'no account',
  'failed sign-in alert lists the User ID (or "no account")');
select pg_temp.ok(:'ids' not like '%@%', 'no email address anywhere in the alert IDs');
rollback;
