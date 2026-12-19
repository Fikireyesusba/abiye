-- 0149: Excel exports for every feature, and "everything" for one account or one shop.
\ir _helpers.sql
update public.profiles set role_id = (select id from public.admin_roles where key = 'courier') where id = :staff2;
insert into public.partner_shops (id, name, zone_id, address_line, phone, sells, is_pickup, commission_pct) values
  ('5b000000-0000-0000-0000-00000000000a', 'Export Shop', '40000000-0000-0000-0000-000000000001', 'Bole 1', '+251911000021', true, false, 10);
insert into public.partner_staff (profile_id, shop_id, is_owner) values (:staff, '5b000000-0000-0000-0000-00000000000a', true);
update public.profiles set role_id = (select id from public.admin_roles where key = 'partner') where id = :staff;
set role service_role;
create temp table t_o as select public.create_order_for_user(:customer, pg_temp.order_payload(gen_random_uuid(),
  format('[{"type":"product","product_id":"%s","quantity":1}]', :charger)::jsonb)) as r;
reset role;
select r ->> 'order_id' as oid from t_o \gset
update public.orders set status = 'completed', payment_status = 'verified', payment_verified_at = now() where id = :'oid'::uuid;
insert into public.order_feedback (order_id, user_id, rating, comment) values (:'oid'::uuid, :customer, 4, 'Good');
insert into public.security_events (kind, email, ip_hash, user_agent) values ('admin_login_failed', 'export-test@example.com', 'deadbeefcafe1234', 'Test');
select member_id as cust_mid from public.customer_accounts where id = :customer \gset
select member_id as courier_mid from public.customer_accounts where id = :staff2 \gset
select member_id as shopuser_mid from public.customer_accounts where id = :staff \gset
select member_id as mgr_mid from public.customer_accounts where id = :manager \gset

select pg_temp.login(:super);
-- every kind runs and returns rows with readable columns
do $$
declare
  k text;
  n integer;
begin
  foreach k in array array['stalled_checkouts', 'order_feedback', 'staff', 'couriers', 'shops', 'shop_users', 'account_approvals', 'payouts_due',
    'expiring_documents', 'categories', 'inventory', 'promotion_codes', 'ads', 'reviews', 'product_approvals', 'applications', 'vehicles',
    'online_payments', 'permissions', 'internal_requests', 'knowledge_base', 'fiki_conversations', 'security_events', 'blocked_emails',
    'terms_acceptances', 'delivery_zones', 'bank_accounts'] loop
    select count(*) into n from public.admin_feature_export(k, now() - interval '10 years', now() + interval '1 day');
    raise notice 'export % → % rows', k, n;
  end loop;
end $$;
select pg_temp.ok((select (r ->> 'Shop') = 'Export Shop' and (r ->> 'Commission %')::numeric = 10 and r ->> 'Owner (User ID)' = :'shopuser_mid'
                     from public.admin_feature_export('shops') r where r ->> 'Shop' = 'Export Shop'), 'Shops: the shop with its commission and owner''s User ID');
select pg_temp.ok((select count(*) = 1 from public.admin_feature_export('couriers') r where r ->> 'User ID' = :'courier_mid'), 'Couriers: listed by User ID');
select pg_temp.ok((select count(*) = 1 from public.admin_feature_export('shop_users') r where r ->> 'User ID' = :'shopuser_mid' and r ->> 'Owner / agent' = 'Owner'),
  'Shop users: owner of the shop');
select pg_temp.ok((select count(*) = 0 from public.admin_feature_export('staff') r where r ->> 'User ID' in (:'courier_mid', :'shopuser_mid')),
  'Staff: no couriers or shop users');
select pg_temp.ok((select count(*) > 0 from public.admin_feature_export('delivery_zones')), 'Delivery prices exported');
select pg_temp.ok((select count(*) > 0 and bool_and(not (r::jsonb ? 'ip_hash') and r::text not like '%deadbeefcafe1234%') from public.admin_feature_export('security_events') r), 'security events exported without IP hashes');
select pg_temp.ok((select array_agg(k) = array['Sent', 'Order', 'User ID', 'Stars', 'Comment', 'Shops', 'Order total (ETB)', 'Last changed']
                     from (select json_object_keys(r) k from public.admin_feature_export('order_feedback') r limit 8) x), 'readable column names, in order');
select pg_temp.throws($$select public.admin_feature_export('nope')$$, '%invalid_request%', 'unknown export refused');

-- one account / one shop
select pg_temp.ok((select (public.admin_account_export(:'cust_mid') -> 'sheets' -> 'Profile' -> 0 ->> 'Account') = 'Customer'), 'customer: Profile sheet');
select pg_temp.ok((select (public.admin_account_export(:'cust_mid') -> 'sheets') ->> 'Deliveries & earnings' is null
                      and (public.admin_account_export(:'cust_mid') -> 'sheets') ->> 'Orders' is not null), 'customer: orders, no courier sheets');
select pg_temp.ok((select (public.admin_account_export(:'courier_mid') -> 'sheets') ->> 'Deliveries & earnings' is not null
                      and (public.admin_account_export(:'courier_mid') -> 'sheets' -> 'Profile' -> 0 ->> 'Account') = 'Courier'), 'courier: earnings sheet');
select pg_temp.ok((select (public.admin_account_export(:'shopuser_mid') -> 'sheets' -> 'Shop' -> 0 ->> 'Shop') = 'Export Shop'), 'shop user: their shop');
select pg_temp.ok((select (public.admin_account_export(:'mgr_mid') -> 'sheets') ->> 'Permissions' is not null), 'staff: permissions sheet');
select pg_temp.ok((select (public.admin_account_export(null, '5b000000-0000-0000-0000-00000000000a') -> 'sheets' -> 'Shop' -> 0 ->> 'Shop') = 'Export Shop'
                      and (public.admin_account_export(null, '5b000000-0000-0000-0000-00000000000a') -> 'sheets') ->> 'Orders' is not null), 'shop: everything');
select pg_temp.throws($$select public.admin_account_export('000000000')$$, '%not_found%', 'unknown User ID');

select public.admin_log_export('shops', '{"rows": 1}'::jsonb);
select public.admin_log_export('account', '{"member": "x"}'::jsonb);
reset role;
select pg_temp.ok((select count(*) = 2 from public.audit_logs where action in ('export_shops', 'export_account')), 'the new exports are recorded in the activity log');

-- Excel is for the Super Admin only: a manager is refused even with the permission
select pg_temp.login(:manager);
select pg_temp.throws($$select public.admin_feature_export('categories')$$, '%forbidden%', 'a manager cannot download Excel');
select pg_temp.throws(format($$select public.admin_account_export(%L)$$, :'cust_mid'), '%forbidden%', 'a manager cannot download an account');
reset role;
select pg_temp.login(:super, 'aal1');
select pg_temp.throws($$select public.admin_feature_export('categories')$$, '%forbidden%', 'Super Admin without two-step login is refused');
reset role;

-- permissions: a customer and a shop user cannot export
select pg_temp.login(:customer);
select pg_temp.throws($$select public.admin_feature_export('shops')$$, '%forbidden%', 'a customer cannot export');
select pg_temp.throws(format($$select public.admin_account_export(%L)$$, :'cust_mid'), '%forbidden%', 'a customer cannot export an account');
reset role;
select pg_temp.login(:staff);
select pg_temp.throws($$select public.admin_feature_export('payouts_due')$$, '%forbidden%', 'a shop user cannot export payouts');
reset role;
set role anon;
select pg_temp.throws($$select public.admin_feature_export('shops')$$, '%permission denied%', 'not callable without signing in');
reset role;

rollback;
