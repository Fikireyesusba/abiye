-- 0101: marketplace orders — split per shop, delivery per stop, shops prepare and hand over with a code,
-- courier leaves only with everything, shops earn sale − commission.
\ir _helpers.sql
alter table public.notifications_outbox disable trigger notifications_outbox_customer_email_filter;
update public.profiles set role_id = (select id from public.admin_roles where key = 'partner') where id = :staff;
insert into public.profiles (id, full_name, role_id) select :outsider, 'Shop B Clerk', id from public.admin_roles where key = 'partner';
update public.profiles set role_id = (select id from public.admin_roles where key = 'courier') where id = :staff2;
update public.website_settings set value = value || '{"delivery_discounts": [], "free_delivery_threshold_etb": null}' where key = 'delivery';
update public.website_settings set value = value || '{"auto_assign": false}' where key = 'courier';
select pg_temp.ok((select (value ->> 'selling')::boolean and (value ->> 'extra_stop_pct')::numeric = 100 from public.website_settings where key = 'marketplace'),
  'marketplace open, each extra stop 100% of the delivery price');

-- two selling shops (A 12%, B default 10%), each with one approved product
insert into public.partner_shops (id, name, zone_id, address_line, phone, sells, is_pickup, commission_pct) values
  ('5a000000-0000-0000-0000-00000000000a', 'Shop A', '40000000-0000-0000-0000-000000000001', 'Bole 1', '+251911000001', true, false, 12),
  ('5a000000-0000-0000-0000-00000000000b', 'Shop B', '40000000-0000-0000-0000-000000000001', 'Piassa 2', '+251911000002', true, false, null);
insert into public.partner_staff (profile_id, shop_id) values (:staff, '5a000000-0000-0000-0000-00000000000a'), (:outsider, '5a000000-0000-0000-0000-00000000000b');
insert into public.products (id, slug, sku, name_en, name_am, category_id, price_etb, stock_quantity, status, shop_id, review_status, approved_at)
select '5b000000-0000-0000-0000-00000000000a', 'shop-a-case', 'S-A1', 'Case A', 'Case A', category_id, 200, 10, 'active', '5a000000-0000-0000-0000-00000000000a', 'approved', now() from public.products where id = :charger;
insert into public.products (id, slug, sku, name_en, name_am, category_id, price_etb, stock_quantity, status, shop_id, review_status, approved_at)
select '5b000000-0000-0000-0000-00000000000b', 'shop-b-cable', 'S-B1', 'Cable B', 'Cable B', category_id, 100, 10, 'active', '5a000000-0000-0000-0000-00000000000b', 'approved', now() from public.products where id = :charger;
select fee_etb as zfee from public.delivery_zones where id = '40000000-0000-0000-0000-000000000001' \gset
select coalesce(sale_price_etb, price_etb) as chprice from public.products where id = :charger \gset

-- collect at our shop with shop items: refused
set role service_role;
select pg_temp.throws($$select public.create_order_for_user('cccccccc-0000-0000-0000-000000000001', pg_temp.order_payload(gen_random_uuid(),
  '[{"type":"product","product_id":"5b000000-0000-0000-0000-00000000000a","quantity":1}]'::jsonb, 'pickup'))$$, '%marketplace_delivery_only%', 'shop items cannot be collected at our shop');

-- mixed order: our charger + A ×2 + B ×1, home delivery → 3 stops
create temp table t_o as select public.create_order_for_user(:customer, pg_temp.order_payload(gen_random_uuid(), jsonb_build_array(
  jsonb_build_object('type', 'product', 'product_id', :charger, 'quantity', 1),
  jsonb_build_object('type', 'product', 'product_id', '5b000000-0000-0000-0000-00000000000a', 'quantity', 2),
  jsonb_build_object('type', 'product', 'product_id', '5b000000-0000-0000-0000-00000000000b', 'quantity', 1)))) as r;
reset role;
select r ->> 'order_id' as oid from t_o \gset
select pg_temp.ok((select delivery_fee_etb = :zfee * 3 and delivery_fee_full_etb = :zfee * 3 and subtotal_etb = :chprice + 500 from public.orders where id = :'oid'::uuid),
  'delivery: 3 stops (office + 2 shops) = 3 × the city price');
select pg_temp.ok((select subtotal_etb = 400 and commission_pct = 12 and commission_etb = 48 and payout_etb = 352 and status = 'waiting' from public.order_shop_parts where order_id = :'oid'::uuid and shop_id = '5a000000-0000-0000-0000-00000000000a')
                  and (select subtotal_etb = 100 and commission_pct = 10 and payout_etb = 90 from public.order_shop_parts where order_id = :'oid'::uuid and shop_id = '5a000000-0000-0000-0000-00000000000b'),
  'parts: A 400 − 12% = 352, B 100 − 10% (default) = 90');
select pg_temp.ok((select stock_quantity = 8 from public.products where id = '5b000000-0000-0000-0000-00000000000a'), 'shop stock reserved like ours');
select pg_temp.login(:staff);
select pg_temp.ok(jsonb_array_length(public.merchant_parts()) = 0, 'shops see nothing before payment');
reset role;

-- paid
update public.orders set status = 'confirmed', payment_status = 'verified', payment_verified_at = now() where id = :'oid'::uuid;
select pg_temp.ok((select count(*) from public.order_shop_parts where order_id = :'oid'::uuid and status = 'preparing' and handoff_code ~ '^\d{4}$') = 2, 'paid: both shops preparing, codes made');
select pg_temp.login(:staff);
select pg_temp.ok((select jsonb_array_length(public.merchant_parts()) = 1 and public.merchant_parts() -> 0 ->> 'status' = 'preparing'
                          and public.merchant_parts() -> 0 -> 'items' -> 0 ->> 'name' = 'Case A' and (public.merchant_parts() -> 0 ->> 'payout_etb')::numeric = 352
                          and (public.partner_me() ->> 'to_prepare')::int = 1), 'shop A: its part only (Case A ×2, earns 352)');
select pg_temp.ok((select count(*) from public.order_shop_parts) = 1, 'shop A reads only its own part');
select id as pa from public.order_shop_parts where shop_id = '5a000000-0000-0000-0000-00000000000a' \gset
select public.merchant_part_accept(:'pa'::uuid);
select public.merchant_part_ready(:'pa'::uuid);
select pg_temp.throws(format($$select public.merchant_part_handover(%L, '1234')$$, :'pa'), 'courier_required', 'no courier yet: nothing to hand over');
reset role;
select id as pb, handoff_code as cb from public.order_shop_parts where order_id = :'oid'::uuid and shop_id = '5a000000-0000-0000-0000-00000000000b' \gset
select handoff_code as ca from public.order_shop_parts where id = :'pa'::uuid \gset

select pg_temp.login(:manager);
select pg_temp.ok(jsonb_array_length(public.admin_order_parts(:'oid'::uuid)) = 2, 'order page: both shop parts');
select public.admin_assign_courier(:'oid'::uuid, :staff2);
reset role;
update public.orders set ready_at = now(), status = 'processing' where id = :'oid'::uuid;  -- our office packed the charger

-- courier: stops; cannot leave before every shop handed over
select pg_temp.login(:staff2);
select pg_temp.ok((select count(*) from public.courier_shop_stops() where order_id = :'oid'::uuid) = 2
                  and (select code = :'ca' and items = 2 from public.courier_shop_stops() where part_id = :'pa'::uuid)
                  and (select code is null from public.courier_shop_stops() where part_id = :'pb'::uuid), 'courier sees 2 shop stops; code only where packed');
select pg_temp.throws(format($$select public.courier_pick_up(%L)$$, :'oid'), 'shop_items_not_collected', 'cannot leave before collecting from the shops');
reset role;
select pg_temp.login(:staff);
select pg_temp.ok(not public.merchant_part_handover(:'pa'::uuid, case when :'ca' = '0000' then '1111' else '0000' end), 'wrong courier code refused');
select pg_temp.ok(public.merchant_part_handover(:'pa'::uuid, :'ca'), 'shop A enters the courier''s code: collected');
reset role;
select pg_temp.login(:outsider);
select pg_temp.throws(format($$select public.merchant_part_ready(%L)$$, :'pa'), 'not_found', 'shop B cannot touch shop A''s part');
select public.merchant_part_accept(:'pb'::uuid);
select public.merchant_part_ready(:'pb'::uuid);
select pg_temp.ok(public.merchant_part_handover(:'pb'::uuid, :'cb'), 'shop B hands over');
reset role;
select pg_temp.login(:staff2);
select public.courier_pick_up(:'oid'::uuid);
reset role;
select delivery_code as pin from public.orders where id = :'oid'::uuid \gset
select pg_temp.login(:staff2);
select pg_temp.ok(public.courier_deliver(:'oid'::uuid, :'pin'), 'delivered with the customer''s PIN');
reset role;
select pg_temp.ok((select amount_etb = :zfee * 3 from public.courier_earnings where order_id = :'oid'::uuid), 'courier earned all 3 stops');
select pg_temp.ok((select amount_etb = 352 from public.partner_earnings where order_id = :'oid'::uuid and kind = 'sale' and shop_id = '5a000000-0000-0000-0000-00000000000a')
                  and (select amount_etb = 90 from public.partner_earnings where order_id = :'oid'::uuid and kind = 'sale' and shop_id = '5a000000-0000-0000-0000-00000000000b'),
  'completed: shop A earns 352, shop B 90');
select pg_temp.login(:staff);
select pg_temp.ok((public.partner_me() ->> 'unpaid_etb')::numeric = 352 and (public.partner_me() ->> 'month_sales_etb')::numeric = 352, 'shop A: 352 to be paid');
reset role;
update public.partner_earnings set earned_at = earned_at - interval '40 days';
select pg_temp.login(:super);
select pg_temp.ok((public.admin_finance_pay('shop', '5a000000-0000-0000-0000-00000000000a', null, 352, 'TR-1') ->> 'amount_etb')::numeric = 352, 'Super Admin pays shop A its share');
reset role;

-- shop-only order: no office staff assigned; ready when every shop has packed; cancel → parts cancelled
set role service_role;
create temp table t_o2 as select public.create_order_for_user(:customer, pg_temp.order_payload(gen_random_uuid(),
  '[{"type":"product","product_id":"5b000000-0000-0000-0000-00000000000a","quantity":1}]'::jsonb)) as r;
reset role;
select r ->> 'order_id' as oid2 from t_o2 \gset
select pg_temp.ok((select delivery_fee_etb = :zfee from public.orders where id = :'oid2'::uuid), 'one shop only: one stop, normal price');
update public.profiles set on_duty = true, on_duty_since = now() where id = :manager;
update public.orders set status = 'confirmed', payment_status = 'verified', payment_verified_at = now() where id = :'oid2'::uuid;
select pg_temp.ok((select assigned_to is null and ready_at is null from public.orders where id = :'oid2'::uuid), 'shop-only order: no office staff assigned, not ready yet');
select pg_temp.login(:staff);
select id as pa2 from public.order_shop_parts where order_id = :'oid2'::uuid \gset
select public.merchant_part_accept(:'pa2'::uuid);
select public.merchant_part_ready(:'pa2'::uuid);
reset role;
select pg_temp.ok((select ready_at is not null from public.orders where id = :'oid2'::uuid), 'every shop packed: the order is ready for the courier');
select pg_temp.login(:manager);
select public.admin_update_order_status(:'oid2'::uuid, 'cancelled', 'Customer changed their mind');
reset role;
select pg_temp.ok((select status = 'cancelled' from public.order_shop_parts where id = :'pa2'::uuid) and (select stock_quantity = 8 from public.products where id = '5b000000-0000-0000-0000-00000000000a'),
  'cancelled: shop part cancelled, stock back');
select pg_temp.login(:staff);
select pg_temp.ok((select x ->> 'status' = 'cancelled' and x ->> 'cancel_note' = 'Customer changed their mind' from jsonb_array_elements(public.merchant_parts()) x where x ->> 'id' = :'pa2'),
  'shop sees the cancellation and why');
reset role;

-- a closed shop's products disappear and cannot be ordered; no low-stock alerts for shop products
update public.partner_shops set is_active = false where id = '5a000000-0000-0000-0000-00000000000b';
set role anon;
select pg_temp.ok((select count(*) from public.products where id = '5b000000-0000-0000-0000-00000000000b') = 0, 'closed shop: products hidden');
reset role;
set role service_role;
select pg_temp.throws($$select public.create_order_for_user('cccccccc-0000-0000-0000-000000000001', pg_temp.order_payload(gen_random_uuid(),
  '[{"type":"product","product_id":"5b000000-0000-0000-0000-00000000000b","quantity":1}]'::jsonb))$$, '%product_unavailable%', 'closed shop: cannot be ordered');
reset role;
select count(*) as before_alerts from public.notifications_outbox where event_type in ('low_stock', 'out_of_stock') \gset
update public.products set stock_quantity = 1 where id = '5b000000-0000-0000-0000-00000000000a';
select pg_temp.ok((select count(*) from public.notifications_outbox where event_type in ('low_stock', 'out_of_stock')) = :before_alerts, 'shop product low stock: no Abiye alert');
select pg_temp.ok((select relrowsecurity from pg_class where oid = 'public.order_shop_parts'::regclass), 'order_shop_parts: RLS on');

rollback;
