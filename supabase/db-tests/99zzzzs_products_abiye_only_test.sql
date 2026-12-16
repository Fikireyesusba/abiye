-- 0126: staff ("Products: manage") change only Abiye's own (house shop) products; partner shops change theirs in the Business app.
\ir _helpers.sql

insert into public.partner_shops (id, name, zone_id, address_line, phone, sells, is_pickup) values
  ('5a000000-0000-0000-0000-0000000000c1', 'Shop C', '40000000-0000-0000-0000-000000000001', 'Bole 3', '+251911000003', true, false);
insert into public.products (id, slug, sku, name_en, name_am, category_id, price_etb, stock_quantity, status, shop_id, review_status, approved_at)
select '5b000000-0000-0000-0000-0000000000c1', 'shop-c-case', 'S-C1', 'Case C', 'Case C', category_id, 200, 10, 'active', '5a000000-0000-0000-0000-0000000000c1', 'approved', now()
  from public.products where id = :charger;
insert into public.product_images (id, product_id, storage_path, is_primary, approved)
values ('5c000000-0000-0000-0000-0000000000c1', '5b000000-0000-0000-0000-0000000000c1', 'shops/5a000000-0000-0000-0000-0000000000c1/x.jpg', true, true);

select pg_temp.ok(exists (select 1 from public.profiles pr join public.role_permissions rp on rp.role_id = pr.role_id where pr.id = :manager and rp.permission_key = 'products.manage'), 'manager has Products: manage');

select pg_temp.login(:manager);
-- Abiye's own products: add, edit, archive
update public.products set name_en = 'Abiye edited' where id = :perfume;
insert into public.products (slug, sku, name_en, name_am, category_id, price_etb, stock_quantity, status)
select 'abiye-only-item', 'AO-1', 'Abiye item', 'Abiye item', category_id, 50, 1, 'draft' from public.products where id = :perfume;
-- partner shop product: nothing changes (rows not visible for writing)
update public.products set price_etb = 1, status = 'archived' where id = '5b000000-0000-0000-0000-0000000000c1';
delete from public.products where id = '5b000000-0000-0000-0000-0000000000c1';
update public.product_images set is_primary = false where id = '5c000000-0000-0000-0000-0000000000c1';
delete from public.product_images where id = '5c000000-0000-0000-0000-0000000000c1';
select pg_temp.throws($$insert into public.products (slug, sku, name_en, name_am, category_id, price_etb, stock_quantity, status, shop_id)
  values ('x-c', 'X-C', 'X', 'X', (select category_id from public.products where id = '20000000-0000-0000-0000-000000000001'), 5, 1, 'draft', '5a000000-0000-0000-0000-0000000000c1')$$,
  '%', 'staff cannot add a product to a partner shop');
select pg_temp.throws($$select public.admin_adjust_stock('5b000000-0000-0000-0000-0000000000c1', 5, 'restock')$$, 'product_house_only%', 'staff cannot change a partner shop''s stock');
select pg_temp.ok(public.admin_adjust_stock(:perfume, 1, 'restock') > 0, 'staff change Abiye''s own stock');
reset role;

select pg_temp.ok((select name_en from public.products where id = :perfume) = 'Abiye edited', 'staff edit Abiye''s own product');
select pg_temp.ok((select shop_id from public.products where sku = 'AO-1') = private.house_shop_id(), 'staff add products to the Abiye shop');
select pg_temp.ok((select price_etb = 200 and status = 'active' from public.products where id = '5b000000-0000-0000-0000-0000000000c1'),
  'partner product unchanged (no edit / archive)');
select pg_temp.ok(exists (select 1 from public.products where id = '5b000000-0000-0000-0000-0000000000c1'), 'partner product not deleted');
select pg_temp.ok((select is_primary from public.product_images where id = '5c000000-0000-0000-0000-0000000000c1'), 'partner product image unchanged');

-- staff can still look at partner products, and approvals still work (Product approvals)
select pg_temp.login(:manager);
select pg_temp.ok(exists (select 1 from public.products where id = '5b000000-0000-0000-0000-0000000000c1'), 'staff still see partner products');
reset role;
select pg_temp.ok(exists (select 1 from pg_policies where tablename = 'objects' and policyname = 'product images: admin write' and with_check like '%products/%'),
  'staff upload product photos only under products/ (shops under shops/<shop>/)');

rollback;
