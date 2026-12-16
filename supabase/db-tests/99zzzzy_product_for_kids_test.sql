-- 0133: products can be "For" Kids; shops set "For" in the Business app (new products and changes wait for approval).
\ir _helpers.sql

-- A selling shop where :staff may edit products.
update public.profiles set role_id = (select id from public.admin_roles where key = 'partner') where id = :staff;
insert into public.partner_shops (id, name, zone_id, address_line, phone, sells, is_pickup) values
  ('5a000000-0000-0000-0000-0000000000e1', 'Shop E', '40000000-0000-0000-0000-000000000001', 'Bole 5', '+251911000005', true, false);
delete from public.partner_staff where profile_id = :staff;
insert into public.partner_staff (profile_id, shop_id, can_manage_products) values (:staff, '5a000000-0000-0000-0000-0000000000e1', true);
select category_id as cat from public.products where id = :charger \gset

select pg_temp.throws($$update public.products set audience = 'babies' where id = (select id from public.products limit 1)$$, '%products_audience_check%', 'unknown "For" refused');
update public.products set audience = 'kids' where id = :charger;
select pg_temp.ok((select audience = 'kids' from public.products where id = :charger), 'a product can be for kids');
update public.products set audience = null where id = :charger;

select pg_temp.login(:staff);
select pg_temp.throws(format($$select public.merchant_create_product('{"name_en":"Kids shoes","price_etb":"500","category_id":"%s","audience":"babies"}', 2)$$, :'cat'),
  'invalid_request%', 'shop: unknown "For" refused');
select public.merchant_create_product(jsonb_build_object('name_en', 'Kids sneakers', 'price_etb', '500', 'category_id', :'cat', 'audience', 'kids'), 4) as pid \gset
select pg_temp.ok((select audience = 'kids' and review_status = 'pending' from public.products where id = :'pid'::uuid), 'shop: new product for kids, waiting for approval');
select pg_temp.ok((select p ->> 'audience' = 'kids' from jsonb_array_elements(public.merchant_products()) p where p ->> 'id' = :'pid'), 'Business app sees "For"');
select public.merchant_create_product(jsonb_build_object('name_en', 'Plain cap', 'price_etb', '90', 'category_id', :'cat', 'audience', ''), 1) as pid2 \gset
select pg_temp.ok((select audience is null from public.products where id = :'pid2'::uuid), 'shop: empty "For" = everyone');
reset role;

select pg_temp.login(:super);
select pg_temp.ok((select n ->> 'audience' = 'kids' from jsonb_array_elements(public.admin_product_approvals() -> 'new') n where n ->> 'id' = :'pid'), 'staff see "For" on the new product');
select public.admin_review_product(:'pid'::uuid, true);
reset role;

-- A change to a live product: "For" waits for approval like the other details.
select pg_temp.login(:staff);
select public.merchant_update_product(:'pid'::uuid, jsonb_build_object('name_en', 'Kids sneakers', 'price_etb', '500', 'category_id', :'cat', 'audience', 'unisex')) as res \gset
select pg_temp.ok(:'res' = 'change_requested' and (select audience = 'kids' from public.products where id = :'pid'::uuid), 'live product: customers keep "kids" until approved');
reset role;
select pg_temp.login(:super);
select id as req from public.product_change_requests where product_id = :'pid'::uuid and status = 'pending' \gset
select pg_temp.ok((select c -> 'current' ->> 'audience' = 'kids' and c -> 'changes' ->> 'audience' = 'unisex'
                     from jsonb_array_elements(public.admin_product_approvals() -> 'changes') c where c ->> 'id' = :'req'), 'staff see the "For" change (current → new)');
select public.admin_review_change(:'req'::uuid, true);
select pg_temp.ok((select audience = 'unisex' from public.products where id = :'pid'::uuid), 'approved: "For" changed');
reset role;

-- A change sent without "For" (before this update) keeps the current value.
insert into public.product_change_requests (product_id, shop_id, changes)
values (:'pid'::uuid, '5a000000-0000-0000-0000-0000000000e1', jsonb_build_object('name_en', 'Kids sneakers v2', 'price_etb', 500, 'category_id', :'cat'));
select id as req2 from public.product_change_requests where product_id = :'pid'::uuid and status = 'pending' \gset
select pg_temp.login(:super);
select public.admin_review_change(:'req2'::uuid, true);
select pg_temp.ok((select audience = 'unisex' and name_en = 'Kids sneakers v2' from public.products where id = :'pid'::uuid), 'old change without "For": the value is kept');
reset role;
