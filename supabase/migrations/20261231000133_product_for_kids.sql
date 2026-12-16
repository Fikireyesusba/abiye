-- =============================================================================
-- 0133 PRODUCT "FOR": KIDS, AND SHOPS CAN SET IT
-- Products can now be for Women, Men, Unisex (women and men) or Kids. Customers filter the shop by
-- Women / Men / Kids (Women and Men also show Unisex products). Marketplace shops choose it in the
-- Business app; like every other detail of a live product, a change waits for staff approval.
-- Re-runnable.
-- =============================================================================
alter table public.products drop constraint if exists products_audience_check;
alter table public.products add constraint products_audience_check check (audience in ('women', 'men', 'unisex', 'kids'));

-- ---- Business app: the shop's product details now include "For" (optional)
create or replace function private.merchant_product_fields(p jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p ->> 'name_en', ''));
  v_name_am text := coalesce(nullif(btrim(coalesce(p ->> 'name_am', '')), ''), v_name);
  v_price numeric;
  v_sale numeric;
  v_cat uuid;
  v_for text := nullif(btrim(coalesce(p ->> 'audience', '')), '');
begin
  begin
    v_price := (p ->> 'price_etb')::numeric;
    v_sale := nullif(p ->> 'sale_price_etb', '')::numeric;
    v_cat := (p ->> 'category_id')::uuid;
  exception when others then
    perform private.app_error('invalid_request', 'fields');
  end;
  if char_length(v_name) not between 2 and 160 or char_length(v_name_am) > 160
     or char_length(coalesce(p ->> 'description_en', '')) > 5000 or char_length(coalesce(p ->> 'description_am', '')) > 5000
     or char_length(coalesce(p ->> 'brand', '')) > 80
     or v_price is null or v_price <= 0 or v_price > 10000000 or (v_sale is not null and (v_sale <= 0 or v_sale >= v_price))
     or (v_for is not null and v_for not in ('women', 'men', 'unisex', 'kids'))
     or v_cat is null or not exists (select 1 from public.categories c where c.id = v_cat and c.is_active) then
    perform private.app_error('invalid_request', 'fields');
  end if;
  return jsonb_build_object('name_en', v_name, 'name_am', v_name_am,
    'description_en', btrim(coalesce(p ->> 'description_en', '')), 'description_am', btrim(coalesce(p ->> 'description_am', '')),
    'brand', nullif(btrim(coalesce(p ->> 'brand', '')), ''), 'category_id', v_cat,
    'price_etb', round(v_price, 2), 'sale_price_etb', round(v_sale, 2), 'audience', v_for);
end;
$$;

revoke all on function private.merchant_product_fields(jsonb) from public;

create or replace function public.merchant_create_product(p jsonb, p_stock integer)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop uuid := private.product_editor_required();
  f jsonb := private.merchant_product_fields(p);
  v_slug text;
  v_id uuid;
begin
  if p_stock is null or p_stock < 0 or p_stock > 100000 then perform private.app_error('invalid_request', 'stock'); end if;
  v_slug := btrim(left(btrim(regexp_replace(lower(f ->> 'name_en'), '[^a-z0-9]+', '-', 'g'), '-'), 60), '-');
  v_slug := coalesce(nullif(v_slug, ''), 'item') || '-' || substr(md5(gen_random_uuid()::text), 1, 6);
  insert into public.products (slug, sku, name_en, name_am, description_en, description_am, brand, audience, category_id, price_etb, sale_price_etb,
                               stock_quantity, track_inventory, status, shop_id, review_status, submitted_at, created_by, updated_by)
  values (v_slug, 'S-' || upper(substr(md5(gen_random_uuid()::text), 1, 10)), f ->> 'name_en', f ->> 'name_am', f ->> 'description_en',
          f ->> 'description_am', f ->> 'brand', f ->> 'audience', (f ->> 'category_id')::uuid, (f ->> 'price_etb')::numeric, (f ->> 'sale_price_etb')::numeric,
          p_stock, true, 'draft', v_shop, 'pending', now(), auth.uid(), auth.uid())
  returning id into v_id;
  perform private.audit('merchant_product_submitted', 'product', v_id::text, null, null,
    jsonb_build_object('shop_id', v_shop, 'name', f ->> 'name_en', 'price_etb', f ->> 'price_etb'));
  return v_id;
end;
$$;


-- A change that does not mention "For" (sent before this update) keeps the product's current value.
create or replace function public.merchant_update_product(p_id uuid, p jsonb)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop uuid := private.product_editor_required();
  f jsonb := private.merchant_product_fields(p);
  r public.products;
begin
  select * into r from public.products where id = p_id and shop_id = v_shop and status <> 'archived' for update;
  if r.id is null then perform private.app_error('not_found'); end if;
  if r.approved_at is null then
    update public.products set name_en = f ->> 'name_en', name_am = f ->> 'name_am', description_en = f ->> 'description_en',
           description_am = f ->> 'description_am', brand = f ->> 'brand',
           audience = case when p ? 'audience' then f ->> 'audience' else audience end, category_id = (f ->> 'category_id')::uuid,
           price_etb = (f ->> 'price_etb')::numeric, sale_price_etb = (f ->> 'sale_price_etb')::numeric,
           review_status = 'pending', review_note = null, submitted_at = now(), updated_by = auth.uid()
     where id = p_id;
    perform private.audit('merchant_product_submitted', 'product', p_id::text, null, null, jsonb_build_object('shop_id', v_shop, 'resent', true));
    return 'submitted';
  end if;
  insert into public.product_change_requests (product_id, shop_id, changes)
  values (p_id, v_shop, case when p ? 'audience' then f else f - 'audience' end)
  on conflict (product_id) where status = 'pending' do update set changes = excluded.changes, updated_at = now(), submitted_by = auth.uid();
  perform private.audit('merchant_change_submitted', 'product', p_id::text, null, null, jsonb_build_object('shop_id', v_shop));
  return 'change_requested';
end;
$$;


create or replace function public.admin_review_change(p_id uuid, p_approve boolean, p_note text default null)
returns text[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  r public.product_change_requests;
  f jsonb;
  v_paths text[] := '{}';
begin
  perform private.require_permission('products.approve');
  select * into r from public.product_change_requests where id = p_id for update;
  if r.id is null then perform private.app_error('not_found'); end if;
  if r.status <> 'pending' then perform private.app_error('invalid_transition'); end if;
  if p_approve then
    if r.changes <> '{}'::jsonb then
      f := private.merchant_product_fields(r.changes);
      update public.products set name_en = f ->> 'name_en', name_am = f ->> 'name_am', description_en = f ->> 'description_en',
             description_am = f ->> 'description_am', brand = f ->> 'brand',
             audience = case when r.changes ? 'audience' then f ->> 'audience' else audience end, category_id = (f ->> 'category_id')::uuid,
             price_etb = (f ->> 'price_etb')::numeric, sale_price_etb = (f ->> 'sale_price_etb')::numeric, reviewed_by = auth.uid()
       where id = r.product_id;
    end if;
    update public.product_images set approved = true where product_id = r.product_id and not approved;
  else
    if v_note is null or char_length(v_note) < 3 or char_length(v_note) > 500 then perform private.app_error('invalid_request', 'reason'); end if;
    with d as (delete from public.product_images where product_id = r.product_id and not approved returning storage_path)
    select coalesce(array_agg(storage_path), '{}') into v_paths from d;
    if not exists (select 1 from public.product_images where product_id = r.product_id and is_primary) then
      update public.product_images set is_primary = true
       where id = (select id from public.product_images where product_id = r.product_id order by sort_order limit 1);
    end if;
  end if;
  update public.product_change_requests set status = case when p_approve then 'approved' else 'rejected' end, review_note = v_note,
         reviewed_by = auth.uid(), reviewed_at = now() where id = p_id;
  perform private.audit(case when p_approve then 'product_change_approved' else 'product_change_rejected' end, 'product', r.product_id::text,
    null, null, jsonb_build_object('shop_id', r.shop_id, 'reason', v_note));
  return v_paths;
end;
$$;


create or replace function public.merchant_products()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_shop uuid := private.selling_shop_required();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', p.id, 'sku', p.sku, 'slug', p.slug, 'name_en', p.name_en, 'name_am', p.name_am, 'description_en', p.description_en,
      'description_am', p.description_am, 'brand', p.brand, 'audience', p.audience, 'category_id', p.category_id, 'category', c.name_en,
      'price_etb', p.price_etb, 'sale_price_etb', p.sale_price_etb, 'stock_quantity', p.stock_quantity, 'status', p.status,
      'review_status', p.review_status, 'review_note', p.review_note, 'submitted_at', p.submitted_at, 'approved_at', p.approved_at,
      'change', (select jsonb_build_object('changes', r.changes, 'created_at', r.created_at) from public.product_change_requests r
                  where r.product_id = p.id and r.status = 'pending'),
      'last_rejected_change', (select jsonb_build_object('note', r.review_note, 'at', r.reviewed_at) from public.product_change_requests r
                  where r.product_id = p.id and r.status = 'rejected' order by r.reviewed_at desc nulls last limit 1),
      'images', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'path', i.storage_path, 'is_primary', i.is_primary, 'approved', i.approved)
                                           order by i.sort_order) from public.product_images i where i.product_id = p.id), '[]'::jsonb))
      order by p.created_at desc)
    from public.products p join public.categories c on c.id = p.category_id
    where p.shop_id = v_shop and p.status <> 'archived'), '[]'::jsonb);
end;
$$;


create or replace function public.admin_product_approvals()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_permission('products.approve');
  return jsonb_build_object(
    'new', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'shop', s.name, 'shop_id', s.id, 'name_en', p.name_en, 'name_am', p.name_am,
               'description_en', p.description_en, 'description_am', p.description_am, 'brand', p.brand, 'audience', p.audience, 'category', c.name_en,
               'price_etb', p.price_etb, 'sale_price_etb', p.sale_price_etb, 'stock_quantity', p.stock_quantity, 'submitted_at', p.submitted_at,
               'images', coalesce((select jsonb_agg(i.storage_path order by i.sort_order) from public.product_images i where i.product_id = p.id), '[]'::jsonb))
             order by p.submitted_at)
        from public.products p join public.partner_shops s on s.id = p.shop_id join public.categories c on c.id = p.category_id
       where p.review_status = 'pending' and p.status <> 'archived'), '[]'::jsonb),
    'changes', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'product_id', p.id, 'slug', p.slug, 'shop', s.name, 'created_at', r.updated_at,
               'current', jsonb_build_object('name_en', p.name_en, 'name_am', p.name_am, 'description_en', p.description_en,
                    'description_am', p.description_am, 'brand', p.brand, 'audience', p.audience, 'category_id', p.category_id, 'category', c.name_en,
                    'price_etb', p.price_etb, 'sale_price_etb', p.sale_price_etb),
               'changes', r.changes || case when r.changes ? 'category_id'
                    then jsonb_build_object('category', (select name_en from public.categories where id = (r.changes ->> 'category_id')::uuid)) else '{}'::jsonb end,
               'new_images', coalesce((select jsonb_agg(i.storage_path order by i.sort_order) from public.product_images i
                                        where i.product_id = p.id and not i.approved), '[]'::jsonb))
             order by r.updated_at)
        from public.product_change_requests r join public.products p on p.id = r.product_id
        join public.partner_shops s on s.id = r.shop_id join public.categories c on c.id = p.category_id
       where r.status = 'pending'), '[]'::jsonb));
end;
$$;


revoke all on function public.merchant_create_product(jsonb, integer) from public, anon;
revoke all on function public.merchant_update_product(uuid, jsonb) from public, anon;
revoke all on function public.admin_review_change(uuid, boolean, text) from public, anon;
revoke all on function public.merchant_products() from public, anon;
revoke all on function public.admin_product_approvals() from public, anon;
grant execute on function public.merchant_create_product(jsonb, integer) to authenticated;
grant execute on function public.merchant_update_product(uuid, jsonb) to authenticated;
grant execute on function public.admin_review_change(uuid, boolean, text) to authenticated;
grant execute on function public.merchant_products() to authenticated;
grant execute on function public.admin_product_approvals() to authenticated;
