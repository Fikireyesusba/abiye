-- 0098: App users (customers, couriers, shop staff) managed with app_users.manage — never internal staff.
\ir _helpers.sql
select pg_temp.ok(exists (select 1 from public.role_permissions rp join public.admin_roles r on r.id = rp.role_id where r.key = 'super_admin' and rp.permission_key = 'app_users.manage')
                  and not exists (select 1 from public.role_permissions rp join public.admin_roles r on r.id = rp.role_id where r.key <> 'super_admin' and rp.permission_key = 'app_users.manage'),
  'only the Super Admin has it by default (others get it by hand)');
-- staff2 becomes a courier; outsider (no profile) is a customer.
update public.profiles set role_id = (select id from public.admin_roles where key = 'courier') where id = :staff2;
select pg_temp.ok(private.app_user_kind(:staff2) = 'courier' and private.app_user_kind(:customer) = 'customer' and private.app_user_kind(:staff) is null,
  'kinds: courier, customer, internal staff = none');

select pg_temp.login(:staff);
select pg_temp.throws($$select * from public.admin_app_users('customer')$$, 'forbidden%', 'without the permission: no list');
select pg_temp.throws($$select public.admin_app_user('cccccccc-0000-0000-0000-000000000001')$$, 'forbidden%', 'without the permission: no account');
reset role;
insert into public.profile_permissions (profile_id, permission_key) values (:staff, 'app_users.manage');
select pg_temp.login(:staff);
select pg_temp.ok((select count(*) from public.admin_app_users('customer') where id = :customer) = 1
                  and (select count(*) from public.admin_app_users('customer') where id = :staff) = 0, 'customers listed, staff not');
select pg_temp.ok((select count(*) from public.admin_app_users('courier') where id = :staff2) = 1, 'couriers listed');
select pg_temp.ok((select count(*) from public.admin_app_users('customer', 'customer2@test')) = 1, 'search by email');
select pg_temp.ok(public.admin_app_user(:customer) ->> 'kind' = 'customer', 'customer account mirror');
select pg_temp.ok(public.admin_app_user(:staff2) ->> 'kind' = 'courier' and jsonb_typeof(public.admin_app_user(:staff2) -> 'earnings') = 'array', 'courier account mirror');
select pg_temp.throws($$select public.admin_app_user('aaaaaaaa-0000-0000-0000-000000000002')$$, 'not_found%', 'internal staff are not app users');
-- existing functions: scoped to app users only
select public.admin_update_staff_details(:staff2, 'Courier Two', '+251911000111', null, null);
select pg_temp.throws($$select public.admin_update_staff_details('aaaaaaaa-0000-0000-0000-000000000002', 'X', null, null, null)$$, 'forbidden%', 'cannot edit internal staff');
select pg_temp.throws($$select public.admin_remove_staff('aaaaaaaa-0000-0000-0000-000000000002')$$, 'forbidden%', 'cannot delete internal staff');
select pg_temp.throws($$select public.admin_sign_out_user('aaaaaaaa-0000-0000-0000-000000000001')$$, 'forbidden%', 'cannot sign out internal staff');
select public.admin_sign_out_user(:customer);
select pg_temp.throws(format('select public.admin_save_staff_hr(%L, %L)', :staff2, '{"fayda_number": "123456789012"}'), 'forbidden%', 'HR details need hr.manage (0122), not app_users.manage');
reset role;
insert into public.vehicles (kind, assigned_to) values ('bicycle', :staff2); -- a bicycle, no details (0140)
select pg_temp.login(:staff);
select public.admin_set_duty(:staff2, true);
select public.admin_app_user_set_cities(:staff2, array['40000000-0000-0000-0000-000000000001'::uuid]);
select pg_temp.throws($$select public.admin_set_duty('aaaaaaaa-0000-0000-0000-000000000002', true)$$, 'forbidden%', 'duty of internal staff: not with this permission');
select pg_temp.throws($$select public.admin_create_staff_profile('aaaaaaaa-0000-0000-0000-000000000005', 'Boss', 'super_admin')$$, 'forbidden%', 'cannot create a Super Admin');
select pg_temp.throws($$select public.admin_app_user_set_active('aaaaaaaa-0000-0000-0000-000000000004', false, '')$$, 'invalid_reason%', 'deactivating needs a reason');
select public.admin_app_user_set_active(:staff2, false, 'Left the company');
reset role;
select pg_temp.ok((select full_name from public.profiles where id = :staff2) = 'Courier Two'
                  and not exists (select 1 from public.staff_hr where profile_id = :staff2)
                  and (select vehicle from public.courier_profiles where profile_id = :staff2) = 'bicycle'
                  and not (select is_active from public.profiles where id = :staff2)
                  and not (select on_duty from public.courier_profiles where profile_id = :staff2), 'courier changed; deactivated = off duty');
select pg_temp.ok((select count(*) from public.audit_logs where action in ('app_user_deactivated', 'app_user_cities_set', 'duty_on_by_manager') and actor_id = :staff) = 3,
  'recorded as the staff member');
-- money: needs two-step login and a reason; customers' wallet too
select pg_temp.login(:staff, 'aal1');
select pg_temp.throws($$select public.admin_app_user_adjust_earning('aaaaaaaa-0000-0000-0000-000000000004', 50, 'Bonus for rain')$$, 'forbidden%', 'earnings: two-step login needed');
reset role;
insert into auth.sessions (id, user_id, aal) values ('98000000-0000-0000-0000-000000000001', :staff, 'aal2');
select set_config('request.jwt.claims', json_build_object('sub', :staff, 'role', 'authenticated', 'aal', 'aal2', 'session_id', '98000000-0000-0000-0000-000000000001')::text, false);
set role authenticated;
select pg_temp.throws($$select public.admin_app_user_adjust_earning('aaaaaaaa-0000-0000-0000-000000000004', 50, '')$$, 'invalid_reason%', 'earnings: reason needed');
select public.admin_app_user_adjust_earning(:staff2, 50, 'Bonus for rain');
select public.admin_adjust_wallet(:customer, 25, 'Goodwill');
reset role;
select pg_temp.ok((select count(*) from public.courier_earnings where courier_id = :staff2 and kind = 'adjustment' and amount_etb = 50) = 1, 'courier bonus recorded');
select pg_temp.ok((select wallet_balance_etb from public.customer_accounts where id = :customer) >= 25, 'customer wallet corrected');
-- devices, notifications, delete (no deliveries only)
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values (:staff2, 'https://fcm.googleapis.com/fcm/send/app-user', repeat('B', 87), repeat('a', 22));
insert into public.courier_notifications (courier_id, kind, title) values (:staff2, 'payout', 'Paid');
select pg_temp.login(:staff);
select pg_temp.ok(public.admin_app_user_remove_device(:staff2) = 1, 'phone-alert device removed');
select pg_temp.ok(public.admin_app_user_mark_read(:staff2) >= 1, 'notifications marked read');
select public.admin_app_user_delete(:staff2);
reset role;
select pg_temp.ok((select removed_at is not null from public.profiles where id = :staff2), 'courier without deliveries deleted (kept for history)');
-- Permissions overview: admins only
select pg_temp.login(:staff);
select pg_temp.throws($$select * from public.admin_permission_holders()$$, 'forbidden%', 'staff cannot see who has which permission');
reset role;
select pg_temp.login(:super);
select pg_temp.ok((select count(*) from public.admin_permission_holders() where permission_key = 'app_users.manage' and profile_id = :staff and via = 'personal') = 1,
  'admin sees personal permissions');
reset role;
-- Customer list marks accounts whose email is not confirmed yet
update auth.users set email_confirmed_at = null where id = :customer;
select pg_temp.login(:super);
select pg_temp.ok((select info like '% · not confirmed' from public.admin_app_users('customer', null, 500, 0) where id = :customer), 'unconfirmed customers are marked');
reset role;
update auth.users set email_confirmed_at = now() where id = :customer;
select pg_temp.login(:super);
select pg_temp.ok((select info not like '%not confirmed%' from public.admin_app_users('customer', null, 500, 0) where id = :customer), 'confirmed customers are not marked');
reset role;
rollback;
