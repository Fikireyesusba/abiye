-- 0099: Grafana alert details (time, user, who + role, reason) and the quiet "last active" clock.
\ir _helpers.sql
select coalesce(max(id), 0) as mark from public.audit_logs \gset
update public.profiles set last_active_at = now() where id = :staff;
select pg_temp.ok(not exists (select 1 from public.audit_logs where id > :mark and entity_type = 'profiles'), 'the last-active clock is not logged');
update public.profiles set full_name = 'Staff Renamed', last_active_at = now() where id = :staff;
select pg_temp.ok((select count(*) from public.audit_logs where id > :mark and entity_type = 'profiles') = 1, 'a real staff change is still logged');

-- failed staff sign-in: who, role, reason, network fingerprint
insert into public.security_events (kind, user_id, ip_hash, metadata, created_at) values ('admin_mfa_failed', :staff, 'abcdef123456', '{}', now() + interval '1 second');
select pg_temp.ok((select x ->> 'user' = coalesce(private.member_of(:staff), 'no account') and x ->> 'reason' = 'wrong two-step code'
                          and x ->> 'ref' = 'network abcdef' and x ->> 'role' is not null and x ? 'at'
                     from (select private.alert_details() -> 'signin_staff' -> 0 as x) y), 'staff sign-in: user, role, reason, network, time');
insert into public.security_events (kind, email, metadata, created_at) values ('customer_login_failed', 'nobody-at-all@gmail.com', '{"code": "invalid_credentials"}', now() + interval '1 second');
select pg_temp.ok((select x ->> 'user' = 'no account' and x ->> 'reason' = 'wrong email / phone or password'
                     from (select private.alert_details() -> 'signin_customer' -> 0 as x) y), 'customer sign-in: no account + reason');
select pg_temp.ok(private.alert_details()::text not like '%nobody-at-all%', 'emails never appear');

-- sensitive admin change: who did it (User ID + role), about whom, reason
insert into public.audit_logs (actor_id, actor_role, action, entity_type, entity_id, metadata, created_at)
values (:super, 'super_admin', 'wallet_adjusted', 'customer_account', :customer::text, '{"reason": "Goodwill after late delivery"}', now() + interval '1 second');
select pg_temp.ok((select x ->> 'by' = coalesce(private.member_of(:super), 'system') and x ->> 'role' = 'Super Admin'
                          and x ->> 'user' = private.member_of(:customer) and x ->> 'reason' = 'Goodwill after late delivery'
                          and x ->> 'what' = 'wallet_adjusted:customer_account'
                     from (select private.alert_details() -> 'admin_changes' -> 0 as x) y), 'admin change: by + role, affected user, reason');
insert into public.audit_logs (actor_id, actor_role, action, entity_type, entity_id, before_data, after_data, created_at)
values (:super, 'super_admin', 'update', 'bank_accounts', gen_random_uuid()::text, '{"account_number": "1", "bank_name": "A"}', '{"account_number": "2", "bank_name": "A"}', now() + interval '2 seconds');
select pg_temp.ok((select x ->> 'reason' = 'changed: account_number' and x ->> 'user' = 'bank account'
                     from (select private.alert_details() -> 'admin_changes' -> 0 as x) y), 'admin change without a reason: which fields changed');

-- at most 5 per alert, every alert present
insert into public.security_events (kind, email) select 'customer_login_failed', 'x' || g || '@gmail.com' from generate_series(1, 8) g;
select pg_temp.ok(jsonb_array_length(private.alert_details() -> 'signin_customer') = 5, 'at most 5 items per alert');
select pg_temp.ok((select count(*) from jsonb_object_keys(private.alert_details())) = 17, 'every alert has a details list');

-- the Grafana link returns them
update public.website_settings set value = value || jsonb_build_object('metrics_token_hash', encode(sha256(convert_to(repeat('t', 40), 'UTF8')), 'hex')) where key = 'monitoring';
select pg_temp.ok(jsonb_typeof(public.metrics_snapshot_for(repeat('t', 40)) -> 'alert_details' -> 'signin_staff') = 'array', 'metrics link includes the details');
rollback;
