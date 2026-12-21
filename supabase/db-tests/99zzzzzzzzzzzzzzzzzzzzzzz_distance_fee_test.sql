-- 0156: delivery fee by distance (selling shop → pick-up shop), Abiye's delivery commission, couriers rung within a
-- radius of the shop, prices set by the Super Admin only, home delivery off.
\ir _helpers.sql
alter table public.notifications_outbox disable trigger notifications_outbox_customer_email_filter;
update public.website_settings set value = value || '{"delivery_discounts": [], "free_delivery_threshold_etb": null}' where key = 'delivery';
update public.website_settings set value = value || '{"selling": true}' where key = 'marketplace';
\set zone '''40000000-0000-0000-0000-000000000001'''
\set c1 '''aaaaaaaa-0000-0000-0000-000000000004'''
\set c2 '''aaaaaaaa-0000-0000-0000-0000000000c2'''
\set seller '''6c000000-0000-0000-0000-00000000005a'''
\set pick '''6c000000-0000-0000-0000-00000000005b'''
\set pick2 '''6c000000-0000-0000-0000-00000000005c'''
\set item '''6d000000-0000-0000-0000-00000000005a'''
update public.profiles set role_id = (select id from public.admin_roles where key = 'courier') where id = :c1;
insert into auth.users (id, email) values (:c2, 'far-courier@test.local');
insert into public.profiles (id, full_name, role_id) select :c2, 'Far Courier', id from public.admin_roles where key = 'courier';
insert into public.partner_shops (id, name, zone_id, address_line, phone, sells, is_pickup, commission_pct, lat, lng) values
  (:seller, 'Fee Seller', :zone, 'Bole 2', '+251911000051', true, false, 10, 9.0, 38.79),
  (:pick, 'Fee Pickup', :zone, 'Piassa 1', '+251911000052', false, true, null, 9.05, 38.79),
  (:pick2, 'No Location Pickup', :zone, 'Merkato 1', '+251911000053', false, true, null, null, null);
insert into public.products (id, slug, sku, name_en, name_am, category_id, price_etb, stock_quantity, status, shop_id, review_status, approved_at)
select :item, 'fee-a', 'F-A', 'Fee item', 'Fee item', category_id, 100, 10, 'active', :seller, 'approved', now()
  from public.products where id = :charger;
create function pg_temp.pick_order(p_shop uuid) returns uuid language plpgsql as $f$
declare r jsonb;
begin
  set local role service_role;
  r := public.create_order_for_user('cccccccc-0000-0000-0000-000000000001', jsonb_set(jsonb_set(pg_temp.order_payload(gen_random_uuid(),
         jsonb_build_array(jsonb_build_object('type', 'product', 'product_id', '6d000000-0000-0000-0000-00000000005a', 'quantity', 1)), 'pickup'),
         '{fulfillment,partner_shop_id}', to_jsonb(p_shop::text)), '{fulfillment,delivery_zone_id}', 'null'));
  reset role;
  return (r ->> 'order_id')::uuid;
end $f$;

-- ---- who may set prices
select pg_temp.ok((select value ? 'home_delivery_removed' from public.website_settings where key = 'delivery_pricing'), 'home delivery switched off by the migration (once)');
select pg_temp.login(:manager);
select pg_temp.throws($$select public.admin_set_delivery_pricing('{"enabled": true, "base_etb": 50, "per_km_etb": 10}')$$, 'forbidden%', 'only the Super Admin sets delivery prices');
reset role;
select pg_temp.login(:staff);
select pg_temp.throws($$select public.admin_delivery_pricing()$$, 'forbidden%', 'shop staff cannot read the price settings');
reset role;
select pg_temp.login(:super);
select pg_temp.throws($$select public.admin_set_delivery_pricing('{"enabled": true, "base_etb": 50, "per_km_etb": 10, "commission_pct": 101}')$$, 'invalid_request%', 'commission 0–100 %');
select pg_temp.throws($$select public.admin_set_delivery_pricing('{"enabled": true, "base_etb": 50, "per_km_etb": 10, "min_etb": 100, "max_etb": 50}')$$, 'invalid_request%', 'maximum not below the minimum');
select public.admin_set_delivery_pricing('{"enabled": true, "base_etb": 50, "per_km_etb": 10, "min_etb": 60, "max_etb": 500, "road_factor": 1.3, "commission_pct": 20}');
select pg_temp.ok((select (j ->> 'per_km_etb')::numeric = 10 and (j ->> 'commission_pct')::numeric = 20 from public.admin_delivery_pricing() j), 'Super Admin sets base, per km, min/max, road factor, commission');
reset role;
select pg_temp.ok(exists (select 1 from public.audit_logs where action = 'delivery_pricing_set'), 'price change is in the Activity log');

-- ---- checkout quote: per pick-up shop for this cart
select pg_temp.ok((select km = 7.23 and fee_etb = 122 from public.pickup_shop_fees(array[:item::uuid]) where shop_id = :pick),
  'pick-up shop 5.56 km away (× 1.3 road = 7.23 km): 50 + 10 × 7.23 = 122 ETB');
select pg_temp.ok((select km is null and fee_etb = (select fee_etb from public.delivery_zones where id = :zone) from public.pickup_shop_fees(array[:item::uuid]) where shop_id = :pick2),
  'a pick-up shop without a saved location: its city price');
select pg_temp.ok((select lat = 9.05 from public.public_partner_shops() where id = :pick), 'pick-up shops list their location (for "near me")');

-- ---- order: the server works the fee out again; commission fixed on the order
select pg_temp.pick_order(:pick) as o1 \gset
select pg_temp.ok((select delivery_fee_full_etb = 122 and delivery_fee_etb = 122 and delivery_km = 7.23 and courier_commission_pct = 20 from public.orders where id = :'o1'::uuid),
  'order: distance fee 122 ETB, 7.23 km, commission 20 % kept on the order');
select pg_temp.pick_order(:pick2) as o2 \gset
select pg_temp.ok((select delivery_fee_full_etb = (select fee_etb from public.delivery_zones where id = :zone) and delivery_km is null from public.orders where id = :'o2'::uuid),
  'order to a pick-up shop without a location: city price');
update public.website_settings set value = value || '{"enabled": false}' where key = 'delivery_pricing';
select pg_temp.pick_order(:pick) as o3 \gset
select pg_temp.ok((select delivery_fee_full_etb = (select fee_etb from public.delivery_zones where id = :zone) and delivery_km is null from public.orders where id = :'o3'::uuid),
  'distance pricing off: city price');
update public.website_settings set value = value || '{"enabled": true, "max_etb": 100}' where key = 'delivery_pricing';
select pg_temp.ok((select fee_etb = 100 from public.pickup_shop_fees(array[:item::uuid]) where shop_id = :pick), 'never above the maximum');
update public.website_settings set value = value || '{"max_etb": 500}' where key = 'delivery_pricing';

-- ---- home delivery off
update public.website_settings set value = value || '{"delivery_enabled": false}' where key = 'delivery';
set role service_role;
select pg_temp.throws(format($$select public.create_order_for_user(%L, pg_temp.order_payload(gen_random_uuid(), '[{"type":"product","product_id":"6d000000-0000-0000-0000-00000000005a","quantity":1}]'))$$, :customer),
  'delivery_unavailable%', 'home delivery is off: customers choose a pick-up shop');
reset role;

-- ---- couriers within the radius of the selling shop only
update public.website_settings set value = value || '{"radius_km": 10}' where key = 'courier';
select pg_temp.login(:c1);
select public.courier_start_work(9.01, 38.79, 10, 'near-phone-01');
reset role;
select pg_temp.login(:c2);
select public.courier_start_work(9.50, 38.79, 10, 'far-phone-001');
reset role;
select pg_temp.ok((select array_agg(courier_id) = array[:c1::uuid] from private.couriers_for_order((select o from public.orders o where o.id = :'o1'::uuid))),
  'only couriers within 10 km of the selling shop are rung (55 km away: not)');
update public.orders set status = 'confirmed', payment_status = 'verified', payment_verified_at = now() where id = :'o1'::uuid;
update public.order_shop_parts set status = 'ready', accepted_at = now() where order_id = :'o1'::uuid;
update public.courier_offers set status = 'cancelled' where order_id = :'o1'::uuid;
select pg_temp.login(:c2);
select pg_temp.ok(not exists (select 1 from public.courier_available() where order_id = :'o1'::uuid), 'a courier too far away does not see the open delivery');
reset role;
select pg_temp.login(:c1);
select pg_temp.ok((select pay_etb = 97.60 from public.courier_available() where order_id = :'o1'::uuid), 'the near courier sees it, with their pay after the 20 % commission (122 → 97.60)');
reset role;
update public.website_settings set value = value || '{"radius_km": 100}' where key = 'courier';
select pg_temp.ok((select count(*) = 2 from private.couriers_for_order((select o from public.orders o where o.id = :'o1'::uuid))), 'bigger radius: both');
update public.courier_profiles set last_located_at = now() - interval '1 hour' where profile_id = :c2;
select pg_temp.ok((select array_agg(courier_id) = array[:c1::uuid] from private.couriers_for_order((select o from public.orders o where o.id = :'o1'::uuid))),
  'an old location (app closed, location off) is not rung');

-- ---- courier earns the fee minus the commission
insert into public.courier_earnings (courier_id, order_id, order_number, amount_etb)
select :c1, id, order_number, delivery_fee_full_etb from public.orders where id = :'o1'::uuid;
select pg_temp.ok((select amount_etb = 97.60 and commission_etb = 24.40 from public.courier_earnings where order_id = :'o1'::uuid),
  'courier earns 97.60 ETB, Abiye keeps 24.40 ETB (20 %)');
select pg_temp.login(:manager);
select pg_temp.ok((select courier_pay_etb = 97.60 and delivery_fee_etb = 122 from public.admin_dispatch_orders() where order_id = :'o1'::uuid), 'dispatch board shows the courier pay after commission');
reset role;
\echo distance fee tests done
