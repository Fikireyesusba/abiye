-- 0125: every product belongs to a shop; Abiye's own products to the "Abiye" house shop (no marketplace money rules).
\ir _helpers.sql
update public.website_settings set value = value || '{"delivery_discounts": [], "free_delivery_threshold_etb": null}' where key = 'delivery';

select private.house_shop_id() as house \gset
select pg_temp.ok(:'house' is not null and (select is_house and not sells and not is_pickup from public.partner_shops where id = :'house'),
  'one house shop: not selling on the marketplace, no pickup point');
select pg_temp.ok(not exists (select 1 from public.products where shop_id is null), 'no product without a shop');
select pg_temp.ok((select shop_id from public.products where id = :perfume) = :'house', 'Abiye''s products belong to the house shop');
select pg_temp.throws($$update public.products set shop_id = null where id = '20000000-0000-0000-0000-000000000001'$$, '%shop_id%', 'shop cannot be removed from a product');
select pg_temp.throws($$insert into public.partner_shops (name, address_line, phone, is_house) values ('Second house', 'Bole', '+251911000001', true)$$,
  '%', 'only one house shop');
select pg_temp.throws(format('delete from public.partner_shops where id = %L', :'house'), 'invalid_request%', 'house shop cannot be deleted');
select pg_temp.throws(format('update public.partner_shops set sells = true where id = %L', :'house'), '%partner_shops_house_check%', 'house shop never sells on the marketplace');
-- 0139: Abiye's own store may have Business app users like any shop
insert into public.partner_staff (profile_id, shop_id) values (:staff2, :'house');
select pg_temp.ok(exists (select 1 from public.partner_staff where shop_id = :'house'), 'the house shop can have Business app users (0139)');
delete from public.partner_staff where shop_id = :'house';

-- admin-made product defaults to the house shop
select pg_temp.login(:super);
insert into public.products (slug, sku, name_en, name_am, category_id, price_etb, stock_quantity, status)
select 'house-test-item', 'H-T1', 'House item', 'House item', category_id, 100, 5, 'active' from public.products where id = :perfume;
reset role;
select pg_temp.ok((select shop_id from public.products where sku = 'H-T1') = :'house', 'new admin product → house shop');

-- public catalogue still shows Abiye's own products
set role anon;
select pg_temp.ok(exists (select 1 from public.products where id = :perfume), 'anon sees Abiye''s own active products');
reset role;

-- an order of Abiye's own products: no shop parts (no commission / payout), counted as own items
set role service_role;
create temp table t_h as select public.create_order_for_user(:customer, pg_temp.order_payload(gen_random_uuid(), jsonb_build_array(
  jsonb_build_object('type', 'product', 'product_id', (select id from public.products where sku = 'H-T1'), 'quantity', 1)))) as r;
reset role;
select r ->> 'order_id' as hoid from t_h \gset
select pg_temp.ok(not exists (select 1 from public.order_shop_parts where order_id = :'hoid'::uuid), 'own products: no marketplace shop part');
select pg_temp.ok(private.order_has_own_items(:'hoid'::uuid), 'own products: Abiye prepares the order');

-- stock alerts still cover Abiye's own products
update public.products set low_stock_threshold = 10 where sku = 'H-T1';
select pg_temp.ok(public.metrics_snapshot()::text like '%products_low_stock%' and
  (public.metrics_snapshot() ->> 'products_low_stock')::int >= 1, 'own products in Abiye''s low-stock count');

-- not listed among partner shops (admin list, finance, pickup points)
select pg_temp.login(:super);
select pg_temp.ok(not exists (select 1 from public.admin_partner_shops() where id = :'house'), 'not in the Partner shops list');
select pg_temp.ok(position(:'house' in public.admin_finance_overview()::text) = 0, 'not in shop payments');
reset role;
select pg_temp.ok(not exists (select 1 from public.public_partner_shops() where id = :'house'), 'not a pickup point');

rollback;
