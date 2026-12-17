-- 0143: monitoring moves to New Relic. Supabase calls the website every minute (pg_cron + pg_net) with a token only the
-- database knows; the website reports the active alerts and the database queues new / repeated / resolved ones for group E.
\ir _helpers.sql
alter table public.notifications_outbox enable trigger notifications_outbox_telegram_filter;

select pg_temp.ok(not has_table_privilege('authenticated', 'private.monitoring', 'select')
                  and not has_table_privilege('anon', 'private.monitoring_alerts', 'select'), 'monitoring state is private');
select pg_temp.ok(to_regprocedure('public.metrics_snapshot_for(text)') is null and to_regprocedure('public.admin_set_metrics_token(text)') is null,
  'the Grafana link and its token are gone');

-- start / stop: Super Admin only
select pg_temp.login(:manager);
select pg_temp.throws($$select public.admin_monitoring_start('https://www.abiye.site')$$, 'forbidden%', 'only the Super Admin starts monitoring');
reset role;
select pg_temp.login(:super);
select pg_temp.throws($$select public.admin_monitoring_start('ftp://evil')$$, 'invalid_request%', 'https address only');
select public.admin_monitoring_start('https://www.abiye.site/');
select pg_temp.ok((public.admin_monitoring_status() ->> 'running')::boolean and public.admin_monitoring_status() ->> 'url' = 'https://www.abiye.site'
                  and not (public.admin_monitoring_status() ? 'token'), 'status: running, address, never the token');
reset role;
select pg_temp.ok(exists (select 1 from cron.job where jobname = 'abiye-monitoring' and schedule = '* * * * *' and command like '%monitoring_ping%'),
  'Supabase calls the website every minute');
select pg_temp.ok((select char_length(token) = 64 and token_hash = encode(sha256(convert_to(token, 'UTF8')), 'hex') from private.monitoring), 'the database made its own token');
select token as tok from private.monitoring \gset

-- the heartbeat (anon: the website without a session)
set role anon;
select pg_temp.throws($$select public.monitoring_heartbeat('wrong-wrong-wrong-wrong-wrong-wrong-wrong')$$, 'forbidden%', 'a wrong token is refused');
select pg_temp.ok((public.monitoring_heartbeat(:'tok') ? 'payments_pending') and (public.monitoring_heartbeat(:'tok') ? 'alert_details'), 'the right token gets the numbers');
select pg_temp.throws(format($$select public.monitoring_report('x%s', '[]')$$, repeat('y', 40)), 'forbidden%', 'report needs the token too');
reset role;
select pg_temp.ok((select last_heartbeat_at > now() - interval '1 minute' from private.monitoring), 'last check recorded');

-- alerts: new → firing; same → nothing; new item → firing; > 4 h → repeat; gone → resolved
delete from public.notifications_outbox;
set role anon;
select pg_temp.ok(public.monitoring_report(:'tok', '[{"key":"sold_out","count":1,"ids":["SKU-1"],"items":[{"what":"sold out","ref":"SKU-1"}]},{"key":"late","count":2,"ids":["ET-1","ET-2"]}]', true, null) = 2,
  'two new alerts');
select pg_temp.ok(public.monitoring_report(:'tok', '[{"key":"sold_out","count":1,"ids":["SKU-1"]},{"key":"late","count":2,"ids":["ET-2","ET-1"]}]') = 0, 'nothing new: no message');
select pg_temp.ok(public.monitoring_report(:'tok', '[{"key":"sold_out","count":2,"ids":["SKU-1","SKU-2"]},{"key":"late","count":1,"ids":["ET-1"]}]') = 1, 'a new item: message again');
reset role;
update private.monitoring_alerts set last_sent_at = now() - interval '5 hours' where key = 'late';
set role anon;
select pg_temp.ok(public.monitoring_report(:'tok', '[{"key":"sold_out","count":2,"ids":["SKU-1","SKU-2"]},{"key":"late","count":1,"ids":["ET-1"]}]') = 1, 'still active after 4 h: repeated');
select pg_temp.ok(public.monitoring_report(:'tok', '[{"key":"late","count":1,"ids":["ET-1"]}]') = 1, 'sold out fixed: resolved');
reset role;
select pg_temp.ok((select array_agg(payload ->> 'alert' || ':' || (payload ->> 'state') order by id) from public.notifications_outbox where event_type = 'monitoring_alert')
                  = array['sold_out:firing', 'late:firing', 'sold_out:firing', 'late:repeat', 'sold_out:resolved'], 'firing, repeat and resolved messages in order');
select pg_temp.ok((select bool_and(private.telegram_group(event_type) = 'monitoring') from public.notifications_outbox where event_type = 'monitoring_alert'),
  'monitoring alerts go to group E');
select pg_temp.ok((select payload -> 'items' -> 0 ->> 'ref' = 'SKU-1' and payload -> 'ids' = '["SKU-1"]' from public.notifications_outbox
                    where event_type = 'monitoring_alert' order by id limit 1), 'the message has the IDs and details');
select pg_temp.ok((select last_push_ok and last_push_at is not null from private.monitoring), 'New Relic result recorded');
select pg_temp.login(:super);
select pg_temp.ok(jsonb_array_length(public.admin_monitoring_status() -> 'alerts') = 1, 'status lists the active alerts');
select public.admin_monitoring_stop();
reset role;
select pg_temp.ok(not exists (select 1 from cron.job where jobname = 'abiye-monitoring')
                  and (select token is null and token_hash is null from private.monitoring), 'stop: no more calls, token forgotten');
set role anon;
select pg_temp.throws(format($$select public.monitoring_heartbeat(%L)$$, :'tok'), 'forbidden%', 'after stop the old token is refused');
reset role;
rollback;
