-- 0100: marketplace phase 1 — shops add products, staff approve; changes / photos wait; nothing sells until switched on.
\ir _helpers.sql
-- 0101 switches selling on; this file checks the "off" behaviour first.
update public.website_settings set value = value || '{"selling": false}' where key = 'marketplace';
update public.profiles set role_id = (select id from public.admin_roles where key = 'partner') where id = :staff;
update public.profiles set role_id = (select id from public.admin_roles where key = 'partner') where id = :staff2;

select pg_temp.login(:super);
select public.admin_save_partner_shop(null, '{"name":"Bole Gadgets","zone_id":"40000000-0000-0000-0000-000000000001","address_line":"Bole road, shop 4","phone":"+251911000111"}') as shop \gset
select public.admin_save_partner_shop(null, '{"name":"Piassa Pickup","zone_id":"40000000-0000-0000-0000-000000000001","address_line":"Piassa","phone":"+251911000222"}') as shop2 \gset
select public.admin_set_partner_staff(:staff, :'shop'::uuid);
select public.admin_set_partner_staff(:staff2, :'shop2'::uuid);
reset role;
-- 0113: adding products needs the owner or product rights given by Abiye
update public.partner_staff set can_manage_products = true where profile_id in (:staff, :staff2);
select category_id as cat from public.products where id = :charger \gset

-- not a seller yet
select pg_temp.login(:staff);
select pg_temp.throws(format($$select public.merchant_create_product('{"name_en":"Phone case","price_etb":"300","category_id":"%s"}', 5)$$, :'cat'),
  'forbidden%', 'a shop that does not sell cannot add products');
reset role;
select pg_temp.login(:staff);
select pg_temp.throws($$select public.admin_set_shop_marketplace((select private.my_partner_shop()), true, false, 12)$$, 'forbidden%', 'shop staff cannot make their shop a seller');
reset role;
select pg_temp.login(:super);
select public.admin_set_shop_marketplace(:'shop'::uuid, true, false, 12);
select pg_temp.throws($$select public.admin_set_default_commission(120)$$, 'invalid_request%', 'commission over 100% refused');
select public.admin_set_default_commission(8);
reset role;
set role anon;
select pg_temp.ok(not exists (select 1 from public.public_partner_shops() where id = :'shop'::uuid)
                  and exists (select 1 from public.public_partner_shops() where id = :'shop2'::uuid), 'a seller that is not a pickup point is not offered at checkout');
reset role;

-- the shop adds a product → pending, hidden
select pg_temp.login(:staff);
select pg_temp.ok((select (m ->> 'sells')::boolean and (m ->> 'commission_pct')::numeric = 12 and not (m ->> 'selling_live')::boolean from (select public.partner_me() m) x),
  'Business app knows the shop sells, its 12% commission, and that selling is not live yet');
select pg_temp.throws(format($$select public.merchant_create_product('{"name_en":"X","price_etb":"0","category_id":"%s"}', 1)$$, :'cat'), 'invalid_request%', 'bad product refused');
select public.merchant_create_product(jsonb_build_object('name_en', 'Leather phone case', 'description_en', 'Fits most phones', 'price_etb', '300',
  'category_id', :'cat'), 7) as pid \gset
select pg_temp.ok((select status = 'draft' and review_status = 'pending' and shop_id = :'shop'::uuid and stock_quantity = 7 and slug like 'leather-phone-case-%'
                     from public.products where id = :'pid'::uuid), 'new product: draft, pending approval, stock 7');
update public.products set status = 'active' where id = :'pid'::uuid;
reset role;
select pg_temp.ok((select status = 'draft' from public.products where id = :'pid'::uuid), 'the shop cannot switch its product on itself');
select pg_temp.login(:staff);
select pg_temp.throws(format($$select public.merchant_set_product_state(%L, 'listed')$$, :'pid'), 'invalid_request%', 'cannot list before approval');
select public.merchant_add_image(:'pid'::uuid, 'shops/' || :'shop' || '/' || :'pid' || '/11111111-1111-1111-1111-111111111111.jpg') as img1 \gset
select pg_temp.throws(format($$select public.merchant_add_image(%L, 'shops/%s/%s/x.jpg')$$, :'pid', :'shop2', :'pid'), 'invalid_request%', 'photo path must be in the shop''s own folder');
select pg_temp.ok(jsonb_array_length(public.merchant_products()) = 1, 'the shop sees its product');
reset role;
select pg_temp.login(:staff2);
select pg_temp.ok((select count(*) from public.products where id = :'pid'::uuid) = 0, 'another shop does not see it');
reset role;
set role anon;
select pg_temp.ok((select count(*) from public.products where id = :'pid'::uuid) = 0, 'the store does not show a pending product');
reset role;

-- staff review: reject needs a reason; the shop edits and resends; approve → live
select pg_temp.login(:staff2);
select pg_temp.throws($$select public.admin_product_approvals()$$, 'forbidden%', 'shop staff cannot open the approval list');
reset role;
select pg_temp.login(:super);
select pg_temp.ok(jsonb_array_length(public.admin_product_approvals() -> 'new') = 1 and public.admin_product_approval_count() = 1, 'approval list: 1 new product');
select pg_temp.throws(format($$select public.admin_review_product(%L, false, '')$$, :'pid'), 'invalid_request%', 'reject needs a reason');
select public.admin_review_product(:'pid'::uuid, false, 'Please add a real photo');
reset role;
select pg_temp.login(:staff);
select pg_temp.ok((select x ->> 'review_status' = 'rejected' and x ->> 'review_note' = 'Please add a real photo' from (select public.merchant_products() -> 0 x) y), 'the shop sees why');
select public.merchant_update_product(:'pid'::uuid, jsonb_build_object('name_en', 'Leather phone case', 'price_etb', '320', 'category_id', :'cat')) as res \gset
select pg_temp.ok(:'res' = 'submitted' and (select review_status = 'pending' and price_etb = 320 from public.products where id = :'pid'::uuid), 'edited before approval: changed directly and sent again');
reset role;
select pg_temp.login(:super);
select public.admin_review_product(:'pid'::uuid, true);
reset role;
select pg_temp.ok((select status = 'active' and review_status = 'approved' and approved_at is not null from public.products where id = :'pid'::uuid)
                  and (select approved from public.product_images where id = :'img1'::uuid), 'approved: live with its photo');
set role anon;
select pg_temp.ok((select count(*) from public.products where id = :'pid'::uuid) = 0, 'still hidden from the store while selling is off');
reset role;
set role service_role;
select pg_temp.throws(format($$select public.create_order_for_user(%L, pg_temp.order_payload(gen_random_uuid(), jsonb_build_array(jsonb_build_object('type','product','product_id',%L,'quantity',1))))$$, :customer, :'pid'),
  '%product_unavailable%', 'cannot be ordered while selling is off');
reset role;
update public.website_settings set value = value || '{"selling": true}' where key = 'marketplace';
set role anon;
select pg_temp.ok((select count(*) from public.products where id = :'pid'::uuid) = 1 and (select count(*) from public.product_images where id = :'img1'::uuid) = 1,
  'selling on: the store shows the product and its photo');
reset role;

-- live product: a change waits, the live version stays; a new photo waits too
select pg_temp.login(:staff);
select public.merchant_update_product(:'pid'::uuid, jsonb_build_object('name_en', 'Premium leather case', 'price_etb', '250', 'category_id', :'cat')) as res2 \gset
select public.merchant_add_image(:'pid'::uuid, 'shops/' || :'shop' || '/' || :'pid' || '/22222222-2222-2222-2222-222222222222.png') as img2 \gset
select public.merchant_set_stock(:'pid'::uuid, 3);
reset role;
select pg_temp.ok(:'res2' = 'change_requested' and (select name_en = 'Leather phone case' and price_etb = 320 and stock_quantity = 3 from public.products where id = :'pid'::uuid),
  'live product: name / price wait for approval, stock changes at once');
select pg_temp.ok((select count(*) from public.product_change_requests where product_id = :'pid'::uuid and status = 'pending') = 1, 'one open change (text + photo together)');
set role anon;
select pg_temp.ok((select count(*) from public.product_images where id = :'img2'::uuid) = 0, 'the store does not show the new photo yet');
reset role;
select pg_temp.login(:super);
select id as req from public.product_change_requests where product_id = :'pid'::uuid and status = 'pending' \gset
select pg_temp.ok((select x -> 'current' ->> 'name_en' = 'Leather phone case' and x -> 'changes' ->> 'name_en' = 'Premium leather case'
                          and jsonb_array_length(x -> 'new_images') = 1 from (select public.admin_product_approvals() -> 'changes' -> 0 x) y), 'approval list shows current vs new + the new photo');
select public.admin_review_change(:'req'::uuid, false, 'Price too low for this item') as gone \gset
reset role;
select pg_temp.ok((select name_en = 'Leather phone case' from public.products where id = :'pid'::uuid) and :'gone' like '%22222222%'
                  and not exists (select 1 from public.product_images where id = :'img2'::uuid), 'rejected: live version kept, new photo removed');
select pg_temp.login(:staff);
select public.merchant_update_product(:'pid'::uuid, jsonb_build_object('name_en', 'Premium leather case', 'price_etb', '350', 'category_id', :'cat'));
reset role;
select pg_temp.login(:super);
select id as req2 from public.product_change_requests where product_id = :'pid'::uuid and status = 'pending' \gset
select public.admin_review_change(:'req2'::uuid, true);
reset role;
select pg_temp.ok((select name_en = 'Premium leather case' and price_etb = 350 from public.products where id = :'pid'::uuid), 'approved change applied');

-- 0164: Abiye takes a live, approved product off the website; the shop sees why and cannot list it again
select pg_temp.login(:staff);
select public.merchant_update_product(:'pid'::uuid, jsonb_build_object('name_en', 'Premium leather case v2', 'price_etb', '360', 'category_id', :'cat'));
select pg_temp.throws(format($$select public.admin_take_down_product(%L, 'Fake brand')$$, :'pid'), 'forbidden%', 'shop staff cannot take products down');
reset role;
select pg_temp.login(:super);
select pg_temp.throws(format($$select public.admin_take_down_product(%L, '')$$, :'pid'), 'invalid_request%', 'take-down needs a reason');
select pg_temp.throws(format($$select public.admin_take_down_product(%L, 'House product')$$, :charger), 'not_found%', 'own-store products are not taken down this way');
select public.admin_take_down_product(:'pid'::uuid, 'Counterfeit brand reported');
select pg_temp.ok((select (x ->> 'taken_down_at') is not null and (x ->> 'sold')::int >= 0 from jsonb_array_elements(public.admin_shop_products(:'shop'::uuid)) x where x ->> 'id' = :'pid'),
  'admin shop products list shows it removed');
reset role;
select pg_temp.ok((select status = 'draft' and review_status = 'rejected' and review_note = 'Removed by Abiye: Counterfeit brand reported' from public.products where id = :'pid'::uuid)
  and not exists (select 1 from public.product_change_requests where product_id = :'pid'::uuid and status = 'pending'), 'taken down: hidden, reason recorded, waiting change closed');
set role anon;
select pg_temp.ok((select count(*) from public.products where id = :'pid'::uuid) = 0, 'taken down: gone from the website');
reset role;
select pg_temp.login(:staff);
select pg_temp.ok((select (x ->> 'taken_down')::boolean from (select public.merchant_products() -> 0 x) y), 'the shop sees "removed by Abiye"');
select pg_temp.throws(format($$select public.merchant_set_product_state(%L, 'listed')$$, :'pid'), 'invalid_request%', 'the shop cannot list it again by itself');
reset role;
select pg_temp.login(:super);
select pg_temp.throws(format($$select public.admin_take_down_product(%L, 'Again')$$, :'pid'), 'invalid_transition%', 'already removed');
select public.admin_restore_product(:'pid'::uuid);
reset role;
select pg_temp.ok((select status = 'active' and review_status = 'approved' and taken_down_at is null from public.products where id = :'pid'::uuid), 'put back: live again');
select pg_temp.ok(exists (select 1 from public.audit_logs where action = 'product_taken_down' and entity_id = :'pid')
  and exists (select 1 from public.audit_logs where action = 'product_restored' and entity_id = :'pid'), 'take-down and put-back are in the activity log');
select pg_temp.login(:staff);
select pg_temp.throws(format($$select public.admin_shop_products(%L)$$, :'shop'), 'forbidden%', 'shop staff cannot read the admin shop list');
reset role;

-- hide / remove; audit
select pg_temp.login(:staff);
select public.merchant_set_product_state(:'pid'::uuid, 'hidden');
reset role;
select pg_temp.ok((select status = 'draft' from public.products where id = :'pid'::uuid), 'shop can hide its product');
select pg_temp.login(:staff);
select public.merchant_set_product_state(:'pid'::uuid, 'listed');
select pg_temp.throws(format($$select public.merchant_remove_image(%L)$$, :'img1'), 'invalid_request%', 'cannot remove the last photo of a live product');
select public.merchant_set_product_state(:'pid'::uuid, 'removed');
reset role;
select pg_temp.ok((select status = 'archived' from public.products where id = :'pid'::uuid), 'remove = archived (kept for past orders)');
select pg_temp.ok((select count(*) from public.audit_logs where entity_id = :'pid' and action in ('merchant_product_submitted', 'product_rejected', 'product_approved',
                     'merchant_change_submitted', 'product_change_rejected', 'product_change_approved')) >= 6, 'every step is in the activity log');
select pg_temp.ok(exists (select 1 from public.role_permissions rp join public.admin_roles r on r.id = rp.role_id where r.key = 'super_admin' and rp.permission_key = 'products.approve'),
  'Super Admin can approve products');
select pg_temp.ok((select relrowsecurity from pg_class where oid = 'public.product_change_requests'::regclass), 'change requests: RLS on');

rollback;
