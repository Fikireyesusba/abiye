-- 0154: couriers rung by distance to the shop (courier location from the app, shop location saved once by the owner),
-- couriers idle too long first; location only while on duty; settings.
\ir _helpers.sql
alter table public.notifications_outbox disable trigger notifications_outbox_customer_email_filter;
update public.website_settings set value = value || '{"delivery_discounts": [], "free_delivery_threshold_etb": null}' where key = 'delivery';
update public.website_settings set value = value || '{"auto_assign": true, "radius_km": 50}' where key = 'courier';
update public.website_settings set value = value || '{"selling": true}' where key = 'marketplace';
\set zone '''40000000-0000-0000-0000-000000000001'''
\set c1 '''aaaaaaaa-0000-0000-0000-000000000004'''
\set c2 '''aaaaaaaa-0000-0000-0000-000000000005'''
\set agent '''aaaaaaaa-0000-0000-0000-0000000000b2'''
\set shop '''6c000000-0000-0000-0000-00000000000a'''
update public.profiles set role_id = (select id from public.admin_roles where key = 'courier') where id = :c1;
insert into public.profiles (id, full_name, role_id) select :c2, 'Courier Two', id from public.admin_roles where key = 'courier';
update public.profiles set role_id = (select id from public.admin_roles where key = 'partner') where id = :staff;
insert into auth.users (id, email) values (:agent, 'agent-dist@test.local');
insert into public.profiles (id, full_name, role_id) select :agent, 'Shop Agent', id from public.admin_roles where key = 'partner';
insert into public.partner_shops (id, name, zone_id, address_line, phone, sells, is_pickup, commission_pct) values
  (:shop, 'Distance Shop', :zone, 'Bole 1', '+251911000041', true, false, 10);
insert into public.partner_staff (profile_id, shop_id, is_owner) values (:staff, :shop, true), (:agent, :shop, false);
insert into public.products (id, slug, sku, name_en, name_am, category_id, price_etb, stock_quantity, status, shop_id, review_status, approved_at)
select '6d000000-0000-0000-0000-00000000000a', 'dist-a', 'D-A', 'Distance item', 'Distance item', category_id, 100, 10, 'active', :shop, 'approved', now()
  from public.products where id = :charger;

-- ---- helpers and settings
select pg_temp.ok(private.distance_km(9.0, 38.79, 9.0, 38.79) = 0 and private.distance_km(9.0, 38.79, 9.03, 38.75) between 5.0 and 6.0
                  and private.distance_km(9.0, 38.79, null, 38.75) is null, 'distance in km (straight line); unknown point → none');
select pg_temp.ok((public.order_flow_settings() ->> 'idle_priority_minutes')::int = 45 and (public.order_flow_settings() ->> 'location_fresh_minutes')::int = 10,
  'defaults: idle too long after 45 minutes, location fresh for 10 minutes');
select pg_temp.login(:staff);
select pg_temp.throws($$select public.admin_set_courier_dispatch(30, 10)$$, 'forbidden%', 'a shop user cannot change the dispatch settings');
reset role;
select pg_temp.login(:manager);
select pg_temp.throws($$select public.admin_set_courier_dispatch(601, 10)$$, 'invalid_request%', 'idle minutes 0–600');
select pg_temp.throws($$select public.admin_set_courier_dispatch(30, 0)$$, 'invalid_request%', 'fresh minutes 1–120');
select public.admin_set_courier_dispatch(30, 10);
reset role;
select pg_temp.ok((public.order_flow_settings() ->> 'idle_priority_minutes')::int = 30 and exists (select 1 from public.audit_logs where action = 'courier_dispatch_set'),
  'admin sets "idle too long" (recorded in the Activity log)');

-- ---- shop location: owner only
select pg_temp.login(:agent);
select pg_temp.throws($$select public.merchant_set_shop_location(9.0, 38.79, 'Bole')$$, 'forbidden%', 'a shop agent cannot set the location');
reset role;
select pg_temp.login(:staff);
select pg_temp.throws($$select public.merchant_set_shop_location(95, 38.79, 'x')$$, 'invalid_request%', 'impossible coordinates refused');
select public.merchant_set_shop_location(9.0, 38.79, 'Bole Road, Addis Ababa');
select pg_temp.ok((select (j ->> 'lat')::float = 9.0 and j ->> 'location_label' = 'Bole Road, Addis Ababa' and j ->> 'map_url' like '%query=9.000000,38.790000%' from public.partner_me() j),
  'owner saves the shop location (label, map link)');
reset role;
select pg_temp.ok(exists (select 1 from public.audit_logs where action = 'shop_location_set' and entity_id = :shop), 'shop location change is logged');
select pg_temp.login(:customer, 'aal1');
select pg_temp.throws(format($$select public.admin_set_shop_location(%L, 9, 38, 'x')$$, :shop), 'forbidden%', 'customers cannot set a shop location');
select pg_temp.ok((select count(*) from public.partner_shops where id = :shop) = 0, 'customers cannot read shops (or their location)');
reset role;

-- ---- courier location: only while on duty, throttled
select pg_temp.login(:customer, 'aal1');
select pg_temp.throws($$select public.courier_set_location(9, 38, 10)$$, 'forbidden%', 'a customer cannot send a courier location');
reset role;
select pg_temp.login(:c1);
select pg_temp.ok(not public.courier_set_location(9.0, 38.79, 15), 'off duty: location not stored');
select pg_temp.throws($$select public.courier_set_duty(true, '{}')$$, 'location_required%', 'starting work without the phone''s location is refused');
select pg_temp.throws($$select public.courier_start_work(null, null, null, 'phone-one-0001')$$, 'location_required%', 'start work: location needed');
select public.courier_start_work(9.0, 38.79, 10, 'phone-one-0001');
select pg_temp.ok((select (j ->> 'on_duty')::boolean and j ->> 'device' = 'phone-one-0001' and (j ->> 'fresh')::boolean from public.courier_location_me() j),
  'start work with this phone''s location: on duty, this phone tracked');
select pg_temp.throws($$select public.courier_set_location(9.0, 200, 15)$$, 'invalid_request%', 'impossible coordinates refused');
select pg_temp.ok(not public.courier_set_location(9.21, 38.79, 15, 'phone-one-0001'), 'same phone again within 15 seconds: ignored');
select pg_temp.ok(public.courier_set_location(9.20, 38.79, 15, 'phone-two-0002'), 'on duty: location stored');
select pg_temp.ok((select j ->> 'device' = 'phone-two-0002' from public.courier_location_me() j), 'changing phones: the new phone is tracked at once');
reset role;
select pg_temp.login(:c2);
select public.courier_start_work(9.01, 38.79, 10, 'phone-c2-0001');
reset role;
select pg_temp.login(:customer2, 'aal1');
select pg_temp.ok((select count(*) from public.courier_profiles) = 0, 'other users cannot read courier locations');
reset role;
-- both came on duty just now (not idle too long); c1 is ~22 km away, c2 ~1 km
update public.courier_profiles set on_duty_since = now() - interval '5 minutes' where profile_id = :c1;
update public.courier_profiles set on_duty_since = now() - interval '10 minutes' where profile_id = :c2;

-- ---- order: the nearest courier is rung first, then the next
set role service_role;
create temp table t1 as select public.create_order_for_user(:customer, pg_temp.order_payload(gen_random_uuid(), jsonb_build_array(
  jsonb_build_object('type', 'product', 'product_id', '6d000000-0000-0000-0000-00000000000a', 'quantity', 1)))) as r;
reset role;
select r ->> 'order_id' as o1 from t1 \gset
update public.orders set status = 'confirmed', payment_status = 'verified', payment_verified_at = now() where id = :'o1'::uuid;
select pg_temp.login(:staff);
select public.merchant_part_accept((select id from public.order_shop_parts where order_id = :'o1'::uuid));
select public.merchant_part_ready((select id from public.order_shop_parts where order_id = :'o1'::uuid));
reset role;
select pg_temp.ok((select courier_id = :c2 and distance_km between 0.9 and 1.3 from public.courier_offers where order_id = :'o1'::uuid and status = 'ringing'),
  'nearest courier rung first (although on duty for a shorter time), distance kept on the offer');
select pg_temp.ok(exists (select 1 from public.courier_notifications where courier_id = :c2 and kind = 'offer' and body like '%km from you to the shop%'),
  'the ring tells the courier how far the shop is');
select pg_temp.login(:c2);
select pg_temp.ok((select distance_km between 0.9 and 1.3 from public.courier_offers_me() where order_id = :'o1'::uuid), 'courier app: the offer shows the distance');
select public.courier_offer_decline((select offer_id from public.courier_offers_me() where order_id = :'o1'::uuid), 'Busy');
reset role;
select pg_temp.ok((select courier_id = :c1 and distance_km > 20 from public.courier_offers where order_id = :'o1'::uuid and status = 'ringing'),
  'declined → the next nearest');
select pg_temp.login(:super);
select pg_temp.ok((select count(*) = 2 and bool_and(x ? 'distance_km') from jsonb_array_elements((select public.admin_order_offers(:'o1'::uuid))) x),
  'admin order page lists the distance of each ring');
reset role;

-- ---- idle too long goes first, even when far
update public.courier_offers set status = 'cancelled' where order_id = :'o1'::uuid and status = 'ringing';
update public.orders set courier_search_round = courier_search_round + 1 where id = :'o1'::uuid;
update public.courier_profiles set on_duty_since = now() - interval '2 hours' where profile_id = :c1;
select private.offer_next_courier(:'o1'::uuid);
select pg_temp.ok((select courier_id = :c1 from public.courier_offers where order_id = :'o1'::uuid and status = 'ringing'),
  'a courier idle longer than the setting is rung first, even when farther away');
-- switched off (0): distance only
update public.courier_offers set status = 'cancelled' where order_id = :'o1'::uuid and status = 'ringing';
update public.orders set courier_search_round = courier_search_round + 1 where id = :'o1'::uuid;
update public.website_settings set value = value || '{"idle_priority_minutes": 0}' where key = 'courier';
select private.offer_next_courier(:'o1'::uuid);
select pg_temp.ok((select courier_id = :c2 from public.courier_offers where order_id = :'o1'::uuid and status = 'ringing'), 'idle priority off: nearest first');
-- an old location does not count: the courier with a fresh one comes first
update public.courier_offers set status = 'cancelled' where order_id = :'o1'::uuid and status = 'ringing';
update public.orders set courier_search_round = courier_search_round + 1 where id = :'o1'::uuid;
update public.courier_profiles set last_located_at = now() - interval '1 hour' where profile_id = :c2;
select private.offer_next_courier(:'o1'::uuid);
select pg_temp.ok((select courier_id = :c1 and distance_km > 20 from public.courier_offers where order_id = :'o1'::uuid and status = 'ringing'),
  'a stale location counts as unknown (rung after couriers with a fresh location)');

-- ---- 0155: route to the shop on the admin map
select pg_temp.login(:c1);
select public.courier_offer_accept((select offer_id from public.courier_offers_me() where order_id = :'o1'::uuid));
reset role;
select pg_temp.login(:super);
select pg_temp.ok((select count(*) = 1 and bool_and(courier_id = :c1 and shop_id = :shop and distance_km > 20 and shop_lat = 9.0) from public.admin_courier_routes()),
  'admin map: the courier''s way to the shop still to collect from');
reset role;
select pg_temp.login(:staff);
select pg_temp.throws($$select * from public.admin_courier_routes()$$, 'forbidden%', 'shop users cannot see courier routes');
reset role;
update public.order_shop_parts set status = 'collected', collected_at = now() where order_id = :'o1'::uuid;
select pg_temp.login(:super);
select pg_temp.ok((select count(*) = 0 from public.admin_courier_routes()), 'collected from the shop → no route to it');
reset role;
update public.order_shop_parts set status = 'ready', collected_at = null where order_id = :'o1'::uuid;

-- ---- admin list and going off duty
select pg_temp.login(:staff);
select pg_temp.throws($$select * from public.admin_courier_locations()$$, 'forbidden%', 'shop users cannot see courier locations');
reset role;
select pg_temp.login(:super);
select pg_temp.ok((select count(*) = 2 and bool_or(fresh) and bool_or(not fresh) from public.admin_courier_locations()), 'admin sees couriers on duty with fresh / old location');
reset role;
select pg_temp.login(:c1);
select public.courier_set_duty(false);
reset role;
select pg_temp.ok((select last_lat is null and last_located_at is null from public.courier_profiles where profile_id = :c1), 'off duty → location removed');
