-- 0146: collect at the seller shop — free, no courier; the shop packs, then hands over with the customer's PIN.
\ir _helpers.sql
alter table public.notifications_outbox disable trigger notifications_outbox_customer_email_filter;
update public.profiles set role_id = (select id from public.admin_roles where key = 'partner') where id = :staff;
insert into public.profiles (id, full_name, role_id) select :outsider, 'Shop B Clerk', id from public.admin_roles where key = 'partner';
update public.website_settings set value = value || '{"delivery_discounts": [], "free_delivery_threshold_etb": null}' where key = 'delivery';
update public.website_settings set value = value || '{"auto_assign": true}' where key = 'courier';

insert into public.partner_shops (id, name, zone_id, address_line, phone, sells, is_pickup, commission_pct) values
  ('5c000000-0000-0000-0000-00000000000a', 'Shop A', '40000000-0000-0000-0000-000000000001', 'Bole 1', '+251911000001', true, false, 10),
  ('5c000000-0000-0000-0000-00000000000b', 'Shop B', '40000000-0000-0000-0000-000000000001', 'Piassa 2', '+251911000002', true, false, 10);
insert into public.partner_staff (profile_id, shop_id) values (:staff, '5c000000-0000-0000-0000-00000000000a'), (:outsider, '5c000000-0000-0000-0000-00000000000b');
insert into public.products (id, slug, sku, name_en, name_am, category_id, price_etb, stock_quantity, status, shop_id, review_status, approved_at)
select '5d000000-0000-0000-0000-00000000000a', 'collect-a', 'C-A1', 'Case A', 'Case A', category_id, 200, 10, 'active', '5c000000-0000-0000-0000-00000000000a', 'approved', now() from public.products where id = :charger;
insert into public.products (id, slug, sku, name_en, name_am, category_id, price_etb, stock_quantity, status, shop_id, review_status, approved_at)
select '5d000000-0000-0000-0000-00000000000b', 'collect-b', 'C-B1', 'Cable B', 'Cable B', category_id, 100, 10, 'active', '5c000000-0000-0000-0000-00000000000b', 'approved', now() from public.products where id = :charger;

create function pg_temp.collect(p_items jsonb, p_shop text) returns jsonb language sql as $$
  select pg_temp.order_payload(gen_random_uuid(), p_items, 'pickup') || jsonb_build_object('fulfillment',
    jsonb_build_object('method', 'pickup', 'collect_shop_id', p_shop, 'instructions', 'Coming at 5'))
$$;

-- checkout details: only the selling shop's city (0189: name and address come after payment); nothing for a shop that does not sell
set role anon;
select pg_temp.ok((select city = (select name_en from public.delivery_zones where id = '40000000-0000-0000-0000-000000000001') and to_jsonb(c) - 'id' - 'zone_id' - 'city' - 'city_am' = '{}'::jsonb
                     from public.collect_shop('5c000000-0000-0000-0000-00000000000a') c), 'collect_shop: the shop''s city only (no name, address or phone)');
reset role;
update public.partner_shops set sells = false where id = '5c000000-0000-0000-0000-00000000000b';
set role anon;
select pg_temp.ok(not exists (select 1 from public.collect_shop('5c000000-0000-0000-0000-00000000000b')), 'collect_shop: nothing for a shop that does not sell');
reset role;
update public.partner_shops set sells = true where id = '5c000000-0000-0000-0000-00000000000b';

-- refused: another shop, a mixed basket (Abiye item or two shops)
set role service_role;
select pg_temp.throws($$select public.create_order_for_user('cccccccc-0000-0000-0000-000000000001', pg_temp.collect(
  '[{"type":"product","product_id":"5d000000-0000-0000-0000-00000000000a","quantity":1}]'::jsonb, '5c000000-0000-0000-0000-00000000000b'))$$,
  '%invalid_pickup_point%', 'cannot collect at a shop that does not sell the items');
select pg_temp.throws(format($$select public.create_order_for_user('cccccccc-0000-0000-0000-000000000001', pg_temp.collect(jsonb_build_array(
  jsonb_build_object('type', 'product', 'product_id', '5d000000-0000-0000-0000-00000000000a', 'quantity', 1),
  jsonb_build_object('type', 'product', 'product_id', %L, 'quantity', 1)), '5c000000-0000-0000-0000-00000000000a'))$$, :charger),
  '%invalid_pickup_point%', 'not with Abiye''s own items in the basket');
select pg_temp.throws($$select public.create_order_for_user('cccccccc-0000-0000-0000-000000000001', pg_temp.collect(
  '[{"type":"product","product_id":"5d000000-0000-0000-0000-00000000000a","quantity":1},{"type":"product","product_id":"5d000000-0000-0000-0000-00000000000b","quantity":1}]'::jsonb,
  '5c000000-0000-0000-0000-00000000000a'))$$, '%invalid_pickup_point%', 'not with items from two shops');

-- the order: free, no courier; the seller's name / address / phone stay off it until the payment is approved
create temp table t_o as select public.create_order_for_user(:customer, pg_temp.collect(
  '[{"type":"product","product_id":"5d000000-0000-0000-0000-00000000000a","quantity":2}]'::jsonb, '5c000000-0000-0000-0000-00000000000a')) as r;
reset role;
select r ->> 'order_id' as oid from t_o \gset
select pg_temp.ok((select fulfillment_method = 'pickup' and delivery_fee_etb = 0 and delivery_fee_full_etb is null and total_etb = 400
                          and collect_shop_id = '5c000000-0000-0000-0000-00000000000a' and partner_shop_id is null and delivery_zone_id is null
                          and (partner_snapshot ->> 'collect')::boolean and partner_snapshot ->> 'city' is not null and city is not null
                          and not (partner_snapshot ?| array['name', 'address_line', 'landmark', 'phone', 'opening_hours', 'map_url'])
                     from public.orders where id = :'oid'::uuid), 'collect order: 400, no delivery fee, the seller hidden before payment');
set role service_role;
update public.orders set payment_status = 'pending_verification' where id = :'oid'::uuid;
reset role;
select pg_temp.ok((select not (partner_snapshot ? 'name') from public.orders where id = :'oid'::uuid), 'payment sent but not approved yet: still hidden');

-- paid: PIN for the customer, no courier rung even with auto-assign on
update public.orders set status = 'confirmed', payment_status = 'verified', payment_verified_at = now() where id = :'oid'::uuid;
select pg_temp.ok((select partner_snapshot ->> 'name' is not null and partner_snapshot ->> 'address_line' = 'Bole 1' and (partner_snapshot ->> 'collect')::boolean
                     from public.orders where id = :'oid'::uuid), 'payment approved: the seller''s name and address join the order');
select pg_temp.ok((select delivery_code ~ '^\d{4}$' and courier_id is null from public.orders where id = :'oid'::uuid)
                  and not exists (select 1 from public.courier_offers where order_id = :'oid'::uuid), 'paid: the customer gets a PIN, no courier is rung');
select id as pa from public.order_shop_parts where order_id = :'oid'::uuid \gset
select delivery_code as pin from public.orders where id = :'oid'::uuid \gset

select pg_temp.login(:staff);
select pg_temp.ok((select (p ->> 'collect')::boolean and p ->> 'customer_name' = 'Test Customer' from jsonb_array_elements(public.merchant_parts()) p where p ->> 'id' = :'pa'),
  'Business app: marked "customer collects here" with the customer''s name');
select pg_temp.throws(format($$select public.merchant_part_collect(%L, %L)$$, :'pa', :'pin'), '%invalid_transition%', 'cannot hand over before packing');
select public.merchant_part_accept(:'pa'::uuid);
select public.merchant_part_ready(:'pa'::uuid);
reset role;
select pg_temp.ok((select status = 'ready_for_pickup' and ready_at is not null and at_shop_at is not null and courier_id is null from public.orders where id = :'oid'::uuid),
  'packed: ready for the customer at the shop');
select pg_temp.login(:outsider);
select pg_temp.throws(format($$select public.merchant_part_collect(%L, %L)$$, :'pa', :'pin'), '%not_found%', 'another shop cannot hand it over');
reset role;
select pg_temp.login(:staff);
select pg_temp.ok(not public.merchant_part_collect(:'pa'::uuid, case when :'pin' = '0000' then '1111' else '0000' end), 'wrong PIN refused');
reset role;
select pg_temp.ok((select delivery_code_tries = 1 from public.orders where id = :'oid'::uuid), 'wrong PIN counted');
select pg_temp.login(:staff);
select pg_temp.ok(public.merchant_part_collect(:'pa'::uuid, :'pin'), 'right PIN: handed over');
reset role;
select pg_temp.ok((select status = 'completed' and delivered_at is not null from public.orders where id = :'oid'::uuid)
                  and (select status = 'collected' from public.order_shop_parts where id = :'pa'::uuid), 'order completed, part collected');
select pg_temp.ok((select amount_etb = 360 from public.partner_earnings where order_id = :'oid'::uuid and kind = 'sale')
                  and not exists (select 1 from public.courier_earnings where order_id = :'oid'::uuid)
                  and not exists (select 1 from public.partner_earnings where order_id = :'oid'::uuid and kind = 'delivery'),
  'shop earns 400 − 10% = 360; no courier or handling fee');

-- the shop's 5th wrong PIN locks it
set role service_role;
create temp table t_o2 as select public.create_order_for_user(:customer, pg_temp.collect(
  '[{"type":"product","product_id":"5d000000-0000-0000-0000-00000000000a","quantity":1}]'::jsonb, '5c000000-0000-0000-0000-00000000000a')) as r;
reset role;
select r ->> 'order_id' as oid2 from t_o2 \gset
update public.orders set status = 'confirmed', payment_status = 'verified', payment_verified_at = now() where id = :'oid2'::uuid;
select id as pa2 from public.order_shop_parts where order_id = :'oid2'::uuid \gset
update public.orders set status = 'ready_for_pickup', ready_at = now(), delivery_code_tries = 4 where id = :'oid2'::uuid;
update public.order_shop_parts set status = 'ready', ready_at = now(), accepted_at = now() where id = :'pa2'::uuid;
select delivery_code as pin2 from public.orders where id = :'oid2'::uuid \gset
select pg_temp.login(:staff);
select public.merchant_part_collect(:'pa2'::uuid, case when :'pin2' = '0000' then '1111' else '0000' end);
select pg_temp.throws(format($$select public.merchant_part_collect(%L, %L)$$, :'pa2', :'pin2'), '%delivery_locked%', '5 wrong PINs lock the hand-over');
reset role;

rollback;
