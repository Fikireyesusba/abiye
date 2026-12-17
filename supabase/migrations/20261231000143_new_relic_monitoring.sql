-- 0143: monitoring moves from Grafana to New Relic.
-- Supabase (pg_cron + pg_net) calls the website every minute (a heartbeat with a token only the database knows). The
-- website then runs the timers, sends the numbers to New Relic (NEW_RELIC_LICENSE_KEY in Vercel) and reports which alerts are
-- active; this database decides what is new / resolved and queues the message for the Monitoring Telegram group (E).
-- Stock and document-expiry alerts now arrive there too. The Grafana metrics link and its token are removed.

-- Supabase has both (Database → Extensions). Elsewhere (the test database) they are emulated.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then create extension if not exists pg_cron with schema pg_catalog; end if;
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then create extension if not exists pg_net with schema extensions; end if;
  if to_regnamespace('cron') is null or to_regnamespace('net') is null then
    raise exception 'pg_cron and pg_net are needed: Supabase → Database → Extensions → switch on pg_cron and pg_net, then run this file again';
  end if;
end $$;

-- ------------------------------------------------------------ state (private: no grants)
create table if not exists private.monitoring (
  id boolean primary key default true check (id),
  url text,
  token text,
  token_hash text,
  started_at timestamptz,
  started_by uuid,
  last_heartbeat_at timestamptz,
  last_push_at timestamptz,
  last_push_ok boolean,
  last_push_error text
);
revoke all on table private.monitoring from public, anon, authenticated;
insert into private.monitoring (id) values (true) on conflict do nothing;

create table if not exists private.monitoring_alerts (
  key text primary key,
  ids text[] not null default '{}',
  count integer not null default 0,
  fired_at timestamptz not null default now(),
  last_sent_at timestamptz not null default now()
);
revoke all on table private.monitoring_alerts from public, anon, authenticated;

-- ------------------------------------------------------------ Super Admin: start / stop
create or replace function public.admin_monitoring_start(p_url text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text := rtrim(btrim(coalesce(p_url, '')), '/');
  v_token text := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
begin
  perform private.require_permission('settings.manage');
  if coalesce(private.current_role_key(), '') <> 'super_admin' or not private.mfa_verified() then perform private.app_error('forbidden'); end if;
  if v_url !~ '^https://[a-z0-9.-]+\.[a-z]{2,}(:[0-9]{2,5})?$' and v_url !~ '^http://(127\.0\.0\.1|localhost)(:[0-9]{2,5})?$' then
    perform private.app_error('invalid_request', 'url');
  end if;
  update private.monitoring
     set url = v_url, token = v_token, token_hash = encode(sha256(convert_to(v_token, 'UTF8')), 'hex'),
         started_at = now(), started_by = (select auth.uid()), last_heartbeat_at = null, last_push_at = null, last_push_ok = null, last_push_error = null
   where id;
  perform cron.schedule('abiye-monitoring', '* * * * *', 'select private.monitoring_ping()');
  perform private.audit('monitoring_started', 'website_settings', 'monitoring', null, jsonb_build_object('url', v_url));
end;
$$;
revoke all on function public.admin_monitoring_start(text) from public, anon;
grant execute on function public.admin_monitoring_start(text) to authenticated;

create or replace function public.admin_monitoring_stop()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_permission('settings.manage');
  if coalesce(private.current_role_key(), '') <> 'super_admin' or not private.mfa_verified() then perform private.app_error('forbidden'); end if;
  if exists (select 1 from cron.job where jobname = 'abiye-monitoring') then perform cron.unschedule('abiye-monitoring'); end if;
  update private.monitoring set url = null, token = null, token_hash = null, started_at = null, started_by = null where id;
  delete from private.monitoring_alerts where true;
  perform private.audit('monitoring_stopped', 'website_settings', 'monitoring');
end;
$$;
revoke all on function public.admin_monitoring_stop() from public, anon;
grant execute on function public.admin_monitoring_stop() to authenticated;

-- What the admin page shows (never the token).
create or replace function public.admin_monitoring_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  m private.monitoring;
begin
  perform private.require_view('settings.manage');
  select * into m from private.monitoring;
  return jsonb_build_object(
    'running', m.token_hash is not null and exists (select 1 from cron.job where jobname = 'abiye-monitoring' and active),
    'url', m.url, 'started_at', m.started_at, 'last_heartbeat_at', m.last_heartbeat_at,
    'late', m.token_hash is not null and coalesce(m.last_heartbeat_at, m.started_at) < now() - interval '5 minutes',
    'last_push_at', m.last_push_at, 'last_push_ok', m.last_push_ok, 'last_push_error', m.last_push_error,
    'alerts', coalesce((select jsonb_agg(jsonb_build_object('key', a.key, 'count', a.count, 'fired_at', a.fired_at) order by a.fired_at)
                          from private.monitoring_alerts a), '[]'::jsonb));
end;
$$;
revoke all on function public.admin_monitoring_status() from public, anon;
grant execute on function public.admin_monitoring_status() to authenticated;

-- ------------------------------------------------------------ the heartbeat (pg_cron, every minute)
create or replace function private.monitoring_ping()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  m private.monitoring;
begin
  select * into m from private.monitoring;
  if m.url is null or m.token is null then return; end if;
  perform net.http_post(
    url := m.url || '/api/monitoring/heartbeat',
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || m.token),
    timeout_milliseconds := 30000);
end;
$$;
revoke all on function private.monitoring_ping() from public, anon, authenticated;

create or replace function private.monitoring_token_ok(p_token text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_token is not null and char_length(p_token) between 32 and 200
     and exists (select 1 from private.monitoring m where m.token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex'))
$$;
revoke all on function private.monitoring_token_ok(text) from public, anon, authenticated;

-- The website (with the heartbeat's token): runs the timers, returns the numbers and the alert details.
create or replace function public.monitoring_heartbeat(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.monitoring_token_ok(p_token) then perform private.app_error('forbidden'); end if;
  update private.monitoring set last_heartbeat_at = now() where id;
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

-- The website reports the active alerts ([{key, count, ids[], items[]}]) and whether New Relic took the numbers.
-- New alert / new items → "firing"; still active after 4 h → "repeat"; gone → "resolved". Returns the messages queued.
create or replace function public.monitoring_report(p_token text, p_alerts jsonb, p_push_ok boolean default null, p_push_error text default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  a jsonb;
  v_key text;
  v_ids text[];
  v_count int;
  s private.monitoring_alerts;
  v_state text;
  v_sent int := 0;
  v_keys text[] := '{}';
begin
  if not private.monitoring_token_ok(p_token) then perform private.app_error('forbidden'); end if;
  if jsonb_typeof(coalesce(p_alerts, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_alerts, '[]'::jsonb)) > 50 then
    perform private.app_error('invalid_request');
  end if;
  if p_push_ok is not null then
    update private.monitoring set last_push_at = now(), last_push_ok = p_push_ok, last_push_error = left(p_push_error, 300) where id;
  end if;

  for a in select * from jsonb_array_elements(coalesce(p_alerts, '[]'::jsonb)) loop
    v_key := a ->> 'key';
    v_count := coalesce((a ->> 'count')::int, 0);
    if v_key is null or v_key !~ '^[a-z0-9_]{2,40}$' or v_count <= 0 then continue; end if;
    v_ids := coalesce((select array_agg(left(x, 40)) from (select jsonb_array_elements_text(case when jsonb_typeof(a -> 'ids') = 'array' then a -> 'ids' else '[]'::jsonb end) x limit 200) y), '{}');
    v_keys := v_keys || v_key;
    select * into s from private.monitoring_alerts where key = v_key;
    v_state := case when s.key is null then 'firing'
                    when exists (select 1 from unnest(v_ids) i where not (i = any (s.ids))) then 'firing'
                    when s.last_sent_at < now() - interval '4 hours' then 'repeat' end;
    insert into private.monitoring_alerts as m (key, ids, count, fired_at, last_sent_at)
    values (v_key, v_ids, v_count, now(), now())
    on conflict (key) do update set ids = excluded.ids, count = excluded.count,
                                    last_sent_at = case when v_state is not null then now() else m.last_sent_at end;
    if v_state is not null then
      perform private.enqueue_notification('monitoring_alert', 'mon:' || v_key || ':' || v_state || ':' || extract(epoch from clock_timestamp())::text,
        jsonb_build_object('alert', v_key, 'state', v_state, 'count', v_count,
          'ids', to_jsonb(v_ids[1:10]),
          'items', coalesce((select jsonb_agg(i) from (select i from jsonb_array_elements(case when jsonb_typeof(a -> 'items') = 'array' then a -> 'items' else '[]'::jsonb end) i limit 5) z), '[]'::jsonb),
          'since', coalesce(s.fired_at, now()), 'at', now()));
      v_sent := v_sent + 1;
    end if;
  end loop;

  for s in select * from private.monitoring_alerts where not (key = any (v_keys)) loop
    delete from private.monitoring_alerts where key = s.key;
    perform private.enqueue_notification('monitoring_alert', 'mon:' || s.key || ':resolved:' || extract(epoch from clock_timestamp())::text,
      jsonb_build_object('alert', s.key, 'state', 'resolved', 'count', 0, 'since', s.fired_at, 'at', now()));
    v_sent := v_sent + 1;
  end loop;
  return v_sent;
end;
$$;
revoke all on function public.monitoring_report(text, jsonb, boolean, text) from public;
grant execute on function public.monitoring_report(text, jsonb, boolean, text) to anon, authenticated, service_role;

-- ------------------------------------------------------------ Telegram: monitoring alerts → group E
create or replace function private.telegram_group(p_event text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_event in ('support_ticket', 'support_reply', 'support_rating', 'support_test', 'account_pending', 'partner_application',
                     'partner_request', 'internal_ticket', 'ticket_level') then 'support'
    when p_event in ('new_order', 'payment_resubmitted', 'payment_rejected', 'receipt_record', 'receipts_test', 'payments_test',
                     'wallet_topup', 'topup_verified', 'topup_rejected', 'online_payment_review', 'order_refunded') then 'payments'
    when p_event in ('excel_export', 'exports_test') then 'exports'
    when p_event in ('security_event', 'security_alert', 'admin_action', 'security_test', 'account_locked', 'promotion_alert',
                     'delivery_pin_alert', 'document_expiry', 'low_stock', 'out_of_stock', 'stock_test', 'monitoring_alert') then 'monitoring'
    when p_event in ('shop_order_paid', 'shop_telegram_test', 'shop_telegram_linked', 'shop_telegram_group_removed') then 'shops'
    else 'orders'   -- payment_verified, wallet_order_paid, ops_*, test_message
  end
$$;

-- ------------------------------------------------------------ Grafana link removed
drop function if exists public.metrics_snapshot_for(text);
drop function if exists public.admin_set_metrics_token(text);
update public.website_settings set value = value - 'metrics_token_hash' - 'metrics_token_at'
 where key = 'monitoring' and (value ? 'metrics_token_hash' or value ? 'metrics_token_at');
