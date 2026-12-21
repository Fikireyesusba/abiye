-- 0139: shops accept within N hours (operations alerted when late), shop cancel with a reason cancels the order,
-- couriers rung one at a time (longest idle first) only after every shop accepted, ring timeout → next, nobody →
-- operations alerted; Abiye's own store as a Business app shop; customer phone notifications; permission sets.
\ir _helpers.sql
alter table public.notifications_outbox disable trigger notifications_outbox_customer_email_filter;
update public.website_settings set value = value || '{"delivery_discounts": [], "free_delivery_threshold_etb": null}' where key = 'delivery';
update public.website_settings set value = value || '{"auto_assign": true}' where key = 'courier';
\set zone '''40000000-0000-0000-0000-000000000001'''
\set c1 '''aaaaaaaa-0000-0000-0000-000000000004'''
\set c2 '''aaaaaaaa-0000-0000-0000-000000000005'''
\set houseuser '''aaaaaaaa-0000-0000-0000-0000000000a1'''
-- couriers c1 (staff2) and c2 (outsider); shop A user = staff; a house-store user
update public.profiles set role_id = (select id from public.admin_roles where key = 'courier') where id = :c1;
insert into public.profiles (id, full_name, role_id) select :c2, 'Courier Two', id from public.admin_roles where key = 'courier';
update public.profiles set role_id = (select id from public.admin_roles where key = 'partner') where id = :staff;
insert into auth.users (id, email) values (:houseuser, 'house@test.local');
insert into public.profiles (id, full_name, role_id) select :houseuser, 'House Clerk', id from public.admin_roles where key = 'partner';
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values (:customer, 'https://fcm.googleapis.com/fcm/send/flowtest', repeat('k', 60), repeat('a', 20)),
  (:c1, 'https://fcm.googleapis.com/fcm/send/flowcourier', repeat('k', 60), repeat('a', 20));

insert into public.partner_shops (id, name, zone_id, address_line, phone, sells, is_pickup, commission_pct) values
  ('6a000000-0000-0000-0000-00000000000a', 'Flow Shop A', :zone, 'Bole 1', '+251911000001', true, false, 10),
  ('6a000000-0000-0000-0000-00000000000b', 'Flow Shop B', :zone, 'Piassa 2', '+251911000002', true, false, 10);
insert into public.partner_staff (profile_id, shop_id) values (:staff, '6a000000-0000-0000-0000-00000000000a');
insert into public.products (id, slug, sku, name_en, name_am, category_id, price_etb, stock_quantity, status, shop_id, review_status, approved_at)
select ('6b000000-0000-0000-0000-00000000000' || x)::uuid, 'flow-' || x, 'F-' || x, 'Flow item ' || x, 'Flow item ' || x, category_id, 100, 10, 'active',
       ('6a000000-0000-0000-0000-00000000000' || x)::uuid, 'approved', now()
  from public.products, (values ('a'), ('b')) v(x) where id = :charger;

-- settings
select pg_temp.ok((public.order_flow_settings() ->> 'ring_minutes')::int = 5 and (public.order_flow_settings() ->> 'shop_accept_hours')::int = 6,
  'defaults: ring 5 minutes, shops accept within 6 hours');
select pg_temp.login(:staff);
select pg_temp.throws($$select public.admin_set_order_flow(3, 4)$$, 'forbidden%', 'a shop user cannot change the timings');
reset role;
select pg_temp.login(:manager);
select pg_temp.throws($$select public.admin_set_order_flow(0, 4)$$, 'invalid_request%', 'ring minutes 1–30');
select pg_temp.throws($$select public.admin_set_order_flow(5, 100)$$, 'invalid_request%', 'accept hours 1–72');
select public.admin_set_order_flow(2, 6);
reset role;
select pg_temp.ok((public.order_flow_settings() ->> 'ring_minutes')::int = 2 and exists (select 1 from public.audit_logs where action = 'order_flow_set'),
  'admin sets the ring time (recorded in the Activity log)');

-- both couriers on duty; c1 idle longer
select pg_temp.login(:c1);
select public.courier_start_work(9.0, 38.79, 10, 'test-device-1');
reset role;
select pg_temp.login(:c2);
select public.courier_start_work(9.0, 38.79, 10, 'test-device-1');
reset role;
update public.courier_profiles set on_duty_since = now() - interval '2 hours' where profile_id = :c1;
update public.courier_profiles set on_duty_since = now() - interval '1 hour' where profile_id = :c2;

-- ---- order with shop A + shop B, paid
set role service_role;
create temp table t1 as select public.create_order_for_user(:customer, pg_temp.order_payload(gen_random_uuid(), jsonb_build_array(
  jsonb_build_object('type', 'product', 'product_id', '6b000000-0000-0000-0000-00000000000a', 'quantity', 1),
  jsonb_build_object('type', 'product', 'product_id', '6b000000-0000-0000-0000-00000000000b', 'quantity', 1)))) as r;
reset role;
select r ->> 'order_id' as o1 from t1 \gset
update public.orders set status = 'confirmed', payment_status = 'verified', payment_verified_at = now() where id = :'o1'::uuid;
select id as pa from public.order_shop_parts where order_id = :'o1'::uuid and shop_id = '6a000000-0000-0000-0000-00000000000a' \gset
select id as pb from public.order_shop_parts where order_id = :'o1'::uuid and shop_id = '6a000000-0000-0000-0000-00000000000b' \gset
select pg_temp.ok((select count(*) = 2 and bool_and(status = 'preparing' and accepted_at is null and accept_due_at = now() + interval '6 hours')
                     from public.order_shop_parts where order_id = :'o1'::uuid),
  'paid: each shop must accept within 6 hours');
select pg_temp.ok(not exists (select 1 from public.courier_offers where order_id = :'o1'::uuid), 'no courier rung while shops have not accepted');
select pg_temp.login(:c1);
select pg_temp.ok((select count(*) from public.courier_available() where order_id = :'o1'::uuid) = 0, 'not in the open list either');
reset role;

-- shop A: cannot pack before accepting; accepts
select pg_temp.login(:staff);
select pg_temp.throws(format($$select public.merchant_part_ready(%L)$$, :'pa'), 'shop_not_accepted%', 'packing needs the order accepted first');
select pg_temp.ok((select x ->> 'accepted_at' is null and x ->> 'accept_due_at' is not null from jsonb_array_elements(public.merchant_parts()) x where x ->> 'id' = :'pa'),
  'Business app shows the accept deadline');
select (public.merchant_new_order_signal() ->> 'count')::int as sig_n \gset
select pg_temp.ok(:sig_n >= 1 and public.merchant_new_order_signal() ->> 'latest' is not null, '0160: new order rings the shop (unaccepted order signal)');
select public.merchant_part_accept(:'pa'::uuid);
select pg_temp.ok((public.merchant_new_order_signal() ->> 'count')::int = :sig_n - 1, '0160: accepting stops that order ringing');
select pg_temp.throws(format($$select public.merchant_part_accept(%L)$$, :'pb'), 'not_found%', 'a shop cannot accept another shop''s part');
reset role;
select pg_temp.ok(not exists (select 1 from public.courier_offers where order_id = :'o1'::uuid)
                  and (select shops_accepted_at is null from public.orders where id = :'o1'::uuid), 'one shop accepted: still no courier (waits for every shop)');

-- staff accept for shop B (it confirmed on the phone): only with orders.manage
select pg_temp.login(:staff2);
select pg_temp.throws(format($$select public.admin_part_accept(%L)$$, :'pb'), 'forbidden%', 'couriers / normal staff cannot accept for a shop');
reset role;
select pg_temp.login(:manager);
select public.admin_part_accept(:'pb'::uuid);
reset role;
select pg_temp.ok((select shops_accepted_at is not null from public.orders where id = :'o1'::uuid)
                  and exists (select 1 from public.notifications_outbox where channel = 'push' and event_type = 'customer_order_accepted' and payload ->> 'order_id' = :'o1'),
  'every shop accepted: customer gets a phone notification');
-- 0159: accepted is not enough — couriers are rung only once every shop has packed its part
select pg_temp.ok(not exists (select 1 from public.courier_offers where order_id = :'o1'::uuid), 'accepted but not packed: no courier rung yet');
select pg_temp.login(:c1);
select pg_temp.ok((select count(*) from public.courier_available() where order_id = :'o1'::uuid) = 0, 'not packed: not in the open list');
select pg_temp.throws(format($$select public.courier_take(%L)$$, :'o1'), 'invalid_transition%', 'not packed: a courier cannot take it');
reset role;
select pg_temp.login(:manager);
select pg_temp.throws(format($$select public.admin_ring_couriers(%L)$$, :'o1'), 'order_not_ready%', 'staff cannot ring couriers before it is packed');
reset role;
select pg_temp.login(:staff);
select public.merchant_part_ready(:'pa'::uuid);
reset role;
select pg_temp.ok(not exists (select 1 from public.courier_offers where order_id = :'o1'::uuid), 'one shop packed: still no courier (waits for every shop)');
insert into public.partner_staff (profile_id, shop_id) values (:houseuser, '6a000000-0000-0000-0000-00000000000b');
select pg_temp.login(:houseuser);
select public.merchant_part_ready(:'pb'::uuid);
reset role;
delete from public.partner_staff where profile_id = :houseuser;
select pg_temp.ok((select courier_id = :c1::uuid and status = 'ringing' and expires_at = now() + interval '2 minutes' from public.courier_offers where order_id = :'o1'::uuid),
  'packed at every shop: couriers rung, the longest idle first, for the set ring time');
select pg_temp.ok(exists (select 1 from public.courier_notifications where courier_id = :c1 and kind = 'offer' and order_id = :'o1'::uuid)
                  and exists (select 1 from public.notifications_outbox where event_type = 'courier_alert' and recipient_user_id = :c1),
  'the courier''s phone rings (app + phone notification)');
select pg_temp.login(:c2);
select pg_temp.ok((select count(*) from public.courier_offers_me()) = 0 and (select count(*) from public.courier_available() where order_id = :'o1'::uuid) = 0,
  'other couriers do not see it while it rings someone');
select pg_temp.ok((select count(*) from public.courier_offers) = 0, 'a courier reads only their own rings');
reset role;
select pg_temp.login(:customer);
select pg_temp.ok((select count(*) from public.courier_offers) = 0, 'customers read no rings');
reset role;

-- c1 declines → c2 rung
select pg_temp.login(:c1);
select pg_temp.ok((select count(*) from public.courier_offers_me() where order_id = :'o1'::uuid) = 1, 'the rung courier sees the request');
select public.courier_offer_decline((select offer_id from public.courier_offers_me() where order_id = :'o1'::uuid), 'Too far');
reset role;
select pg_temp.ok((select courier_id = :c2::uuid from public.courier_offers where order_id = :'o1'::uuid and status = 'ringing'), 'declined: the next courier is rung');

-- c2 does not answer → nobody left → operations alerted, open for couriers
update public.courier_offers set expires_at = now() - interval '1 second' where order_id = :'o1'::uuid and status = 'ringing';
update public.website_settings set value = value - 'last_tick_at' where key = 'order_flow';
select public.order_flow_tick();
select pg_temp.ok((select status = 'expired' from public.courier_offers where order_id = :'o1'::uuid and courier_id = :c2)
                  and (select courier_search_failed_at is not null from public.orders where id = :'o1'::uuid),
  'not answered in time: ring ends, nobody left');
select pg_temp.ok((select payload ->> 'customer_phone' is not null and payload -> 'shops' -> 0 ->> 'phone' is not null
                     and private.telegram_group(event_type) = 'delivery'
                     from public.notifications_outbox where event_type = 'ops_no_courier' and payload ->> 'order_id' = :'o1'),
  'operations Telegram alert with customer and shop details');
select pg_temp.login(:c2);
select pg_temp.ok((select count(*) from public.courier_available() where order_id = :'o1'::uuid) = 1, 'the courier who missed it can still take it from the open list');
reset role;

-- staff ring again: round 2 starts with the longest idle again; accepting after expiry is refused; accept assigns
select pg_temp.login(:staff);
select pg_temp.throws(format($$select public.admin_ring_couriers(%L)$$, :'o1'), 'forbidden%', 'shop users cannot ring couriers');
reset role;
select pg_temp.login(:manager);
select public.admin_ring_couriers(:'o1'::uuid);
reset role;
select id as f2 from public.courier_offers where order_id = :'o1'::uuid and status = 'ringing' and courier_id = :c1 \gset
select pg_temp.ok(:'f2' <> '', 'ring again: the first courier is rung again');
select id as fold from public.courier_offers where order_id = :'o1'::uuid and status = 'declined' \gset
select pg_temp.login(:c1);
select pg_temp.throws(format($$select public.courier_offer_accept(%L)$$, :'fold'), 'offer_expired%', 'an old ring cannot be accepted');
select public.courier_offer_accept(:'f2'::uuid);
reset role;
select pg_temp.ok((select courier_id = :c1::uuid from public.orders where id = :'o1'::uuid)
                  and exists (select 1 from public.notifications_outbox where event_type = 'customer_order_courier' and payload ->> 'order_id' = :'o1' and payload ->> 'courier_name' <> ''),
  'accepted: courier assigned, customer told who');
-- courier app Home: route to the nearest packed shop
update public.partner_shops set lat = 9.01, lng = 38.76 where id = '6a000000-0000-0000-0000-00000000000a';
update public.partner_shops set lat = 9.03, lng = 38.74 where id = '6a000000-0000-0000-0000-00000000000b';
select pg_temp.login(:c1);
select pg_temp.ok((select count(*) = 1 and bool_and(order_id = :'o1'::uuid and kind = 'collect' and name = 'Flow Shop A' and lat = 9.01) from public.courier_next_stop()),
  'next stop: the nearest packed shop to collect from');
reset role;
select pg_temp.login(:c2);
select pg_temp.ok((select count(*) from public.courier_next_stop()) = 0, 'other couriers see no stop for it');
reset role;
select pg_temp.login(:customer);
select pg_temp.throws($$select * from public.courier_next_stop()$$, 'forbidden%', 'customers cannot read courier stops');
reset role;

-- ---- shop cancels with a reason → whole order cancelled for the customer, operations alerted
set role service_role;
create temp table t2 as select public.create_order_for_user(:customer, pg_temp.order_payload(gen_random_uuid(), jsonb_build_array(
  jsonb_build_object('type', 'product', 'product_id', '6b000000-0000-0000-0000-00000000000a', 'quantity', 2)))) as r;
reset role;
select r ->> 'order_id' as o2 from t2 \gset
update public.orders set status = 'confirmed', payment_status = 'verified', payment_verified_at = now() where id = :'o2'::uuid;
select id as p2 from public.order_shop_parts where order_id = :'o2'::uuid \gset
select stock_quantity as stock_before from public.products where id = '6b000000-0000-0000-0000-00000000000a' \gset
select pg_temp.login(:staff);
select pg_temp.throws(format($$select public.merchant_part_cancel(%L, 'no')$$, :'p2'), 'invalid_reason%', 'the shop must write a reason');
select public.merchant_part_cancel(:'p2'::uuid, 'Out of stock today');
reset role;
select pg_temp.ok((select status = 'cancelled' from public.orders where id = :'o2'::uuid)
                  and (select status = 'cancelled' and cancel_reason = 'Out of stock today' from public.order_shop_parts where id = :'p2'::uuid)
                  and (select stock_quantity = :stock_before + 2 from public.products where id = '6b000000-0000-0000-0000-00000000000a'),
  'shop cancelled: the order is cancelled, stock back');
select pg_temp.ok((select payload ->> 'reason' = 'Out of stock today' and (payload ->> 'refund_required')::boolean and payload ->> 'customer_name' is not null
                     from public.notifications_outbox where event_type = 'ops_shop_cancelled' and payload ->> 'order_id' = :'o2'),
  'operations alerted: reason, customer details, refund needed');
select pg_temp.ok(exists (select 1 from public.notifications_outbox where channel = 'email' and event_type = 'customer_order_cancelled'
                            and payload ->> 'order_id' = :'o2' and payload ->> 'note' like '%Out of stock today%'),
  'the customer is told the order was cancelled, with the shop''s reason');

-- ---- shop does not accept in time → operations alerted once
set role service_role;
create temp table t3 as select public.create_order_for_user(:customer, pg_temp.order_payload(gen_random_uuid(), jsonb_build_array(
  jsonb_build_object('type', 'product', 'product_id', '6b000000-0000-0000-0000-00000000000b', 'quantity', 1)))) as r;
reset role;
select r ->> 'order_id' as o3 from t3 \gset
update public.orders set status = 'confirmed', payment_status = 'verified', payment_verified_at = now() where id = :'o3'::uuid;
update public.order_shop_parts set accept_due_at = now() - interval '1 minute' where order_id = :'o3'::uuid;
update public.website_settings set value = value - 'last_tick_at' where key = 'order_flow';
select pg_temp.login(:c1);
select public.order_flow_tick();
reset role;
update public.website_settings set value = value - 'last_tick_at' where key = 'order_flow';
select public.order_flow_tick();
select pg_temp.ok((select count(*) = 1 and bool_and(payload ->> 'late_shop' = 'Flow Shop B' and payload ->> 'customer_phone' is not null and (payload ->> 'hours')::int = 6)
                     from public.notifications_outbox where event_type = 'ops_shop_overdue' and payload ->> 'order_id' = :'o3'),
  'not accepted in time: one operations alert with shop and customer details');
select pg_temp.login(:customer);
select pg_temp.ok(public.order_flow_tick() = 0, 'customers cannot run the timers');
reset role;

-- ---- Abiye's own store with a Business app user: same flow; office pickup ready once packed
insert into public.partner_staff (profile_id, shop_id) values (:houseuser, private.house_shop_id());
set role service_role;
create temp table t4 as select public.create_order_for_user(:customer, pg_temp.order_payload(gen_random_uuid(), jsonb_build_array(
  jsonb_build_object('type', 'product', 'product_id', :charger, 'quantity', 1)), 'pickup')) as r;
reset role;
select r ->> 'order_id' as o4 from t4 \gset
update public.profiles set on_duty = true, on_duty_since = now() where id = :manager;
update public.orders set status = 'confirmed', payment_status = 'verified', payment_verified_at = now() where id = :'o4'::uuid;
select id as p4 from public.order_shop_parts where order_id = :'o4'::uuid and shop_id = private.house_shop_id() \gset
select pg_temp.ok(:'p4' <> '' and (select commission_etb = 0 from public.order_shop_parts where id = :'p4'::uuid)
                  and (select assigned_to is null from public.orders where id = :'o4'::uuid),
  'own store: its products get a part like any shop (no fee, no office staff assigned)');
select pg_temp.login(:houseuser);
select pg_temp.ok((select count(*) from jsonb_array_elements(public.merchant_parts()) x where x ->> 'id' = :'p4' and (x ->> 'house')::boolean) = 1, 'own store sees it in the Business app');
select public.merchant_part_accept(:'p4'::uuid);
select public.merchant_part_ready(:'p4'::uuid);
reset role;
select pg_temp.ok((select status = 'ready_for_pickup' from public.orders where id = :'o4'::uuid), 'office pickup: packed → ready for the customer');
-- without a store user the office flow stays as before
delete from public.partner_staff where profile_id = :houseuser;
set role service_role;
create temp table t5 as select public.create_order_for_user(:customer, pg_temp.order_payload(gen_random_uuid(), jsonb_build_array(
  jsonb_build_object('type', 'product', 'product_id', :charger, 'quantity', 1)), 'pickup')) as r;
reset role;
select r ->> 'order_id' as o5 from t5 \gset
update public.orders set status = 'confirmed', payment_status = 'verified', payment_verified_at = now() where id = :'o5'::uuid;
select pg_temp.ok(not exists (select 1 from public.order_shop_parts where order_id = :'o5'::uuid) and private.order_has_own_items(:'o5'::uuid),
  'no store user: office flow as before');

-- staff going on duty: a waiting shop-only order (older) does not stop the office order behind it from being given out
set role service_role;
create temp table t6 as select public.create_order_for_user(:customer, pg_temp.order_payload(gen_random_uuid(), jsonb_build_array(
  jsonb_build_object('type', 'product', 'product_id', '6b000000-0000-0000-0000-00000000000a'::uuid, 'quantity', 1)))) as r;
reset role;
select r ->> 'order_id' as o6 from t6 \gset
update public.orders set status = 'confirmed', payment_status = 'verified', payment_verified_at = now() - interval '1 hour' where id = :'o6'::uuid;
update public.orders set assigned_to = null where id = :'o5'::uuid;
insert into auth.users (id, email) values ('aaaaaaaa-0000-0000-0000-0000000000a2', 'desk@test.local');
insert into public.profiles (id, full_name, role_id, on_duty, on_duty_since)
select 'aaaaaaaa-0000-0000-0000-0000000000a2', 'Desk Staff', id, true, now() from public.admin_roles where key = 'staff';
select private.assign_waiting_work();
select pg_temp.ok((select assigned_to is null from public.orders where id = :'o6'::uuid) and (select assigned_to = 'aaaaaaaa-0000-0000-0000-0000000000a2' from public.orders where id = :'o5'::uuid),
  'on duty: shop-only orders are skipped, the office order behind them is given out');

-- ---- permission sets
select pg_temp.ok(exists (select 1 from public.role_permissions rp join public.admin_roles r on r.id = rp.role_id where r.key = 'engineering' and rp.permission_key = 'orders.manage'),
  'Engineering can change orders');
select pg_temp.ok((select array_agg(rp.permission_key order by rp.permission_key) filter (where rp.permission_key like 'orders.%' or rp.permission_key like 'payments.%') = array['orders.view_all']
                     and bool_or(rp.permission_key = 'internal_tickets.create')
                     from public.role_permissions rp join public.admin_roles r on r.id = rp.role_id where r.key = 'operations'),
  'Operations can only view orders (and open tickets, e.g. a refund for Finance)');
-- 0161: Business app order history (finished orders only; Home shows the ones in progress)
select order_number as o1_number from public.orders where id = :'o1'::uuid \gset
select pg_temp.login(:staff);
select pg_temp.ok(not exists (select 1 from jsonb_array_elements(public.business_order_history()) x where x ->> 'order_number' = :'o1_number'),
  '0161: an order in progress is not in the history');
reset role;
update public.order_shop_parts set status = 'collected', collected_at = now() where id = :'pa'::uuid;
select pg_temp.login(:staff);
select pg_temp.ok((select x ->> 'kind' = 'sold' and x ->> 'status' = 'collected' and (x ->> 'payout_etb')::numeric > 0 and (x ->> 'items')::int >= 1 and not x ? 'customer_name'
                     from jsonb_array_elements(public.business_order_history(7)) x where x ->> 'order_number' = :'o1_number'),
  '0161: a collected order is in the shop''s history with its share (no customer details)');
reset role;
select pg_temp.login(:customer);
select pg_temp.throws($$select public.business_order_history()$$, '%', '0161: only shop users see a shop''s history');
reset role;
rollback;
