-- 0193: people delete their own account; what must be finished first; personal details removed, records kept.
\ir _helpers.sql
\set oid '''d0000000-0000-0000-0000-0000000000d1'''

-- ---- nothing open: allowed; staff cannot
select pg_temp.login(:customer, 'aal1');
select pg_temp.ok((select j -> 'blockers' = '[]'::jsonb from public.my_account_delete_check() j), 'customer with nothing open: no blockers');
select pg_temp.throws($$select public.account_self_delete((select auth.uid()))$$, '%permission denied%', 'only the website (service role) deletes');
reset role;
select pg_temp.login(:manager);
select pg_temp.ok((select j -> 'blockers' ? 'staff' from public.my_account_delete_check() j), 'staff accounts are closed by HR, not here');
reset role;

-- ---- an open order and money in the wallet block it
set role service_role;
select (public.create_order_for_user(:customer, pg_temp.order_payload(:oid,
  '[{"type":"product","product_id":"20000000-0000-0000-0000-000000000007","quantity":1}]'::jsonb)) ->> 'order_id')::uuid as order_id \gset
reset role;
update public.customer_accounts set wallet_balance_etb = 50 where id = :customer;
select pg_temp.login(:customer, 'aal1');
select pg_temp.ok((select j -> 'blockers' = '["open_orders", "wallet_balance"]'::jsonb from public.my_account_delete_check() j), 'open order + wallet money listed');
reset role;
set role service_role;
select pg_temp.throws($$select public.account_self_delete('cccccccc-0000-0000-0000-000000000001')$$, '%account_delete_blocked%', 'refused while something is open');
reset role;

-- ---- finished: deleted, order kept without details
update public.orders set status = 'cancelled' where id = :'order_id';
update public.customer_accounts set wallet_balance_etb = 0, date_of_birth = '1990-01-01', default_address = 'Bole 1' where id = :customer;
insert into public.email_verifications (user_id, email) select id, lower(email) from auth.users where id = :customer;
set role service_role;
select pg_temp.ok((public.account_self_delete(:customer) ->> 'records_kept')::boolean, 'deleted; records kept (there is an order)');
reset role;
select pg_temp.ok((select customer_name = 'Deleted customer' and address_line = 'Removed' and delivery_instructions is null and customer_phone = '+251900000000' from public.orders where id = :'order_id'),
  'order kept without name, phone or address');
select pg_temp.ok((select full_name = 'Deleted customer' and phone is null and date_of_birth is null and default_address is null and deactivated_at is not null
  from public.customer_accounts where id = :customer), 'personal details removed, account closed');
select pg_temp.ok(not exists (select 1 from public.email_verifications where user_id = :customer), 'email record removed');
select pg_temp.ok(exists (select 1 from public.audit_logs where action = 'account_self_deleted' and entity_id = :customer), 'recorded in the Activity log');

-- ---- courier: unpaid earnings and a delivery on the way block it; then off duty and removed
update public.profiles set role_id = (select id from public.admin_roles where key = 'courier') where id = :staff2;
insert into public.courier_earnings (courier_id, order_number, amount_etb, kind, reason) values (:staff2, 'X-1', 40, 'adjustment', 'bonus');
select pg_temp.login(:staff2);
select pg_temp.ok((select j -> 'blockers' ? 'unpaid_earnings' and not (j -> 'blockers' ? 'staff') from public.my_account_delete_check() j), 'courier: unpaid earnings listed');
reset role;
delete from public.courier_earnings where courier_id = :staff2;
set role service_role;
select pg_temp.ok((public.account_self_delete(:staff2) ->> 'kind') = 'courier', 'courier deleted');
reset role;
select pg_temp.ok((select not is_active and removed_at is not null and full_name = 'Deleted user' from public.profiles where id = :staff2), 'courier: access removed, name cleared');

-- ---- shop owner: close the shop with us first
insert into public.partner_shops (id, name, zone_id, address_line, phone, sells, is_pickup) values
  ('5b000000-0000-0000-0000-0000000000d1', 'Del Shop', '40000000-0000-0000-0000-000000000001', 'Bole 3', '+251911000071', false, true);
update public.profiles set role_id = (select id from public.admin_roles where key = 'partner') where id = :staff;
insert into public.partner_staff (profile_id, shop_id, is_owner) values (:staff, '5b000000-0000-0000-0000-0000000000d1', true);
select pg_temp.login(:staff);
select pg_temp.ok((select j -> 'blockers' = '["shop_owner"]'::jsonb from public.my_account_delete_check() j), 'shop owner: close the shop first');
reset role;
