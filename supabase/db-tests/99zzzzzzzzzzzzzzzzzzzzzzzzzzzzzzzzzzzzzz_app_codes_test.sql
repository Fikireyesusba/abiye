-- 0181: codes by email or SMS; couriers / shop users verified by a code instead of the authenticator; reset by code.
\ir _helpers.sql

create function pg_temp.login_s(p_user uuid, p_session uuid, p_aal text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated', 'aal', p_aal, 'session_id', p_session)::text, false);
  set role authenticated;
end $$;

update public.profiles set role_id = (select id from public.admin_roles where key = 'courier') where id = :staff2;
update public.profiles set phone = '+251711000044' where id = :staff2;
update public.sms_settings set enabled = false where id;
insert into auth.sessions (id, user_id) values ('a1810000-0000-4000-8000-000000000001', :staff2), ('a1810000-0000-4000-8000-000000000002', :staff);

select pg_temp.ok((select relrowsecurity from pg_class where oid = 'private.app_verified_sessions'::regclass), 'RLS on app_verified_sessions');

-- nobody but the server sends or checks codes
select pg_temp.login(:customer);
select pg_temp.throws($$select public.code_issue('email', 'x@gmail.com', 'reset', null, repeat('a', 64), repeat('b', 64), null)$$, 'permission denied%', 'customers cannot send codes');
select pg_temp.throws($$select public.code_account_for('customer@test.local', null)$$, 'permission denied%', 'customers cannot look up accounts');
select pg_temp.throws($$select public.app_session_verify(gen_random_uuid(), gen_random_uuid(), 'code')$$, 'permission denied%', 'customers cannot verify sessions');
select pg_temp.throws($$select public.app_reset_done(gen_random_uuid())$$, 'permission denied%', 'customers cannot end sessions');
reset role;

set role service_role;
-- email codes work while SMS is off; SMS codes do not
select public.code_issue('email', ' Customer@Test.local ', 'reset', :customer, repeat('1', 64), repeat('c', 64), 'ipx') as e1 \gset
select pg_temp.ok((public.sms_code_get(:'e1', repeat('1', 64)) ->> 'email') = 'customer@test.local'
  and (public.sms_code_get(:'e1', repeat('1', 64)) ->> 'channel') = 'email', 'email code stored for the lower-case address');
select pg_temp.throws($$select public.code_issue('sms', '+251911000001', 'reset', null, repeat('2', 64), repeat('c', 64), null)$$, 'sms_off%', 'SMS off: no SMS code');
select pg_temp.throws($$select public.code_issue('fax', 'x', 'reset', null, repeat('2', 64), repeat('c', 64), null)$$, 'invalid_request%', 'unknown channel refused');
-- limits per address
select public.code_issue('email', 'customer@test.local', 'reset', :customer, repeat('3', 64), repeat('c', 64), 'ipx') as e2 \gset
select public.code_issue('email', 'customer@test.local', 'reset', :customer, repeat('4', 64), repeat('c', 64), 'ipx') as e3 \gset
select pg_temp.throws($$select public.code_issue('email', 'customer@test.local', 'reset', null, repeat('5', 64), repeat('c', 64), null)$$, 'rate_limited%', '3 codes per address per 10 minutes');
select pg_temp.ok(public.sms_code_check(:'e1', repeat('1', 64), repeat('c', 64)) ->> 'status' = 'expired', 'a newer code replaces the older one');
-- right code; reset permission for 15 minutes, for that account only
select pg_temp.ok(public.sms_code_check(:'e3', repeat('4', 64), repeat('c', 64)) ->> 'channel' = 'email', 'the right email code works');
select pg_temp.ok(public.code_reset_ok(:'e3', repeat('4', 64), :customer), 'reset allowed after the right code');
select pg_temp.ok(not public.code_reset_ok(:'e3', repeat('4', 64), :customer2), '…only for that account');
select pg_temp.ok(not public.code_reset_ok(:'e2', repeat('3', 64), :customer), '…and only with an entered code');
reset role;
select pg_temp.ok((select phone_verified_at is null from public.customer_accounts where id = :customer), 'an email code does not mark the phone verified');

-- which account
set role service_role;
select pg_temp.ok(public.code_account_for('customer@test.local', null) ->> 'kind' = 'customer', 'customer found by email');
select pg_temp.ok(public.code_account_for(null, '+251711000044') ->> 'kind' = 'app'
  and public.code_account_for(null, '+251711000044') ->> 'email' = 'staff2@test.local', 'courier found by phone, with the email for the code');
select pg_temp.ok(public.code_account_for('manager@test.local', null) is null, 'office staff are not reset by code');
reset role;

-- couriers: a verified session replaces the authenticator; office staff still need it
select pg_temp.login_s(:staff2, 'a1810000-0000-4000-8000-000000000001', 'aal1');
select pg_temp.ok(not private.is_admin(), 'courier: password only is not enough');
reset role;
set role service_role;
select pg_temp.ok(not public.app_session_verify(:staff, 'a1810000-0000-4000-8000-000000000002', 'code'), 'office staff sessions cannot be verified by a code');
select pg_temp.ok(not public.app_session_verify(:staff2, 'a1810000-0000-4000-8000-000000000002', 'code'), 'only the person''s own session');
select pg_temp.ok(public.app_session_verify(:staff2, 'a1810000-0000-4000-8000-000000000001', 'code'), 'courier session verified by the code');
reset role;
select pg_temp.login_s(:staff2, 'a1810000-0000-4000-8000-000000000001', 'aal1');
select pg_temp.ok(private.is_admin() and (public.my_admin_context() ->> 'role') = 'courier', 'courier: signed in after the code');
reset role;
select pg_temp.login_s(:staff, 'a1810000-0000-4000-8000-000000000002', 'aal1');
select pg_temp.ok(not private.is_admin(), 'office staff: still the authenticator (aal2)');
reset role;

-- reset done: every session ends
set role service_role;
select public.app_reset_done(:staff2);
reset role;
select pg_temp.ok(not exists (select 1 from auth.sessions where user_id = :staff2) and not exists (select 1 from private.app_verified_sessions where user_id = :staff2),
  'after a reset by code every session ends');
select pg_temp.ok(exists (select 1 from public.audit_logs where action = 'password_reset_by_code' and entity_id = :staff2::text), 'reset in the activity log');
select pg_temp.login_s(:staff2, 'a1810000-0000-4000-8000-000000000001', 'aal1');
select pg_temp.ok(not private.is_admin(), 'the old session lost its access');
reset role;
