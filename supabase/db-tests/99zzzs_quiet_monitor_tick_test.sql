-- 0088: the delivery monitor's "last checked" clock is not an admin action (no Activity log entry, no Grafana alert).
\ir _helpers.sql
insert into public.website_settings (key, value, is_public) values ('delivery_monitor', '{"enabled": true, "pickup_hours": 2}', false)
  on conflict (key) do update set value = public.website_settings.value || '{"enabled": true}';
select coalesce(max(id), 0) as mark from public.audit_logs \gset
select (public.metrics_snapshot() ->> 'admin_changes_15m')::int as before \gset
update public.website_settings set value = value || jsonb_build_object('last_scan_at', now()) where key = 'delivery_monitor';
update public.website_settings set value = value || jsonb_build_object('last_scan_at', now() + interval '5 minutes') where key = 'delivery_monitor';
select pg_temp.ok(not exists (select 1 from public.audit_logs where id > :mark and entity_type = 'website_settings'), 'monitor clock updates are not logged');
select pg_temp.ok((public.metrics_snapshot() ->> 'admin_changes_15m')::int = :before, 'and do not add to the Grafana "sensitive admin change" alert');
update public.website_settings set value = value || '{"pickup_hours": 3}' where key = 'delivery_monitor';
select pg_temp.ok((select count(*) from public.audit_logs where id > :mark and entity_type = 'website_settings' and entity_id = 'delivery_monitor') = 1,
  'a real change (thresholds) is still logged');
update public.website_settings set value = value where key = 'delivery_monitor';
select pg_temp.ok((select count(*) from public.audit_logs where id > :mark and entity_type = 'website_settings') = 1, 'an update that changes nothing is not logged');
rollback;
