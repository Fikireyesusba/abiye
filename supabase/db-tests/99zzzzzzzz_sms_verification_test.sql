-- 0138: SMS code verification — off by default, hashes only, limits, tries, trusted devices, Super Admin settings.
\ir _helpers.sql

select pg_temp.ok((select not enabled and provider = 'none' and test_mode and signin_mode = 'new_device' from public.sms_settings), 'SMS verification starts switched off');
select pg_temp.ok((select bool_and(relrowsecurity) from pg_class where oid in ('public.sms_settings'::regclass, 'public.sms_codes'::regclass,
  'public.customer_trusted_devices'::regclass)), 'RLS on the new tables');

-- nobody but the server touches codes and devices
select pg_temp.login(:customer);
select pg_temp.throws($$select * from public.sms_codes$$, 'permission denied%', 'customers cannot read codes');
select pg_temp.throws($$select * from public.customer_trusted_devices$$, 'permission denied%', 'customers cannot read trusted devices');
select pg_temp.throws($$select public.sms_code_check(gen_random_uuid(), repeat('a', 64), repeat('b', 64))$$, 'permission denied%', 'customers cannot check codes');
select pg_temp.throws($$select public.sms_required_for('+251911000001')$$, 'permission denied%', 'customers cannot call the server functions');
reset role;
set role anon;
select pg_temp.throws($$select public.sms_code_issue('+251911000001', 'signin', null, repeat('a', 64), repeat('b', 64), null)$$, 'permission denied%', 'anon cannot send codes');
reset role;

-- off: no code needed, none can be sent
set role service_role;
select pg_temp.ok(not (public.sms_required_for('+251911000001') ->> 'required')::boolean, 'off: no code needed');
select pg_temp.throws($$select public.sms_code_issue('+251911000001', 'signin', null, repeat('a', 64), repeat('b', 64), null)$$, 'sms_off%', 'off: no code can be sent');
reset role;

-- settings: Super Admin only, checked
select pg_temp.login(:manager);
select pg_temp.throws($$select public.admin_set_sms_settings(true, 'afromessage', true, '{}', 'every', true, false, 500)$$, 'forbidden%', 'a manager cannot change SMS settings');
select pg_temp.throws($$select public.admin_sms_stats()$$, 'forbidden%', 'a manager cannot see SMS numbers');
reset role;
select pg_temp.login(:super);
select pg_temp.throws($$select public.admin_set_sms_settings(true, 'none', true, '{}', 'every', true, false, 500)$$, 'invalid_request%', 'on without a provider is refused');
select pg_temp.throws($$select public.admin_set_sms_settings(false, 'afromessage', true, array['0911'], 'every', true, false, 500)$$, 'invalid_request%', 'tester numbers must be +251…');
select pg_temp.throws($$select public.admin_set_sms_settings(false, 'afromessage', true, '{}', 'often', true, false, 500)$$, 'invalid_request%', 'unknown sign-in mode refused');
select pg_temp.throws($$select public.admin_set_sms_settings(false, 'afromessage', true, '{}', 'every', true, false, 5)$$, 'invalid_request%', 'daily limit at least 10');
select public.admin_set_sms_settings(true, 'afromessage', true, array['+251911000001', ' +251911000001 '], 'new_device', true, false, 12);
select pg_temp.ok((select enabled and test_phones = array['+251911000001'] and daily_limit = 12 from public.sms_settings), 'Super Admin switched on in test mode with one tester');
select pg_temp.ok(exists (select 1 from public.audit_logs where action = 'sms_settings'), 'the change is in the activity log');
reset role;

-- test mode: only testers
set role service_role;
select pg_temp.ok((public.sms_required_for('+251911000001') ->> 'required')::boolean, 'test mode: the tester needs a code');
select pg_temp.ok(not (public.sms_required_for('+251911000002') ->> 'required')::boolean, 'test mode: other numbers do not');

-- issue + check: hashes, wrong tries, lock, expiry
select public.sms_code_issue('+251911000001', 'signup', :customer, repeat('1', 64), repeat('c', 64), 'ip1') as c1 \gset
select pg_temp.ok((public.sms_code_get(:'c1', repeat('1', 64)) ->> 'phone') = '+251911000001', 'the browser''s secret finds its code');
select pg_temp.ok(public.sms_code_get(:'c1', repeat('2', 64)) is null, 'another secret finds nothing');
select pg_temp.ok(public.sms_code_check(:'c1', repeat('1', 64), repeat('d', 64)) ->> 'status' = 'wrong'
  and (public.sms_code_check(:'c1', repeat('1', 64), repeat('d', 64)) ->> 'tries_left')::int = 3, 'a wrong code is counted (tries left)');
select pg_temp.ok(public.sms_code_check(:'c1', repeat('9', 64), repeat('c', 64)) ->> 'status' = 'invalid', 'the right code with another browser''s secret does nothing');
select public.sms_code_check(:'c1', repeat('1', 64), repeat('c', 64)) as ok1 \gset
select pg_temp.ok(:'ok1'::jsonb ->> 'status' = 'ok' and :'ok1'::jsonb ->> 'purpose' = 'signup', 'the right code works');
select pg_temp.ok(public.sms_code_check(:'c1', repeat('1', 64), repeat('c', 64)) ->> 'status' = 'invalid', 'a code works only once');
reset role;
select pg_temp.ok((select phone_verified_at is not null and approval_status = approval_status from public.customer_accounts where id = :customer), 'the number is marked verified');

set role service_role;
select public.sms_code_issue('+251911000001', 'signin', :customer, repeat('3', 64), repeat('c', 64), 'ip1') as c2 \gset
select count(*) from (select public.sms_code_check(:'c2', repeat('3', 64), repeat('e', 64)) from generate_series(1, 4)) t \gset
select pg_temp.ok(public.sms_code_check(:'c2', repeat('3', 64), repeat('e', 64)) ->> 'status' = 'locked', '5 wrong tries lock the code');
select pg_temp.ok(public.sms_code_check(:'c2', repeat('3', 64), repeat('c', 64)) ->> 'status' = 'locked', 'even the right code after that');
-- 3 per number per 10 minutes (two sent so far)
select public.sms_code_issue('+251911000001', 'signin', null, repeat('4', 64), repeat('c', 64), 'ip2');
select pg_temp.throws($$select public.sms_code_issue('+251911000001', 'signin', null, repeat('4', 64), repeat('c', 64), 'ip2')$$, 'rate_limited%', '3 codes per number per 10 minutes');
reset role;
update public.sms_codes set created_at = created_at - interval '11 minutes', expires_at = expires_at - interval '11 minutes';
set role service_role;
select public.sms_code_issue('+251911000001', 'signin', :customer, repeat('5', 64), repeat('c', 64), 'ip2') as c3 \gset
select public.sms_code_issue('+251911000001', 'signin', :customer, repeat('6', 64), repeat('c', 64), 'ip2') as c4 \gset
select pg_temp.ok(public.sms_code_check(:'c3', repeat('5', 64), repeat('c', 64)) ->> 'status' = 'expired', 'a newer code replaces the older one');
reset role;
update public.sms_codes set expires_at = now() - interval '1 second' where id = :'c4';
set role service_role;
select pg_temp.ok(public.sms_code_check(:'c4', repeat('6', 64), repeat('c', 64)) ->> 'status' = 'expired', 'an expired code does not work');
-- daily limit for everyone (12 here)
reset role;
update public.sms_codes set created_at = created_at - interval '11 minutes';
insert into public.sms_codes (phone, purpose, secret_hash, code_hash, expires_at, created_at)
select '+25191100' || lpad(g::text, 4, '0'), 'signin', repeat('7', 64), repeat('c', 64), now(), now() - interval '1 hour' from generate_series(10, 17) g;
set role service_role;
select pg_temp.throws($$select public.sms_code_issue('+251922000009', 'signin', null, repeat('8', 64), repeat('c', 64), 'ip3')$$, 'sms_daily_limit%', 'the daily SMS limit stops further codes');
reset role;

-- auto approve after a verified sign-up code (when chosen)
update public.customer_accounts set approval_status = 'pending', approved_at = null where id = :customer2;
select pg_temp.login(:super);
select public.admin_set_sms_settings(true, 'afromessage', false, '{}', 'every', true, true, 1000);
reset role;
set role service_role;
select public.sms_code_issue('+251933000001', 'signup', :customer2, repeat('a', 64), repeat('c', 64), null) as c5 \gset
select public.sms_code_check(:'c5', repeat('a', 64), repeat('c', 64)) as ok5 \gset
reset role;
select pg_temp.ok((select approval_status = 'approved' from public.customer_accounts where id = :customer2), 'auto approve: a verified new phone account is approved');

-- trusted devices
set role service_role;
select pg_temp.ok(not public.sms_device_trusted(:customer, repeat('f', 64)), 'an unknown device is not trusted');
select public.sms_trust_device(:customer, repeat('f', 64));
select pg_temp.ok(public.sms_device_trusted(:customer, repeat('f', 64)), 'a remembered device is trusted');
select pg_temp.ok(not public.sms_device_trusted(:customer2, repeat('f', 64)), 'only for the same account');
select public.sms_trust_device(:customer, repeat(g::text, 64)) from generate_series(1, 6) g;
reset role;
select pg_temp.ok((select count(*) = 5 from public.customer_trusted_devices where user_id = :customer), 'at most 5 remembered devices per account');
update public.customer_trusted_devices set expires_at = now() - interval '1 minute' where user_id = :customer;
set role service_role;
select pg_temp.ok(not public.sms_device_trusted(:customer, repeat('6', 64)), 'after 30 days the device must verify again');
reset role;

select pg_temp.login(:super);
select pg_temp.ok(:customer = any(array(select public.admin_phone_verified(array[:customer, gen_random_uuid()]::uuid[]))), 'approvals see which phones were verified by SMS');
reset role;
select pg_temp.login(:customer);
select pg_temp.throws($$select public.admin_phone_verified(array[gen_random_uuid()])$$, '%forbidden%', 'customers cannot ask which phones are verified');
reset role;

select pg_temp.login(:super);
select pg_temp.ok((public.admin_sms_stats() ->> 'sent')::int >= 5, 'Super Admin sees the numbers of the last 24 hours');
select public.admin_set_sms_settings(false, 'none', true, '{}', 'new_device', true, false, 500);
reset role;
