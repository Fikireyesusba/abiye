-- 0145: Grafana and New Relic side by side; Telegram rebuild (agreed 2026-12-18).
-- * Grafana reads the numbers again from the private metrics link (/api/metrics). Its token is made by the Super Admin
--   (only the fingerprint is stored). New Relic keeps getting the same numbers from the heartbeat (0143).
-- * Monitoring problem alerts reach Telegram only from Grafana: this database no longer queues 'monitoring_alert'.
--   The admin panel still lists the active problems.
-- * Operations alerts (shop has not accepted, shop cancelled, no courier accepted) go to their own group: the Deliveries
--   group (TELEGRAM_DELIVERY_… in Vercel; the Orders group when not set up).

-- ------------------------------------------------------------ Grafana metrics link token
alter table private.monitoring add column if not exists metrics_token_hash text;
alter table private.monitoring add column if not exists metrics_token_at timestamptz;
alter table private.monitoring add column if not exists metrics_read_at timestamptz;

create or replace function public.admin_create_metrics_token()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token text := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
begin
  perform private.require_permission('settings.manage');
  if coalesce(private.current_role_key(), '') <> 'super_admin' or not private.mfa_verified() then perform private.app_error('forbidden'); end if;
  update private.monitoring
     set metrics_token_hash = encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), metrics_token_at = now(), metrics_read_at = null
   where id;
  perform private.audit('metrics_token_created', 'website_settings', 'monitoring');
  return v_token;  -- shown once; only the fingerprint is kept
end;
$$;
revoke all on function public.admin_create_metrics_token() from public, anon;
grant execute on function public.admin_create_metrics_token() to authenticated;

create or replace function public.admin_remove_metrics_token()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_permission('settings.manage');
  if coalesce(private.current_role_key(), '') <> 'super_admin' or not private.mfa_verified() then perform private.app_error('forbidden'); end if;
  update private.monitoring set metrics_token_hash = null, metrics_token_at = null, metrics_read_at = null where id;
  perform private.audit('metrics_token_removed', 'website_settings', 'monitoring');
end;
$$;
revoke all on function public.admin_remove_metrics_token() from public, anon;
grant execute on function public.admin_remove_metrics_token() to authenticated;

-- The metrics link (with the Grafana token): the same numbers and alert details the heartbeat sends to New Relic.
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
  update private.monitoring set metrics_read_at = now() where id;
  return public.metrics_snapshot() || jsonb_build_object('alert_details', private.alert_details());
end;
$$;
revoke all on function public.metrics_snapshot_for(text) from public;
grant execute on function public.metrics_snapshot_for(text) to anon, authenticated, service_role;

-- What the admin page shows (never a token).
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
    'grafana_token', m.metrics_token_hash is not null, 'grafana_token_at', m.metrics_token_at, 'grafana_read_at', m.metrics_read_at,
    'grafana_late', m.metrics_token_hash is not null and coalesce(m.metrics_read_at, m.metrics_token_at) < now() - interval '10 minutes',
    'alerts', coalesce((select jsonb_agg(jsonb_build_object('key', a.key, 'count', a.count, 'fired_at', a.fired_at) order by a.fired_at)
                          from private.monitoring_alerts a), '[]'::jsonb));
end;
$$;
revoke all on function public.admin_monitoring_status() from public, anon;
grant execute on function public.admin_monitoring_status() to authenticated;

-- ------------------------------------------------------------ alerts: the list for the admin panel only (Grafana sends them)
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
    update private.monitoring set last_push_at = now(), last_push_ok = p_push_ok, last_push_error = left(p_push_error, 300) where id;
  end if;
  for a in select * from jsonb_array_elements(coalesce(p_alerts, '[]'::jsonb)) loop
    v_key := a ->> 'key';
    v_count := coalesce((a ->> 'count')::int, 0);
    if v_key is null or v_key !~ '^[a-z0-9_]{2,40}$' or v_count <= 0 then continue; end if;
    v_keys := v_keys || v_key;
    insert into private.monitoring_alerts as m (key, ids, count)
    values (v_key, coalesce((select array_agg(left(x, 40)) from (select jsonb_array_elements_text(case when jsonb_typeof(a -> 'ids') = 'array' then a -> 'ids' else '[]'::jsonb end) x limit 200) y), '{}'), v_count)
    on conflict (key) do update set ids = excluded.ids, count = excluded.count;
  end loop;
  delete from private.monitoring_alerts where not (key = any (v_keys));
  return 0;  -- nothing queued: Grafana sends the alerts to Telegram
end;
$$;
revoke all on function public.monitoring_report(text, jsonb, boolean, text) from public;
grant execute on function public.monitoring_report(text, jsonb, boolean, text) to anon, authenticated, service_role;

-- Monitoring alerts still waiting to be sent by the website are dropped (Grafana sends them now).
delete from public.notifications_outbox where event_type = 'monitoring_alert' and status in ('pending', 'failed');

-- ------------------------------------------------------------ Telegram groups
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
    when p_event in ('ops_shop_overdue', 'ops_shop_cancelled', 'ops_no_courier', 'operations_test') then 'delivery'
    when p_event in ('security_event', 'security_alert', 'admin_action', 'security_test', 'account_locked', 'promotion_alert',
                     'delivery_pin_alert', 'document_expiry', 'low_stock', 'out_of_stock', 'stock_test', 'monitoring_alert') then 'monitoring'
    when p_event in ('shop_order_paid', 'shop_telegram_test', 'shop_telegram_linked', 'shop_telegram_group_removed') then 'shops'
    else 'orders'   -- payment_verified, wallet_order_paid, test_message
  end
$$;

-- What is never sent to Telegram (0141), now also the website's own monitoring alerts; the Deliveries group test is sent.
create or replace function private.telegram_filter()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.channel <> 'telegram' then return new; end if;
  -- Order and delivery steps, copies of customer messages; problems Grafana reports (stock, documents, PINs, monitoring).
  if new.event_type in ('order_placed', 'order_status', 'order_cancelled', 'payment_rejected', 'notification_copy', 'delivery_update', 'delivery_test',
                        'delivery_alert', 'delivery_pin_alert', 'document_expiry', 'low_stock', 'out_of_stock', 'stock_test', 'monitoring_alert') then
    return null;
  end if;
  -- Sign-in activity is never sent (it stays under Admin → Security); a locked account is (account_locked).
  if new.event_type = 'security_event' and coalesce(new.payload ->> 'kind', '') not in ('upload_blocked', 'scan_unavailable') then
    return null;
  end if;
  if new.event_type = 'security_alert' then return null; end if;
  -- Excel exports arrive as the file in the exports group; no second "admin action" message.
  if new.event_type = 'admin_action' and coalesce(new.payload ->> 'action', '') like 'export\_%' then return null; end if;
  return new;
end;
$$;

create or replace function public.admin_queue_group_test(p_group text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event text := case p_group when 'orders' then 'test_message' when 'payments' then 'payments_test' when 'support' then 'support_test'
                               when 'exports' then 'exports_test' when 'monitoring' then 'security_test'
                               when 'delivery' then 'operations_test' end;
begin
  perform private.require_permission('settings.manage');
  if v_event is null then perform private.app_error('invalid_request'); end if;
  perform private.enqueue_notification(v_event, v_event || ':' || gen_random_uuid(),
    jsonb_build_object('requested_by', private.actor_name(auth.uid()), 'requested_at', now()));
end;
$$;
revoke all on function public.admin_queue_group_test(text) from public, anon;
grant execute on function public.admin_queue_group_test(text) to authenticated;
