-- 0144: timer clocks in website_settings are not admin actions (not logged, not sent); real setting changes still are.
\ir _helpers.sql
alter table public.notifications_outbox disable trigger notifications_outbox_telegram_filter;
insert into public.website_settings (key, value, is_public) values ('order_flow', '{"shop_accept_hours": 6}', false) on conflict (key) do nothing;
insert into public.website_settings (key, value, is_public) values ('delivery_monitor', '{}', false) on conflict (key) do nothing;
delete from public.notifications_outbox where event_type = 'admin_action';
select set_config('test.audits', (select count(*)::text from public.audit_logs where entity_type = 'website_settings'), false);

update public.website_settings set value = value || jsonb_build_object('last_tick_at', now()) where key = 'order_flow';
update public.website_settings set value = value || jsonb_build_object('last_scan_at', now()) where key = 'delivery_monitor';
select pg_temp.ok((select count(*) from public.audit_logs where entity_type = 'website_settings')::int = current_setting('test.audits')::int,
  'timer clocks are not logged');
select pg_temp.ok(not exists (select 1 from public.notifications_outbox where event_type = 'admin_action'), 'and not sent to Telegram');

update public.website_settings set value = value || jsonb_build_object('last_tick_at', now(), 'shop_accept_hours', 7) where key = 'order_flow';
select pg_temp.ok((select count(*) from public.audit_logs where entity_type = 'website_settings')::int = current_setting('test.audits')::int + 1,
  'a real change is still logged');
update public.website_settings set value = value || jsonb_build_object('shop_accept_hours', 6) where key = 'order_flow';
alter table public.notifications_outbox enable trigger notifications_outbox_telegram_filter;
