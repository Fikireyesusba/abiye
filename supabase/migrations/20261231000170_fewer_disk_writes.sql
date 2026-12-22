-- 0170: fewer disk writes (Supabase "Disk IO budget" warning). Production statistics showed almost no disk reads; the
-- budget goes on small writes that never stop: rate limits (every sign-in / form / page check), and the monitoring
-- bookkeeping every minute. Nothing changes for users; timers, alerts and limits work as before.

-- 1. Rate limits are short-lived counters: no write-ahead log for them (an unlogged table). After a database crash
--    they simply start again from zero, which is harmless.
alter table public.rate_limits set unlogged;

-- 2. The heartbeat (every minute) still runs the order / delivery timers every minute, but records "last check"
--    at most every 2 minutes (the admin page calls it late after 5 minutes).
create or replace function public.monitoring_heartbeat(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.monitoring_token_ok(p_token) then perform private.app_error('forbidden'); end if;
  update private.monitoring set last_heartbeat_at = now()
   where id and (last_heartbeat_at is null or last_heartbeat_at < now() - interval '2 minutes');
  begin
    perform public.order_flow_tick();
    perform public.delivery_monitor_tick();
  exception when others then null;  -- the numbers still go out
  end;
  return public.metrics_snapshot() || jsonb_build_object('alert_details', private.alert_details());
end;
$$;
revoke all on function public.monitoring_heartbeat(text) from public;
grant execute on function public.monitoring_heartbeat(text) to anon, authenticated, service_role;

-- 3. Grafana's metrics link: "last read" recorded at most every 5 minutes.
create or replace function public.metrics_snapshot_for(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_token is null or char_length(p_token) not between 32 and 200
     or not exists (select 1 from private.monitoring m
                     where m.metrics_token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')) then
    perform private.app_error('forbidden');
  end if;
  update private.monitoring set metrics_read_at = now()
   where id and (metrics_read_at is null or metrics_read_at < now() - interval '5 minutes');
  return public.metrics_snapshot() || jsonb_build_object('alert_details', private.alert_details());
end;
$$;
revoke all on function public.metrics_snapshot_for(text) from public;
grant execute on function public.metrics_snapshot_for(text) to anon, authenticated, service_role;

-- 4. Alerts / push result: written only when something changed.
create or replace function public.monitoring_report(p_token text, p_alerts jsonb, p_push_ok boolean default null, p_push_error text default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  a jsonb;
  v_key text;
  v_count int;
  v_keys text[] := '{}';
begin
  if not private.monitoring_token_ok(p_token) then perform private.app_error('forbidden'); end if;
  if jsonb_typeof(coalesce(p_alerts, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_alerts, '[]'::jsonb)) > 50 then
    perform private.app_error('invalid_request');
  end if;
  if p_push_ok is not null then
    -- written only when the result changes, or every 5 minutes (fewer disk writes; the admin page shows the time)
    update private.monitoring set last_push_at = now(), last_push_ok = p_push_ok, last_push_error = left(p_push_error, 300)
     where id and (last_push_ok is distinct from p_push_ok or last_push_error is distinct from left(p_push_error, 300)
                   or last_push_at is null or last_push_at < now() - interval '5 minutes');
  end if;
  for a in select * from jsonb_array_elements(coalesce(p_alerts, '[]'::jsonb)) loop
    v_key := a ->> 'key';
    v_count := coalesce((a ->> 'count')::int, 0);
    if v_key is null or v_key !~ '^[a-z0-9_]{2,40}$' or v_count <= 0 then continue; end if;
    v_keys := v_keys || v_key;
    insert into private.monitoring_alerts as m (key, ids, count)
    values (v_key, coalesce((select array_agg(left(x, 40)) from (select jsonb_array_elements_text(case when jsonb_typeof(a -> 'ids') = 'array' then a -> 'ids' else '[]'::jsonb end) x limit 200) y), '{}'), v_count)
    on conflict (key) do update set ids = excluded.ids, count = excluded.count
      where m.ids is distinct from excluded.ids or m.count is distinct from excluded.count;  -- unchanged alerts: no write
  end loop;
  delete from private.monitoring_alerts where not (key = any (v_keys));
  return 0;  -- nothing queued: Grafana sends the alerts to Telegram
end;
$$;
revoke all on function public.monitoring_report(text, jsonb, boolean, text) from public;
grant execute on function public.monitoring_report(text, jsonb, boolean, text) to anon, authenticated, service_role;

-- 5. pg_cron keeps a row for every run (one a minute): keep only the last 2 days.
do $$
begin
  if to_regclass('cron.job_run_details') is null then return; end if;  -- pg_cron not installed (test databases)
  delete from cron.job_run_details where end_time < now() - interval '2 days';
  if exists (select 1 from cron.job where jobname = 'abiye-cron-cleanup') then perform cron.unschedule('abiye-cron-cleanup'); end if;
  perform cron.schedule('abiye-cron-cleanup', '23 3 * * *', $c$delete from cron.job_run_details where end_time < now() - interval '2 days'$c$);
end;
$$;
