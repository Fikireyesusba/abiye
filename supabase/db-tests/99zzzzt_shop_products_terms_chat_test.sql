-- 0127: staff pick the shop for a new product; Terms & Agreement per app; chat screenshots.
\ir _helpers.sql

-- ---------------------------------------------------------------- staff pick the shop
insert into public.partner_shops (id, name, zone_id, address_line, phone, sells, is_pickup) values
  ('5a000000-0000-0000-0000-0000000000d1', 'Shop D', '40000000-0000-0000-0000-000000000001', 'Bole 4', '+251911000004', true, false);
insert into public.profile_permissions (profile_id, permission_key) values (:staff2, 'products.manage') on conflict do nothing;

select pg_temp.login(:manager);
insert into public.products (slug, sku, name_en, name_am, category_id, price_etb, stock_quantity, status, shop_id, created_by)
select 'shop-d-item', 'D-1', 'Shop D item', 'Shop D item', category_id, 80, 3, 'active', '5a000000-0000-0000-0000-0000000000d1', :manager
  from public.products where id = :perfume;
select pg_temp.ok((select shop_id = '5a000000-0000-0000-0000-0000000000d1' and status = 'active' and review_status = 'approved' from public.products where sku = 'D-1'),
  'manager (Products: manage + approve) creates a live product for a partner shop');
insert into public.product_images (product_id, storage_path, is_primary)
select id, 'products/' || id || '/a.jpg', true from public.products where sku = 'D-1';
select pg_temp.ok((select count(*) from public.product_images i join public.products p on p.id = i.product_id where p.sku = 'D-1') = 1,
  'the creator adds its photos (first 24 hours)');
update public.products set price_etb = 1 where sku = 'D-1';
reset role;
select pg_temp.ok((select price_etb from public.products where sku = 'D-1') = 80, 'after creating it, staff do not edit the shop''s product');

update public.products set created_at = now() - interval '25 hours' where sku = 'D-1';
select pg_temp.login(:manager);
select pg_temp.throws($$insert into public.product_images (product_id, storage_path) select id, 'products/x/b.jpg' from public.products where sku = 'D-1'$$,
  '%row-level security%', 'after 24 hours the creator no longer adds photos');
reset role;

select pg_temp.login(:staff2);
select pg_temp.throws($$insert into public.products (slug, sku, name_en, name_am, category_id, price_etb, stock_quantity, status, shop_id)
  select 'shop-d-2', 'D-2', 'X', 'X', category_id, 5, 1, 'draft', '5a000000-0000-0000-0000-0000000000d1' from public.products where id = '20000000-0000-0000-0000-000000000001'$$,
  '%row-level security%', 'without Products: approve no product for a partner shop');
insert into public.products (slug, sku, name_en, name_am, category_id, price_etb, stock_quantity, status)
select 'abiye-d-3', 'D-3', 'X', 'X', category_id, 5, 1, 'draft' from public.products where id = :perfume;
reset role;
select pg_temp.ok((select shop_id from public.products where sku = 'D-3') = private.house_shop_id(), 'Products: manage alone still adds Abiye shop products');

-- ---------------------------------------------------------------- Terms & Agreement
select pg_temp.login(:customer);
select pg_temp.ok(public.terms_to_accept('customer') is null, 'nothing to accept before the Super Admin publishes');
reset role;
select pg_temp.login(:manager);
select pg_temp.throws($$select public.admin_publish_terms('courier', 'T', '', 'Rules for couriers ...', '', true)$$, 'forbidden%', 'only the Super Admin publishes terms');
reset role;
select pg_temp.login(:super);
select pg_temp.ok(public.admin_publish_terms('customer', 'Terms', '', '## Orders\n\nRule one.', '', true) = 1, 'Super Admin publishes customer terms v1');
reset role;
select pg_temp.login(:customer);
select pg_temp.ok((public.terms_to_accept('customer') ->> 'version')::int = 1, 'customer must accept v1');
select pg_temp.ok(public.terms_to_accept('courier') is null, 'terms are per app');
select pg_temp.throws($$select public.accept_terms('customer', 7)$$, 'invalid_request%', 'only the current version can be accepted');
select public.accept_terms('customer', 1);
select pg_temp.ok(public.terms_to_accept('customer') is null, 'accepted: no longer asked');
reset role;
select pg_temp.login(:super);
select pg_temp.ok(public.admin_publish_terms('customer', 'Terms', '', '## Orders\n\nRule one (typo fixed).', '', false) = 1, 'a correction keeps version 1');
reset role;
select pg_temp.login(:customer);
select pg_temp.ok(public.terms_to_accept('customer') is null, 'a correction does not ask again');
reset role;
select pg_temp.login(:super);
select pg_temp.ok(public.admin_publish_terms('customer', 'Terms', '', '## Orders\n\nRule two.', '', true) = 2, 'new version 2');
select pg_temp.ok((select accepted from public.admin_terms_acceptances() where app = 'customer' and version = 1) = 1, 'acceptances counted per version');
reset role;
select pg_temp.login(:customer);
select pg_temp.ok((public.terms_to_accept('customer') ->> 'version')::int = 2, 'a new version is asked again');
select pg_temp.ok((select count(*) from public.terms_acceptances) = 1, 'people see only their own acceptances');
reset role;
set role anon;
select pg_temp.ok((select count(*) from public.app_terms where app = 'customer') = 2, 'terms are public to read');
reset role;

-- ---------------------------------------------------------------- chat screenshots
select pg_temp.login(:customer);
select (public.customer_create_ticket('app', '', 'Screen broken', 'Here is what I see on the screen') ->> 'ticket_id') as st \gset
select pg_temp.throws(format($$select public.customer_reply_ticket(%L, '', null)$$, :'st'), 'invalid_request%', 'an empty message without a screenshot is refused');
select pg_temp.throws(format($$select public.customer_reply_ticket(%L, '', %L)$$, :'st', :'st' || '/00000000-0000-0000-0000-000000000001.png'),
  'invalid_request%', 'a screenshot the server did not upload is refused');
reset role;
insert into storage.objects (bucket_id, name) values ('ticket-images', :'st' || '/00000000-0000-0000-0000-000000000002.png');
select pg_temp.login(:customer);
select public.customer_reply_ticket(:'st', '', :'st' || '/00000000-0000-0000-0000-000000000002.png');
select pg_temp.ok((select image_path is not null and body = '' from public.support_ticket_messages where ticket_id = :'st' order by id desc limit 1), 'customer sends a screenshot');
select pg_temp.ok(public.customer_ticket_chat(:'st', 0)::text like '%"image": "' || :'st' || '%', 'the chat returns the screenshot');
select pg_temp.throws(format($$select public.customer_reply_ticket(%L, 'again', %L)$$, :'st', :'st' || '/00000000-0000-0000-0000-000000000002.png'),
  'invalid_request%', 'a screenshot is used once');
reset role;
insert into storage.objects (bucket_id, name) values ('ticket-images', :'st' || '/00000000-0000-0000-0000-000000000003.jpg');
select pg_temp.login(:super);
select public.admin_update_ticket(:'st', null, null, false, null, false, :'st' || '/00000000-0000-0000-0000-000000000003.jpg');
select pg_temp.ok((select from_staff and image_path like '%3.jpg' from public.support_ticket_messages where ticket_id = :'st' order by id desc limit 1), 'staff send a screenshot');
reset role;
select pg_temp.ok(not exists (select 1 from public.orphan_ticket_images()), 'no orphan screenshots while the ticket exists');

rollback;
