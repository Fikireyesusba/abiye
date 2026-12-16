-- 0126: staff ("Products: manage") add, edit, archive and delete only Abiye's own products (the house shop).
--   Partner shops change their own products in the Abiye Business app and staff approve the changes
--   (Product approvals). Who has the permission stays the same.
--   * products / product_images admin write policies require a house-shop product.
--   * Product photo files: staff upload / replace / delete only under products/… (shops upload under shops/<shop>/…).
--   * admin_adjust_stock: only house-shop products (error product_house_only).
-- Re-runnable.

drop policy if exists products_admin_insert on public.products;
create policy products_admin_insert on public.products for insert to authenticated
  with check ((select private.has_permission('products.manage')) and shop_id = (select private.house_shop_id()));

drop policy if exists products_admin_update on public.products;
create policy products_admin_update on public.products for update to authenticated
  using ((select private.has_permission('products.manage')) and shop_id = (select private.house_shop_id()))
  with check ((select private.has_permission('products.manage')) and shop_id = (select private.house_shop_id()));

drop policy if exists products_admin_delete on public.products;
create policy products_admin_delete on public.products for delete to authenticated
  using ((select private.has_permission('products.manage')) and shop_id = (select private.house_shop_id()));

drop policy if exists product_images_admin_write on public.product_images;
create policy product_images_admin_write on public.product_images for all to authenticated
  using ((select private.has_permission('products.manage'))
         and exists (select 1 from public.products p where p.id = product_images.product_id and p.shop_id = (select private.house_shop_id())))
  with check ((select private.has_permission('products.manage'))
         and exists (select 1 from public.products p where p.id = product_images.product_id and p.shop_id = (select private.house_shop_id())));

drop policy if exists "product images: admin write" on storage.objects;
create policy "product images: admin write" on storage.objects for insert to authenticated
  with check (bucket_id = 'product-images' and (select private.has_permission('products.manage')) and name like 'products/%');
drop policy if exists "product images: admin update" on storage.objects;
create policy "product images: admin update" on storage.objects for update to authenticated
  using (bucket_id = 'product-images' and (select private.has_permission('products.manage')) and name like 'products/%');
drop policy if exists "product images: admin delete" on storage.objects;
create policy "product images: admin delete" on storage.objects for delete to authenticated
  using (bucket_id = 'product-images' and (select private.has_permission('products.manage')) and name like 'products/%');

-- Stock changes by staff: Abiye's own products only (shops keep their own stock in the Business app).
do $$
declare
  v_def text;
  v_old text := '  update public.products set stock_quantity = stock_quantity + p_change, updated_by = (select auth.uid())';
  v_new text := '  if exists (select 1 from public.products where id = p_product_id and shop_id is distinct from private.house_shop_id()) then
    perform private.app_error(''product_house_only'');
  end if;
  update public.products set stock_quantity = stock_quantity + p_change, updated_by = (select auth.uid())';
begin
  v_def := pg_get_functiondef('public.admin_adjust_stock(uuid,integer,public.inventory_reason,text)'::regprocedure);
  if position('product_house_only' in v_def) = 0 then
    if position(v_old in v_def) = 0 then raise exception '0126: text not found in admin_adjust_stock'; end if;
    execute replace(v_def, v_old, v_new);
  end if;
end;
$$;
