-- 0140: couriers need an active vehicle from the register to go on duty (a bicycle needs no details);
-- 3 wrong passwords lock any account (alert, unlock by password reset or staff).
\ir _helpers.sql
alter table public.courier_profiles enable trigger courier_profiles_duty_vehicle;
\set zone '''40000000-0000-0000-0000-000000000001'''
update public.profiles set role_id = (select id from public.admin_roles where key = 'courier') where id = :staff2;
update public.courier_profiles set on_duty = false where profile_id = :staff2;

-- ---- vehicles
select pg_temp.ok(exists (select 1 from public.role_permissions rp join public.admin_roles r on r.id = rp.role_id
                           where r.key = 'super_admin' and rp.permission_key = 'vehicles.manage'), 'new permission: vehicles.manage');
select pg_temp.login(:staff2);
select pg_temp.throws($$select public.courier_start_work(9.0, 38.79, 10, 'test-device-1')$$, 'no_vehicle%', 'no vehicle: the courier cannot start work');
select pg_temp.throws(format($$select public.admin_assign_vehicle(%L, null, true)$$, :staff2), 'forbidden%', 'a courier cannot give themselves a vehicle');
reset role;
select pg_temp.login(:super);
select pg_temp.throws(format($$select public.admin_set_duty(%L, true)$$, :staff2), 'no_vehicle%', 'Duty board: not without a vehicle either');
select public.admin_assign_vehicle(:staff2, null, true) as bike \gset
select pg_temp.ok((select kind = 'bicycle' and plate_number is null and make is null and assigned_to = :staff2 from public.vehicles where id = :'bike'),
  'a bicycle is added with no details and given to the courier');
select pg_temp.ok((select vehicle = 'bicycle' from public.courier_profiles where profile_id = :staff2), 'the courier now delivers by bicycle');
reset role;
select pg_temp.login(:staff2);
select public.courier_start_work(9.0, 38.79, 10, 'test-device-1');
select pg_temp.ok((public.courier_me() ->> 'on_duty')::boolean, 'with a vehicle the courier can start work');
select pg_temp.ok((select count(*) from public.vehicles) = 1 and (select id from public.vehicles) = :'bike', 'a courier sees only their own vehicle');
reset role;
select pg_temp.login(:super);
select pg_temp.throws($$select public.admin_save_vehicle(null, '{"kind":"motorcycle"}')$$, 'invalid_request%', 'a motorcycle needs a plate number');
select public.admin_save_vehicle(null, '{"kind":"motorcycle","plate_number":"aa 3-12345","make":"Bajaj"}') as moto \gset
select pg_temp.ok((select count(*) from public.admin_vehicle_choices(:staff2) where id in (:'bike', :'moto')) = 2, 'choices: their vehicle and free ones');
select public.admin_assign_vehicle(:staff2, :'moto');
select pg_temp.ok((select assigned_to is null from public.vehicles where id = :'bike')
                  and (select vehicle = 'motorcycle' and plate_number = 'AA 3-12345' and on_duty from public.courier_profiles where profile_id = :staff2),
  'one vehicle per courier: the bicycle goes back, the courier stays on duty with the motorcycle');
select public.admin_save_vehicle(:'moto', format('{"kind":"motorcycle","plate_number":"AA 3-12345","status":"in_repair","assigned_to":"%s"}', :staff2)::jsonb);
reset role;
select pg_temp.ok((select not on_duty and vehicle is null from public.courier_profiles where profile_id = :staff2)
                  and exists (select 1 from public.courier_notifications where courier_id = :staff2 and title = 'Your shift has ended'),
  'vehicle in repair: the shift ends and the courier is told');
select pg_temp.login(:super);
select public.admin_assign_vehicle(:staff2, :'bike');
select public.admin_set_duty(:staff2, true);
select public.admin_assign_vehicle(:staff2, null);
reset role;
select pg_temp.ok((select not on_duty from public.courier_profiles where profile_id = :staff2), 'vehicle taken back: off duty');
select pg_temp.ok(exists (select 1 from public.audit_logs where action = 'vehicle_assigned') and exists (select 1 from public.audit_logs where action = 'vehicle_taken_back'),
  'giving and taking back vehicles is in the activity log');

-- ---- 3 wrong passwords lock the account
select lower(email) as cmail from auth.users where id = :customer \gset
select lower(email) as smail from auth.users where id = :staff2 \gset
select pg_temp.login(:customer);
select pg_temp.throws(format($$select public.login_record_failure(%L, 'x')$$, :'cmail'), '%permission denied%', 'only the server records sign-in failures');
reset role;
select pg_temp.ok(not public.login_record_failure(:'cmail', 'customer_login') and not public.login_record_failure(:'cmail', 'customer_login')
                  and not public.login_is_locked(:'cmail'), 'two wrong passwords: not locked yet');
select public.login_record_success(:'cmail');
select pg_temp.ok(not public.login_record_failure(:'cmail', 'customer_login') and not public.login_record_failure(:'cmail', 'customer_login'),
  'the right password starts the count again');
select public.login_record_failure(:'cmail', 'customer_login') as third \gset
select pg_temp.ok(:'third'::boolean and public.login_is_locked(:'cmail'), 'third wrong password in a row: locked');
select pg_temp.ok((select payload ->> 'account' = 'customer' and payload ->> 'user_id' is not null and payload ? 'email' = false
                     from public.notifications_outbox where event_type = 'account_locked' and dedupe_key like 'account_locked:' || :'cmail' || ':%')
                  and private.telegram_group('account_locked') = 'monitoring', 'monitoring alert: customer, User ID, no email');
select public.login_record_success(:'cmail');
select public.login_record_failure(:'cmail', 'customer_login') as fourth \gset
select pg_temp.ok(not :'fourth'::boolean and public.login_is_locked(:'cmail'), 'locked stays locked (also after the right password)');
-- staff / couriers too; old failures (over 24 h) do not count
select public.login_record_failure(:'smail', 'admin_login');
update public.login_lockouts set last_failed_at = now() - interval '25 hours' where email = :'smail';
select public.login_record_failure(:'smail', 'admin_login');
select pg_temp.ok((select failures = 1 from public.login_lockouts where email = :'smail'), 'failures older than 24 hours are forgotten');
select public.login_record_failure(:'smail', 'admin_login');
select public.login_record_failure(:'smail', 'admin_login');
select pg_temp.ok(public.login_is_locked(:'smail') and (select payload ->> 'account' = 'courier' and payload ->> 'email' = :'smail'
                     from public.notifications_outbox where event_type = 'account_locked' and dedupe_key like 'account_locked:' || :'smail' || ':%'),
  'a courier account is locked too (alert with the sign-in email)');
-- unknown sign-in names: locked the same way, no alert
select public.login_record_failure('nobody@example.com', 'admin_login'), public.login_record_failure('nobody@example.com', 'admin_login'),
       public.login_record_failure('nobody@example.com', 'admin_login');
select pg_temp.ok(public.login_is_locked('nobody@example.com')
                  and not exists (select 1 from public.notifications_outbox where dedupe_key like 'account_locked:nobody@example.com:%'),
  'unknown sign-in name: same answer, no alert');
-- staff unlock (security.manage), reset link unlock
select pg_temp.login(:staff2);
select pg_temp.throws($$select * from public.admin_locked_accounts()$$, 'forbidden%', 'only security staff see locked accounts');
select pg_temp.ok((select count(*) from public.login_lockouts) = 0, 'and cannot read the lock table');
reset role;
select pg_temp.login(:super);
select pg_temp.ok((select account = 'customer' and member_id is not null from public.admin_locked_accounts() where email = :'cmail'), 'Security → Locked accounts lists it');
select public.admin_unlock_account(:'cmail');
reset role;
select pg_temp.ok(not public.login_is_locked(:'cmail') and exists (select 1 from public.audit_logs where action = 'account_unlocked'), 'staff unlock (logged)');
select pg_temp.login(:staff2);
select public.account_unlock_after_reset();
reset role;
select pg_temp.ok(not public.login_is_locked(:'smail'), 'a new password from the reset link opens the account');
rollback;
