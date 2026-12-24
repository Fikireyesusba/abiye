-- 0189: shops and couriers never get Abiye's commission; customers do not see who sells before payment.
\ir _helpers.sql
update public.profiles set role_id = (select id from public.admin_roles where key = 'partner') where id = :staff;
insert into public.partner_shops (id, name, zone_id, address_line, phone, sells, is_pickup, commission_pct) values
  ('5e000000-0000-0000-0000-0000000000c1', 'Hidden Fee Shop', '40000000-0000-0000-0000-000000000001', 'Bole 41', '+251911000041', true, false, 15);
insert into public.partner_staff (profile_id, shop_id, is_owner) values (:staff, '5e000000-0000-0000-0000-0000000000c1', true);

-- the shop owner: no commission anywhere in the Business app
select pg_temp.login(:staff);
select pg_temp.ok(not (public.partner_me() ? 'commission_pct'), 'partner_me: no commission');
select pg_temp.ok((select not (b ? 'commission_pct')
                          and not exists (select 1 from jsonb_array_elements(b -> 'months') m where m ? 'commission_etb' or m ? 'sales_etb')
                          and (select bool_and(m ? 'shop_share_etb') from jsonb_array_elements(b -> 'months') m)
                     from (select public.merchant_billing() b) x), 'merchant_billing: the shop''s share only, no commission or sales total');
select pg_temp.ok(position('commission' in public.merchant_parts()::text) = 0, 'merchant_parts: no commission');
select pg_temp.ok((select count(*) = 1 from public.partner_shops where id = '5e000000-0000-0000-0000-0000000000c1'), 'the shop still reads its own row');
select pg_temp.throws($$select commission_pct from public.partner_shops$$, '%permission denied%', 'partner_shops.commission_pct: not readable');
select pg_temp.throws($$select * from public.partner_shops$$, '%permission denied%', 'partner_shops: select * is refused too');
select pg_temp.throws($$select commission_pct, commission_etb from public.order_shop_parts$$, '%permission denied%', 'order_shop_parts commission: not readable');
select pg_temp.ok((select count(*) >= 0 from (select id, payout_etb from public.order_shop_parts) x), 'order_shop_parts: other columns readable');
select pg_temp.throws($$select public.admin_shop_commission('5e000000-0000-0000-0000-0000000000c1')$$, 'forbidden', 'admin_shop_commission: not for shops');
reset role;

-- couriers: their earnings without Abiye's cut
select pg_temp.login(:customer);
select pg_temp.throws($$select commission_etb from public.courier_earnings$$, '%permission denied%', 'courier_earnings.commission_etb: not readable');
select pg_temp.ok((select count(*) >= 0 from (select id, amount_etb from public.courier_earnings) x), 'courier_earnings: own amounts still readable');
reset role;

-- admins (partners.manage) read and set it
select pg_temp.login(:super);
select pg_temp.ok(public.admin_shop_commission('5e000000-0000-0000-0000-0000000000c1') = 15, 'admin_shop_commission: the shop''s own commission');
reset role;

-- the public: no shop pages, collect_shop gives the city only
select pg_temp.ok(not exists (select 1 from pg_proc where proname in ('public_shop', 'public_shops')), 'no public shop pages');
select pg_temp.ok(pg_get_function_result('public.collect_shop(uuid)'::regprocedure) = 'TABLE(id uuid, zone_id uuid, city text, city_am text)',
  'collect_shop: id, zone and city only');
select pg_temp.ok(exists (select 1 from pg_trigger where tgname = 'orders_collect_seller' and tgrelid = 'public.orders'::regclass), 'seller details join an order only after payment');
