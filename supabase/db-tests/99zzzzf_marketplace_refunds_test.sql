-- 0103: a refund can be taken back from the selling shop; shop products are not in Abiye's stock alerts.
\ir _helpers.sql
alter table public.notifications_outbox disable trigger notifications_outbox_customer_email_filter;
update public.website_settings set value = value || '{"selling": true}' where key = 'marketplace';
update public.website_settings set value = value || '{"delivery_discounts": [], "free_delivery_threshold_etb": null}' where key = 'delivery';
update public.website_settings set value = value || '{"auto_assign": false}' where key = 'courier';
insert into public.partner_shops (id, name, zone_id, address_line, phone, sells, is_pickup, commission_pct) values
  ('5d000000-0000-0000-0000-00000000000a', 'Refund Shop', '40000000-0000-0000-0000-000000000001', 'Bole 9', '+251911000009', true, false, 10);
insert into public.products (id, slug, sku, name_en, name_am, category_id, price_etb, stock_quantity, low_stock_threshold, status, shop_id, review_status, approved_at)
select '5e000000-0000-0000-0000-00000000000a', 'refund-shop-lamp', 'S-RF1', 'Lamp', 'Lamp', category_id, 500, 3, 5, 'active', '5d000000-0000-0000-0000-00000000000a', 'approved', now()
  from public.products where id = :charger;

-- stock: the shop product is low (3 ≤ 5) but Abiye's alerts don't count it
select pg_temp.ok(position('S-RF1' in public.metrics_snapshot()::text) = 0 and position('S-RF1' in private.alert_details()::text) = 0,
  'shop product not in Abiye''s low-stock list / alert details');
select pg_temp.ok((public.metrics_snapshot() ->> 'products_low_stock')::int
                  = (select count(*) from public.products where status = 'active' and track_inventory and shop_id = private.house_shop_id() and stock_quantity > 0 and stock_quantity <= low_stock_threshold),
  'Grafana low-stock count: our products only');
select pg_temp.login(:super);
select pg_temp.ok((public.admin_dashboard_stats() ->> 'low_stock')::int
                  = (select count(*) from public.products where status = 'active' and track_inventory and shop_id = private.house_shop_id() and stock_quantity > 0 and stock_quantity <= low_stock_threshold),
  'dashboard low-stock card: our products only');
reset role;

-- a paid shop order (2 lamps = 1000, shop gets 900)
set role service_role;
create temp table t_o as select public.create_order_for_user(:customer, pg_temp.order_payload(gen_random_uuid(), jsonb_build_array(
  jsonb_build_object('type', 'product', 'product_id', '5e000000-0000-0000-0000-00000000000a', 'quantity', 2)))) as r;
reset role;
select r ->> 'order_id' as oid from t_o \gset
update public.orders set status = 'confirmed', payment_status = 'verified', payment_verified_at = now() where id = :'oid'::uuid;
select id as part from public.order_shop_parts where order_id = :'oid'::uuid \gset

select pg_temp.login(:super);
select pg_temp.throws(format($$select public.admin_refund_order(%L, 100, 'cash', 'damaged', 'Lamp broken', null, %L, 100)$$, :'oid', :'part'),
  '%invalid_request%', 'cannot charge the shop before it handed the items over');
reset role;
update public.order_shop_parts set status = 'collected', collected_at = now() where id = :'part'::uuid;
select pg_temp.login(:super);
select pg_temp.throws(format($$select public.admin_refund_order(%L, 100, 'cash', 'damaged', 'Lamp broken', null, %L, 150)$$, :'oid', :'part'),
  '%invalid_request%', 'cannot take back more than the refund');
select pg_temp.throws(format($$select public.admin_refund_order(%L, 100, 'cash', 'damaged', 'Lamp broken', null, null, 50)$$, :'oid'),
  '%invalid_request%', 'an amount needs a shop');
select (public.admin_refund_order(:'oid'::uuid, 500, 'cash', 'damaged', 'One lamp broken', null, :'part'::uuid, 450) ->> 'shop_deduction_etb')::numeric as ded \gset
select pg_temp.ok(:ded = 450, 'refund 500, 450 taken back from the shop');
select pg_temp.throws(format($$select public.admin_refund_order(%L, 500, 'cash', 'damaged', 'Other lamp', null, %L, 451)$$, :'oid', :'part'),
  '%invalid_request%', 'cannot take back more than the shop''s share');
select public.admin_refund_order(:'oid'::uuid, 100, 'cash', 'late', 'Late, goodwill', null, null, null);
select pg_temp.ok((public.admin_order_parts(:'oid'::uuid) -> 0 ->> 'refunded_etb')::numeric = 450, 'order page: 450 of the shop''s share taken back');
reset role;
select pg_temp.ok((select amount_etb = -450 and kind = 'adjustment' and reason like 'Refund on %One lamp broken' and order_number is not null
                   from public.partner_earnings where shop_id = '5d000000-0000-0000-0000-00000000000a' and kind = 'adjustment'), 'shop deduction recorded with the reason');
update public.orders set status = 'completed', delivered_at = now() where id = :'oid'::uuid;
select pg_temp.ok((select sum(amount_etb) from public.partner_earnings where shop_id = '5d000000-0000-0000-0000-00000000000a' and payout_id is null) = 450,
  'completed: shop is owed 900 − 450 = 450');
select pg_temp.ok((select count(*) from public.audit_logs where action = 'order_refunded' and metadata ->> 'shop' = 'Refund Shop' and (metadata ->> 'shop_deduction_etb')::numeric = 450) = 1,
  'activity log: refund with the shop deduction');
