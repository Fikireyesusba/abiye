-- 0186: office staff need the emailed code AND the authenticator; couriers / customers are not affected.
\ir _helpers.sql
drop trigger test_mark_staff_code on auth.sessions;

create function pg_temp.login_s(p_user uuid, p_session uuid, p_aal text default 'aal2') returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated', 'aal', p_aal, 'session_id', p_session)::text, false);
  set role authenticated;
end $$;
insert into auth.sessions (id, user_id) values ('5c000000-0000-0000-0000-000000000001', :manager), ('5c000000-0000-0000-0000-000000000002', :customer),
  ('5c000000-0000-0000-0000-000000000003', :staff);

-- authenticator only: not enough for office staff
select pg_temp.login_s(:manager, '5c000000-0000-0000-0000-000000000001');
select pg_temp.ok(not private.mfa_verified() and not private.has_permission('orders.view_all'), 'authenticator without the email code: no access');
select pg_temp.ok((public.my_staff_status() ->> 'email_code')::boolean = false, 'my_staff_status: email code still needed');
select pg_temp.ok(public.my_admin_context() is null, 'no admin context yet');
select pg_temp.throws($$select public.staff_code_verify(auth.uid(), '5c000000-0000-0000-0000-000000000001')$$, '%permission denied%', 'staff cannot mark their own session');
reset role;

-- the server marks the session after a right code
select pg_temp.ok(public.staff_code_verify(:manager, '5c000000-0000-0000-0000-000000000001'), 'server marks the session');
select pg_temp.ok(not public.staff_code_verify(:manager, '5c000000-0000-0000-0000-000000000003'), 'not someone else''s session');
select pg_temp.ok(not public.staff_code_verify(:customer, '5c000000-0000-0000-0000-000000000002'), 'customers are not office staff');
select pg_temp.ok(not public.staff_code_verify(:manager, gen_random_uuid()), 'unknown session refused');
select pg_temp.login_s(:manager, '5c000000-0000-0000-0000-000000000001', 'aal1');
select pg_temp.ok(not private.mfa_verified(), 'email code without the authenticator: no access');
select pg_temp.login_s(:manager, '5c000000-0000-0000-0000-000000000001');
select pg_temp.ok(private.mfa_verified() and private.has_permission('orders.view_all') and public.my_admin_context() is not null, 'email code + authenticator: access');
reset role;
select pg_temp.login_s(:staff, '5c000000-0000-0000-0000-000000000003');
select pg_temp.ok(not private.mfa_verified(), 'another staff session stays unverified');
reset role;

-- customers with an aal2 session: unchanged
select pg_temp.login_s(:customer, '5c000000-0000-0000-0000-000000000002');
select pg_temp.ok(private.mfa_verified(), 'customers: the authenticator alone (unchanged)');
reset role;

-- codes: purpose staff is email only, with its own limits (10 in 10 minutes), and no per-network limit
select pg_temp.throws($$select public.code_issue('sms', '+251911223344', 'staff', null, pg_temp.hash('x'), pg_temp.hash('y'), null)$$, '%invalid_request%', 'staff codes go by email only');
select public.code_issue('email', 'Limit.Test@Abiye.example', 'staff', :manager, pg_temp.hash('s' || g), pg_temp.hash('c' || g), 'same-network') from generate_series(1, 10) g;
select pg_temp.ok((select count(*) = 10 from public.sms_codes where email = 'limit.test@abiye.example' and purpose = 'staff'), '10 staff codes from one network');
select pg_temp.ok((select count(*) = 1 from public.sms_codes where email = 'limit.test@abiye.example' and expires_at > now()), 'only the newest code works');
select pg_temp.throws($$select public.code_issue('email', 'limit.test@abiye.example', 'staff', null, pg_temp.hash('s'), pg_temp.hash('c'), null)$$, '%rate_limited%', 'the 11th in 10 minutes is refused');
select public.code_issue('email', 'other.person@abiye.example', 'staff', :staff, pg_temp.hash('s'), pg_temp.hash('c'), 'same-network');
select pg_temp.ok(true, 'another person on the same network still gets a code');
set role authenticated;
select pg_temp.throws($$select public.code_issue('email', 'x@abiye.example', 'staff', null, pg_temp.hash('s'), pg_temp.hash('c'), null)$$, '%permission denied%', 'signed-in users cannot issue codes');
reset role;
rollback;
