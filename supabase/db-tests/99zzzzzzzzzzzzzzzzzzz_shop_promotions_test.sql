-- 0148: shop promotions — a shop owner's code waits for Abiye's approval and comes off the shop's share.
\ir _helpers.sql
alter table public.notifications_outbox disable trigger notifications_outbox_customer_email_filter;
update public.profiles set role_id = (select id from public.admin_roles where key = 'partner') where id = :staff;
insert into public.profiles (id, full_name, role_id) select :outsider, 'Shop A Agent', id from public.admin_roles where key = 'partner';
update public.website_settings set value = value || '{"selling": true}' where key = 'marketplace';
update public.website_settings set value = value || '{"delivery_discounts": [], "free_delivery_threshold_etb": null}' where key = 'delivery';

insert into public.partner_shops (id, name, zone_id, address_line, phone, sells, is_pickup, commission_pct) values
  ('5e000000-0000-0000-0000-00000000000a', 'Promo Shop A', '40000000-0000-0000-0000-000000000001', 'Bole 1', '+251911000011', true, false, 10),
  ('5e000000-0000-0000-0000-00000000000b', 'Promo Shop B', '40000000-0000-0000-0000-000000000001', 'Piassa 2', '+251911000012', true, false, 10);
insert into public.partner_staff (profile_id, shop_id, is_owner) values (:staff, '5e000000-0000-0000-0000-00000000000a', true), (:outsider, '5e000000-0000-0000-0000-00000000000a', false);
insert into public.products (id, slug, sku, name_en, name_am, category_id, price_etb, stock_quantity, status, shop_id, review_status, approved_at)
select '5f000000-0000-0000-0000-00000000000a', 'promo-a', 'PR-A1', 'Lamp A', 'Lamp A', category_id, 1000, 50, 'active', '5e000000-0000-0000-0000-00000000000a', 'approved', now() from public.products where id = :charger;
insert into public.products (id, slug, sku, name_en, name_am, category_id, price_etb, stock_quantity, status, shop_id, review_status, approved_at)
select '5f000000-0000-0000-0000-00000000000b', 'promo-b', 'PR-B1', 'Mug B', 'Mug B', category_id, 500, 50, 'active', '5e000000-0000-0000-0000-00000000000b', 'approved', now() from public.products where id = :charger;

-- old argument order → the function's named arguments
create function pg_temp.msave(p_id uuid, p_title text, p_code text, p_type text, p_value numeric, p_product uuid,
  p_min numeric, p_starts timestamptz, p_ends timestamptz, p_max integer) returns uuid language sql as $$
  select public.merchant_save_promotion(p_title => p_title, p_code => p_code, p_type => p_type, p_value => p_value, p_ends => p_ends,
    p_id => p_id, p_product => p_product, p_min => p_min, p_starts => p_starts, p_max => p_max)
$$;
create function pg_temp.with_code(p_items jsonb, p_code text) returns jsonb language sql as $$
  select pg_temp.order_payload(gen_random_uuid(), p_items) || jsonb_build_object('promotion_code', p_code)
$$;

-- ---- shop side
select pg_temp.login(:outsider);
select pg_temp.throws($$select pg_temp.msave(null, 'Agent sale', 'AGENT10', 'percent', 10, null, 0, null, now() + interval '10 days', null)$$,
  '%forbidden%', 'an agent cannot create promotions (owner only)');
reset role;

select pg_temp.login(:staff);
select pg_temp.throws($$select pg_temp.msave(null, 'Too much', 'BIG95', 'percent', 95, null, 0, null, now() + interval '10 days', null)$$,
  '%invalid_request%', 'at most 90% off');
select pg_temp.throws($$select pg_temp.msave(null, 'No end', 'NOEND1', 'percent', 10, null, 0, null, null, null)$$,
  '%invalid_request%', 'an end date is required');
select pg_temp.throws($$select pg_temp.msave(null, 'Bad code', 'a b', 'percent', 10, null, 0, null, now() + interval '10 days', null)$$,
  '%invalid_promo_code%', 'the code must be letters, digits, - or _');
select pg_temp.throws(format($$select pg_temp.msave(null, 'Other shop', 'OTHER1', 'percent', 10, %L, 0, null, now() + interval '10 days', null)$$,
  '5f000000-0000-0000-0000-00000000000b'), '%not_found%', 'only the shop''s own products');
select pg_temp.msave(null, 'Lamp week', 'lampweek', 'percent', 20, null, 0, null, now() + interval '10 days', null) as pid \gset
select pg_temp.throws($$select pg_temp.msave(null, 'Same code', 'LAMPWEEK', 'fixed', 50, null, 0, null, now() + interval '10 days', null)$$,
  '%promo_code_taken%', 'a code already in use is refused (any letter case)');
select pg_temp.ok((select p ->> 'status' = 'pending' and p ->> 'code' = 'LAMPWEEK' from jsonb_array_elements(public.merchant_promotions()) p where p ->> 'id' = :'pid'),
  'the new code waits for approval (stored in capitals)');
select pg_temp.throws($$select public.admin_shop_promotions()$$, '%forbidden%', 'a shop cannot read every shop''s promotions');
select pg_temp.throws(format($$select public.admin_review_shop_promotion(%L, true, null)$$, :'pid'), '%forbidden%', 'a shop cannot approve its own code');
reset role;

-- not approved: the code does not work
set role service_role;
select pg_temp.throws($$select public.create_order_for_user('cccccccc-0000-0000-0000-000000000001', pg_temp.with_code(
  '[{"type":"product","product_id":"5f000000-0000-0000-0000-00000000000a","quantity":1}]'::jsonb, 'LAMPWEEK'))$$,
  '%invalid_promo_code%', 'a code waiting for approval does not work at checkout');
reset role;

-- ---- Abiye: reject needs a reason; the shop corrects and sends again; approve
select pg_temp.login(:super);
select pg_temp.ok((select p ->> 'shop' = 'Promo Shop A' and p ->> 'status' = 'pending' and (p ->> 'commission_pct')::numeric = 10
                     from jsonb_array_elements(public.admin_shop_promotions()) p where p ->> 'id' = :'pid'), 'Abiye sees the shop''s code with its shop and commission');
select pg_temp.throws(format($$select public.admin_review_shop_promotion(%L, false, 'no')$$, :'pid'), '%invalid_request%', 'rejecting needs a reason');
select public.admin_review_shop_promotion(:'pid'::uuid, false, 'Please make it 15% at most');
reset role;
select pg_temp.ok((select review_status = 'rejected' and not is_active and review_note = 'Please make it 15% at most' from public.promotions where id = :'pid'::uuid), 'rejected with the reason');
select pg_temp.ok(exists (select 1 from public.audit_logs where action = 'shop_promotion_rejected' and entity_id = :'pid'), 'the rejection is in the activity log');

select pg_temp.login(:staff);
select pg_temp.ok((select p ->> 'status' = 'rejected' and p ->> 'review_note' like 'Please make it%' from jsonb_array_elements(public.merchant_promotions()) p where p ->> 'id' = :'pid'),
  'the shop sees why it was rejected');
select pg_temp.msave(:'pid'::uuid, 'Lamp week', 'LAMPWEEK', 'percent', 15, null, 0, null, now() + interval '10 days', 5);
select pg_temp.ok((select p ->> 'status' = 'pending' and (p ->> 'discount_value')::numeric = 15 and p ->> 'review_note' is null from jsonb_array_elements(public.merchant_promotions()) p where p ->> 'id' = :'pid'),
  'corrected and sent again: waits for approval');
reset role;
select pg_temp.login(:super);
select public.admin_review_shop_promotion(:'pid'::uuid, true, null);
select pg_temp.throws(format($$select public.admin_review_shop_promotion(%L, true, null)$$, :'pid'), '%invalid_request%', 'cannot be reviewed twice');
reset role;
select pg_temp.ok((select review_status = 'approved' and is_active and reviewed_by = :super from public.promotions where id = :'pid'::uuid), 'approved: live');

select pg_temp.login(:staff);
select pg_temp.throws(format($$select pg_temp.msave(%L, 'Lamp week', 'LAMPWEEK', 'percent', 50, null, 0, null, now() + interval '10 days', null)$$, :'pid'),
  '%promo_locked%', 'an approved code cannot be changed by the shop');
reset role;

-- ---- checkout: only the shop's products; the discount comes off the shop's share
set role service_role;
select pg_temp.throws($$select public.create_order_for_user('cccccccc-0000-0000-0000-000000000001', pg_temp.with_code(
  '[{"type":"product","product_id":"5f000000-0000-0000-0000-00000000000b","quantity":1}]'::jsonb, 'LAMPWEEK'))$$,
  '%promo_not_applicable%', 'the code does not work on another shop''s products');
create temp table t_o as select public.create_order_for_user(:customer, pg_temp.with_code(
  '[{"type":"product","product_id":"5f000000-0000-0000-0000-00000000000a","quantity":2},{"type":"product","product_id":"5f000000-0000-0000-0000-00000000000b","quantity":1}]'::jsonb,
  'lampweek')) as r;
reset role;
select r ->> 'order_id' as oid from t_o \gset
-- Lamps 2 × 1000 = 2000, 15% = 300 off (only the lamps; not the mug)
select pg_temp.ok((select discount_etb = 300 and subtotal_etb = 2500 from public.orders where id = :'oid'::uuid), 'discount on the shop''s items only (15% of 2000 = 300)');
select pg_temp.ok((select discount_etb = 300 and subtotal_etb = 2000 and commission_etb = 170 and payout_etb = 1530
                     from public.order_shop_parts where order_id = :'oid'::uuid and shop_id = '5e000000-0000-0000-0000-00000000000a'),
  'Shop A pays its discount: commission 10% of 1700 = 170, share 1530');
select pg_temp.ok((select discount_etb = 0 and commission_etb = 50 and payout_etb = 450
                     from public.order_shop_parts where order_id = :'oid'::uuid and shop_id = '5e000000-0000-0000-0000-00000000000b'),
  'Shop B is not affected');

-- Abiye's own promotion: paid by Abiye, the shops' shares stay whole
insert into public.promotions (title_en, title_am, code, discount_type, discount_value) values ('Abiye 100', 'Abiye 100', 'ABIYE100', 'fixed', 100);
set role service_role;
create temp table t_o2 as select public.create_order_for_user(:customer2, pg_temp.with_code(
  '[{"type":"product","product_id":"5f000000-0000-0000-0000-00000000000a","quantity":1}]'::jsonb, 'ABIYE100')) as r;
reset role;
select r ->> 'order_id' as oid2 from t_o2 \gset
select pg_temp.ok((select discount_etb = 0 and payout_etb = 900 from public.order_shop_parts where order_id = :'oid2'::uuid), 'Abiye''s own code: the shop''s share stays 900');

-- the shop sees uses once paid; ends the code
update public.orders set status = 'confirmed', payment_status = 'verified', payment_verified_at = now() where id = :'oid'::uuid;
select pg_temp.login(:staff);
select pg_temp.ok((select (p ->> 'used')::int = 1 and (p ->> 'discount_total_etb')::numeric = 300 and p ->> 'status' = 'live'
                     from jsonb_array_elements(public.merchant_promotions()) p where p ->> 'id' = :'pid'), 'the shop sees 1 use and 300 ETB given');
select pg_temp.ok(public.merchant_end_promotion(:'pid'::uuid) = 'ended', 'the shop ends its code');
reset role;
select pg_temp.ok((select not is_active and ends_at <= now() from public.promotions where id = :'pid'::uuid), 'ended: switched off');
set role service_role;
select pg_temp.throws($$select public.create_order_for_user('cccccccc-0000-0000-0000-000000000002', pg_temp.with_code(
  '[{"type":"product","product_id":"5f000000-0000-0000-0000-00000000000a","quantity":1}]'::jsonb, 'LAMPWEEK'))$$,
  '%invalid_promo_code%', 'an ended code no longer works');
reset role;

-- withdraw a code that waits (deleted); another shop's code cannot be touched
select pg_temp.login(:staff);
select pg_temp.msave(null, 'Lamp night', 'LAMPNIGHT', 'fixed', 100, '5f000000-0000-0000-0000-00000000000a', 500, null, now() + interval '3 days', null) as pid2 \gset
select pg_temp.ok(public.merchant_end_promotion(:'pid2'::uuid) = 'withdrawn', 'a waiting code is withdrawn');
reset role;
select pg_temp.ok(not exists (select 1 from public.promotions where id = :'pid2'::uuid), 'withdrawn: deleted');
insert into public.promotions (id, title_en, title_am, code, discount_type, discount_value, ends_at, shop_id, review_status, is_active)
values ('5a000000-0000-0000-0000-00000000000b', 'B sale', 'B sale', 'BSALE', 'percent', 5, now() + interval '5 days', '5e000000-0000-0000-0000-00000000000b', 'pending', false);
select pg_temp.login(:staff);
select pg_temp.throws($$select public.merchant_end_promotion('5a000000-0000-0000-0000-00000000000b')$$, '%not_found%', 'another shop''s code cannot be ended');
select pg_temp.ok(not exists (select 1 from jsonb_array_elements(public.merchant_promotions()) p where p ->> 'code' = 'BSALE'), 'a shop lists only its own codes');
reset role;

-- a shop's code is never personal, never on the homepage
select pg_temp.throws($$update public.promotions set show_on_homepage = true where id = '5a000000-0000-0000-0000-00000000000b'$$, '%promotions_shop_shape_check%', 'a shop''s code cannot go on the homepage');
set role anon;
select pg_temp.throws($$select public.merchant_promotions()$$, '%permission denied%', 'not callable without signing in');
reset role;

rollback;
