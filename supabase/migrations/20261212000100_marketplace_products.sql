-- =============================================================================
-- 0100 MARKETPLACE (phase 1): shops sell their own products, staff approve them
--   * partner_shops: `sells` (marketplace seller), `is_pickup` (customers can collect orders there — every existing
--     shop stays a pickup point), `commission_pct` (Abiye's share of each sale; empty = the default in settings).
--   * products.shop_id (empty = Abiye's own stock) + review: a shop's new product is "pending" and hidden until staff
--     approve it (then it goes live); rejected needs a reason the shop sees. Changes to a live product (name, text,
--     category, price) wait in product_change_requests; the live version stays until a change is approved.
--     Stock is the shop's own business: it changes at once. New photos wait for approval too.
--   * Selling switch: settings `marketplace.selling` (off until phase 2 — orders split per shop — is live). While off,
--     approved shop products stay hidden from the store and can't be ordered.
--   * New permission `products.approve` (Super Admin and every set that can manage products).
-- =============================================================================

insert into public.admin_permissions (key, description) values
  ('products.approve', 'Approve or reject products, changes and photos sent by marketplace shops')
on conflict (key) do nothing;
insert into public.role_permissions (role_id, permission_key)
select distinct rp.role_id, 'products.approve' from public.role_permissions rp where rp.permission_key = 'products.manage'
on conflict do nothing;
insert into public.role_permissions (role_id, permission_key)
select r.id, 'products.approve' from public.admin_roles r where r.key = 'super_admin'
on conflict do nothing;

insert into public.website_settings (key, value, is_public)
values ('marketplace', '{"selling": false, "commission_pct": 10}', false)
on conflict (key) do nothing;

alter table public.partner_shops
  add column sells          boolean not null default false,
  add column is_pickup      boolean not null default true,
  add column commission_pct numeric(5,2) check (commission_pct between 0 and 100);

alter table public.products
  add column shop_id       uuid references public.partner_shops(id) on delete restrict,
  add column review_status text not null default 'approved' check (review_status in ('pending', 'approved', 'rejected')),
  add column review_note   text check (char_length(review_note) <= 500),
  add column submitted_at  timestamptz,
  add column approved_at   timestamptz,
  add column reviewed_by   uuid references auth.users(id) on delete set null;
create index products_shop_idx on public.products (shop_id, created_at desc) where shop_id is not null;
create index products_review_idx on public.products (submitted_at) where review_status = 'pending';

alter table public.product_images add column approved boolean not null default true;

-- A shop's product is only live once approved (also guards edits made in the admin products page).
create or replace function private.products_review_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.shop_id is not null and new.status = 'active' and new.review_status <> 'approved' then
    perform private.app_error('invalid_request', 'not approved');
  end if;
  return new;
end;
$$;
create trigger products_review_guard before insert or update on public.products
  for each row execute function private.products_review_guard();

create or replace function private.marketplace_selling()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select coalesce((private.setting('marketplace') ->> 'selling')::boolean, false) $$;
revoke all on function private.marketplace_selling() from public;
grant execute on function private.marketplace_selling() to anon, authenticated, service_role;

-- Store: shop products only while selling is switched on; photos only once approved.
drop policy products_public_read on public.products;
create policy products_public_read on public.products for select to anon, authenticated
  using (status = 'active' and (shop_id is null or (select private.marketplace_selling())));
drop policy product_images_public_read on public.product_images;
create policy product_images_public_read on public.product_images for select to anon, authenticated
  using (approved and exists (select 1 from public.products p where p.id = product_id and p.status = 'active'
                                and (p.shop_id is null or (select private.marketplace_selling()))));
grant select (shop_id) on public.products to anon;

-- Nothing from a shop can be ordered until selling is switched on (phase 2).
create or replace function private.order_items_marketplace_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.product_id is not null and not private.marketplace_selling()
     and exists (select 1 from public.products where id = new.product_id and shop_id is not null) then
    perform private.app_error('product_unavailable');
  end if;
  return new;
end;
$$;
create trigger order_items_marketplace_guard before insert on public.order_items
  for each row execute function private.order_items_marketplace_guard();

-- The selling shop of the signed-in Business app user (null when the shop doesn't sell).
create or replace function private.my_selling_shop()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$ select s.id from public.partner_shops s where s.id = private.my_partner_shop() and s.sells $$;
revoke all on function private.my_selling_shop() from public;
grant execute on function private.my_selling_shop() to authenticated;

create or replace function private.selling_shop_required()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v uuid := private.partner_shop_required();
begin
  if not exists (select 1 from public.partner_shops where id = v and sells) then perform private.app_error('forbidden', 'not a seller'); end if;
  return v;
end;
$$;
revoke all on function private.selling_shop_required() from public;

-- Shops see their own products and photos (any status); product staff see shop names.
create policy products_shop_read on public.products for select to authenticated
  using (shop_id is not null and shop_id = (select private.my_selling_shop()));
create policy product_images_shop_read on public.product_images for select to authenticated
  using (exists (select 1 from public.products p where p.id = product_id and p.shop_id is not null and p.shop_id = (select private.my_selling_shop())));
create policy partner_shops_products_read on public.partner_shops for select to authenticated
  using ((select private.has_permission('products.view')));

-- Photos: a shop uploads under shops/<shop id>/<product id>/ only.
create policy "product images: shop write" on storage.objects for insert to authenticated
  with check (bucket_id = 'product-images' and (select private.has_permission('partner.own'))
              and name like 'shops/' || (select private.my_selling_shop())::text || '/%');
create policy "product images: shop delete" on storage.objects for delete to authenticated
  using (bucket_id = 'product-images' and (select private.has_permission('partner.own'))
         and name like 'shops/' || (select private.my_selling_shop())::text || '/%');

-- Changes to a live product waiting for approval (one open request per product).
create table public.product_change_requests (
  id           uuid primary key default gen_random_uuid(),
  product_id   uuid not null references public.products(id) on delete cascade,
  shop_id      uuid not null references public.partner_shops(id) on delete cascade,
  changes      jsonb not null default '{}'::jsonb,
  status       text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  review_note  text check (char_length(review_note) <= 500),
  submitted_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  reviewed_by  uuid references auth.users(id) on delete set null,
  reviewed_at  timestamptz
);
create unique index product_change_requests_open on public.product_change_requests (product_id) where status = 'pending';
create index product_change_requests_shop_idx on public.product_change_requests (shop_id, created_at desc);
alter table public.product_change_requests enable row level security;
revoke all on public.product_change_requests from anon, authenticated;
grant select on public.product_change_requests to authenticated;
create policy product_change_requests_read on public.product_change_requests for select to authenticated
  using (shop_id = (select private.my_selling_shop()) or (select private.has_permission('products.view')));

-- ------------------------------------------------------------ validation shared by create / update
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
     or v_cat is null or not exists (select 1 from public.categories c where c.id = v_cat and c.is_active) then
    perform private.app_error('invalid_request', 'fields');
  end if;
  return jsonb_build_object('name_en', v_name, 'name_am', v_name_am,
    'description_en', btrim(coalesce(p ->> 'description_en', '')), 'description_am', btrim(coalesce(p ->> 'description_am', '')),
    'brand', nullif(btrim(coalesce(p ->> 'brand', '')), ''), 'category_id', v_cat,
    'price_etb', round(v_price, 2), 'sale_price_etb', round(v_sale, 2));
end;
$$;
revoke all on function private.merchant_product_fields(jsonb) from public;

-- ------------------------------------------------------------ Business app: the shop's products
create or replace function public.merchant_create_product(p jsonb, p_stock integer)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop uuid := private.selling_shop_required();
  f jsonb := private.merchant_product_fields(p);
  v_slug text;
  v_id uuid;
begin
  if p_stock is null or p_stock < 0 or p_stock > 100000 then perform private.app_error('invalid_request', 'stock'); end if;
  v_slug := btrim(left(btrim(regexp_replace(lower(f ->> 'name_en'), '[^a-z0-9]+', '-', 'g'), '-'), 60), '-');
  v_slug := coalesce(nullif(v_slug, ''), 'item') || '-' || substr(md5(gen_random_uuid()::text), 1, 6);
  insert into public.products (slug, sku, name_en, name_am, description_en, description_am, brand, category_id, price_etb, sale_price_etb,
                               stock_quantity, track_inventory, status, shop_id, review_status, submitted_at, created_by, updated_by)
  values (v_slug, 'S-' || upper(substr(md5(gen_random_uuid()::text), 1, 10)), f ->> 'name_en', f ->> 'name_am', f ->> 'description_en',
          f ->> 'description_am', f ->> 'brand', (f ->> 'category_id')::uuid, (f ->> 'price_etb')::numeric, (f ->> 'sale_price_etb')::numeric,
          p_stock, true, 'draft', v_shop, 'pending', now(), auth.uid(), auth.uid())
  returning id into v_id;
  perform private.audit('merchant_product_submitted', 'product', v_id::text, null, null,
    jsonb_build_object('shop_id', v_shop, 'name', f ->> 'name_en', 'price_etb', f ->> 'price_etb'));
  return v_id;
end;
$$;

-- Not yet approved: the shop edits it directly (sent for review again). Live: the change waits for approval.
create or replace function public.merchant_update_product(p_id uuid, p jsonb)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop uuid := private.selling_shop_required();
  f jsonb := private.merchant_product_fields(p);
  r public.products;
begin
  select * into r from public.products where id = p_id and shop_id = v_shop and status <> 'archived' for update;
  if r.id is null then perform private.app_error('not_found'); end if;
  if r.approved_at is null then
    update public.products set name_en = f ->> 'name_en', name_am = f ->> 'name_am', description_en = f ->> 'description_en',
           description_am = f ->> 'description_am', brand = f ->> 'brand', category_id = (f ->> 'category_id')::uuid,
           price_etb = (f ->> 'price_etb')::numeric, sale_price_etb = (f ->> 'sale_price_etb')::numeric,
           review_status = 'pending', review_note = null, submitted_at = now(), updated_by = auth.uid()
     where id = p_id;
    perform private.audit('merchant_product_submitted', 'product', p_id::text, null, null, jsonb_build_object('shop_id', v_shop, 'resent', true));
    return 'submitted';
  end if;
  insert into public.product_change_requests (product_id, shop_id, changes)
  values (p_id, v_shop, f)
  on conflict (product_id) where status = 'pending' do update set changes = excluded.changes, updated_at = now(), submitted_by = auth.uid();
  perform private.audit('merchant_change_submitted', 'product', p_id::text, null, null, jsonb_build_object('shop_id', v_shop));
  return 'change_requested';
end;
$$;

-- Stock is the shop's own: changes at once (inventory history keeps who and when).
create or replace function public.merchant_set_stock(p_id uuid, p_quantity integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop uuid := private.selling_shop_required();
  v_old integer;
begin
  if p_quantity is null or p_quantity < 0 or p_quantity > 100000 then perform private.app_error('invalid_request', 'stock'); end if;
  select stock_quantity into v_old from public.products where id = p_id and shop_id = v_shop and status <> 'archived' for update;
  if v_old is null then perform private.app_error('not_found'); end if;
  if v_old = p_quantity then return; end if;
  update public.products set stock_quantity = p_quantity, updated_by = auth.uid() where id = p_id;
  insert into public.inventory_movements (product_id, change, quantity_after, reason, note, actor_id)
  values (p_id, p_quantity - v_old, p_quantity, 'adjustment', 'Shop stock update', auth.uid());
end;
$$;

-- Hide / show an approved product, or remove one (archived; kept for past orders).
create or replace function public.merchant_set_product_state(p_id uuid, p_state text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop uuid := private.selling_shop_required();
  r public.products;
begin
  select * into r from public.products where id = p_id and shop_id = v_shop for update;
  if r.id is null or r.status = 'archived' then perform private.app_error('not_found'); end if;
  if p_state = 'listed' then
    if r.review_status <> 'approved' then perform private.app_error('invalid_request', 'not approved'); end if;
    update public.products set status = 'active', updated_by = auth.uid() where id = p_id;
  elsif p_state = 'hidden' then
    update public.products set status = 'draft', updated_by = auth.uid() where id = p_id;
  elsif p_state = 'removed' then
    update public.products set status = 'archived', updated_by = auth.uid() where id = p_id;
    update public.product_change_requests set status = 'rejected', review_note = 'Removed by the shop', reviewed_at = now()
     where product_id = p_id and status = 'pending';
  else
    perform private.app_error('invalid_request');
  end if;
  perform private.audit('merchant_product_' || p_state, 'product', p_id::text, null, null, jsonb_build_object('shop_id', v_shop));
end;
$$;

-- A photo the server checked (real JPG / PNG / WebP). Waits for approval; the first photo becomes the main one.
create or replace function public.merchant_add_image(p_product uuid, p_path text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop uuid := private.selling_shop_required();
  v_n integer;
  v_id uuid;
begin
  if not exists (select 1 from public.products where id = p_product and shop_id = v_shop and status <> 'archived') then
    perform private.app_error('not_found');
  end if;
  if p_path !~ ('^shops/' || v_shop::text || '/' || p_product::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$') then
    perform private.app_error('invalid_request', 'path');
  end if;
  select count(*) into v_n from public.product_images where product_id = p_product;
  if v_n >= 8 then perform private.app_error('invalid_request', 'too many photos'); end if;
  insert into public.product_images (product_id, storage_path, sort_order, is_primary, approved)
  values (p_product, p_path, v_n, v_n = 0, false)
  returning id into v_id;
  -- A photo for a live product shows up in the approval list as a change.
  if exists (select 1 from public.products where id = p_product and approved_at is not null) then
    insert into public.product_change_requests (product_id, shop_id) values (p_product, v_shop)
    on conflict (product_id) where status = 'pending' do update set updated_at = now();
  end if;
  return v_id;
end;
$$;

-- Remove a photo: not yet approved ones any time; approved ones only while another approved photo stays.
create or replace function public.merchant_remove_image(p_image uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop uuid := private.selling_shop_required();
  i public.product_images;
begin
  select pi.* into i from public.product_images pi join public.products p on p.id = pi.product_id
   where pi.id = p_image and p.shop_id = v_shop for update of pi;
  if i.id is null then perform private.app_error('not_found'); end if;
  if i.approved and exists (select 1 from public.products where id = i.product_id and status = 'active')
     and not exists (select 1 from public.product_images where product_id = i.product_id and approved and id <> i.id) then
    perform private.app_error('invalid_request', 'last photo');
  end if;
  delete from public.product_images where id = p_image;
  if i.is_primary then
    update public.product_images set is_primary = true
     where id = (select id from public.product_images where product_id = i.product_id order by approved desc, sort_order limit 1);
  end if;
  -- A pending "new photos only" change with no new photos left is dropped.
  delete from public.product_change_requests r
   where r.product_id = i.product_id and r.status = 'pending' and r.changes = '{}'::jsonb
     and not exists (select 1 from public.product_images x where x.product_id = i.product_id and not x.approved);
  return i.storage_path;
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
      'id', p.id, 'slug', p.slug, 'name_en', p.name_en, 'name_am', p.name_am, 'description_en', p.description_en,
      'description_am', p.description_am, 'brand', p.brand, 'category_id', p.category_id, 'category', c.name_en,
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

-- ------------------------------------------------------------ Admin: what waits for approval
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
               'description_en', p.description_en, 'description_am', p.description_am, 'brand', p.brand, 'category', c.name_en,
               'price_etb', p.price_etb, 'sale_price_etb', p.sale_price_etb, 'stock_quantity', p.stock_quantity, 'submitted_at', p.submitted_at,
               'images', coalesce((select jsonb_agg(i.storage_path order by i.sort_order) from public.product_images i where i.product_id = p.id), '[]'::jsonb))
             order by p.submitted_at)
        from public.products p join public.partner_shops s on s.id = p.shop_id join public.categories c on c.id = p.category_id
       where p.review_status = 'pending' and p.status <> 'archived'), '[]'::jsonb),
    'changes', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'product_id', p.id, 'slug', p.slug, 'shop', s.name, 'created_at', r.updated_at,
               'current', jsonb_build_object('name_en', p.name_en, 'name_am', p.name_am, 'description_en', p.description_en,
                    'description_am', p.description_am, 'brand', p.brand, 'category_id', p.category_id, 'category', c.name_en,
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

create or replace function public.admin_product_approval_count()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select case when private.has_permission('products.approve') then
    ((select count(*) from public.products where review_status = 'pending' and status <> 'archived')
     + (select count(*) from public.product_change_requests where status = 'pending'))::integer else 0 end
$$;

-- New product: approve (goes live with its photos) or reject with a reason.
create or replace function public.admin_review_product(p_id uuid, p_approve boolean, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  r public.products;
begin
  perform private.require_permission('products.approve');
  select * into r from public.products where id = p_id and shop_id is not null for update;
  if r.id is null then perform private.app_error('not_found'); end if;
  if r.review_status <> 'pending' then perform private.app_error('invalid_transition'); end if;
  if p_approve then
    update public.product_images set approved = true where product_id = p_id;
    update public.products set review_status = 'approved', review_note = null, approved_at = coalesce(approved_at, now()),
           reviewed_by = auth.uid(), status = 'active' where id = p_id;
  else
    if v_note is null or char_length(v_note) < 3 or char_length(v_note) > 500 then perform private.app_error('invalid_request', 'reason'); end if;
    update public.products set review_status = 'rejected', review_note = v_note, reviewed_by = auth.uid(), status = 'draft' where id = p_id;
  end if;
  perform private.audit(case when p_approve then 'product_approved' else 'product_rejected' end, 'product', p_id::text, null, null,
    jsonb_build_object('shop_id', r.shop_id, 'name', r.name_en, 'reason', v_note));
end;
$$;

-- Change to a live product (and / or new photos): approve applies it; reject keeps the live version and
-- drops the new photos (their storage paths are returned so the server deletes the files).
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
             description_am = f ->> 'description_am', brand = f ->> 'brand', category_id = (f ->> 'category_id')::uuid,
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

-- ------------------------------------------------------------ Partner shops: seller / pickup / commission
create or replace function public.admin_set_shop_marketplace(p_id uuid, p_sells boolean, p_is_pickup boolean, p_commission_pct numeric)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_permission('partners.manage');
  if p_commission_pct is not null and (p_commission_pct < 0 or p_commission_pct > 100) then perform private.app_error('invalid_request', 'commission'); end if;
  update public.partner_shops set sells = coalesce(p_sells, false), is_pickup = coalesce(p_is_pickup, true), commission_pct = round(p_commission_pct, 2)
   where id = p_id;
  if not found then perform private.app_error('not_found'); end if;
  perform private.audit('partner_shop_marketplace_set', 'partner_shop', p_id::text, null, null,
    jsonb_build_object('sells', coalesce(p_sells, false), 'is_pickup', coalesce(p_is_pickup, true), 'commission_pct', p_commission_pct));
end;
$$;

create or replace function public.admin_set_default_commission(p_pct numeric)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_permission('partners.manage');
  if p_pct is null or p_pct < 0 or p_pct > 100 then perform private.app_error('invalid_request', 'commission'); end if;
  update public.website_settings set value = value || jsonb_build_object('commission_pct', round(p_pct, 2)) where key = 'marketplace';
  perform private.audit('marketplace_commission_set', 'website_settings', 'marketplace', null, null, jsonb_build_object('commission_pct', p_pct));
end;
$$;

-- Checkout pickup list: only shops that are pickup points.
create or replace function public.public_partner_shops()
returns table (id uuid, name text, zone_id uuid, city text, city_am text, fee_etb numeric, address_line text, landmark text, phone text,
               opening_hours text, map_url text)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.name, z.id, z.name_en, z.name_am, z.fee_etb, s.address_line, s.landmark, s.phone, s.opening_hours, s.map_url
    from public.partner_shops s join public.delivery_zones z on z.id = s.zone_id and z.is_active
   where s.is_active and s.is_pickup
   order by z.sort_order, z.name_en, s.name
$$;

-- Business app header / My shop: also says whether the shop sells and its commission.
create or replace function public.partner_me()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_shop uuid := private.partner_shop_required();
  v_uid uuid := (select auth.uid());
  v_month timestamptz := date_trunc('month', now() at time zone 'Europe/Warsaw') at time zone 'Europe/Warsaw';
begin
  return (
    select jsonb_build_object(
      'full_name', (select full_name from public.profiles where id = v_uid), 'member_id', private.member_of(v_uid),
      'email', (select email from auth.users where id = v_uid),
      'shop_id', s.id, 'shop', s.name, 'city', z.name_en, 'address_line', s.address_line, 'landmark', s.landmark, 'phone', s.phone,
      'opening_hours', s.opening_hours, 'map_url', s.map_url, 'handling_fee_etb', s.handling_fee_etb,
      'sells', s.sells, 'is_pickup', s.is_pickup,
      'commission_pct', case when s.sells then coalesce(s.commission_pct, (private.setting('marketplace') ->> 'commission_pct')::numeric, 0) end,
      'selling_live', private.marketplace_selling(),
      'products_pending', (select count(*) from public.products p where p.shop_id = s.id and p.review_status = 'pending' and p.status <> 'archived'),
      'incoming', (select count(*) from public.orders o where o.partner_shop_id = s.id and o.status = 'out_for_delivery'),
      'at_shop', (select count(*) from public.orders o where o.partner_shop_id = s.id and o.status = 'ready_for_pickup'),
      'month_orders', (select count(*) from public.partner_earnings e where e.kind = 'delivery' and e.shop_id = s.id and e.earned_at >= v_month),
      'month_etb', (select coalesce(sum(amount_etb), 0) from public.partner_earnings e where e.shop_id = s.id and e.earned_at >= v_month),
      'unpaid_etb', (select coalesce(sum(amount_etb), 0) from public.partner_earnings e where e.shop_id = s.id and e.payout_id is null),
      'total_orders', (select count(*) from public.partner_earnings e where e.kind = 'delivery' and e.shop_id = s.id))
    from public.partner_shops s join public.delivery_zones z on z.id = s.zone_id
    where s.id = v_shop);
end;
$$;

revoke all on function public.merchant_create_product(jsonb, integer) from public, anon;
revoke all on function public.merchant_update_product(uuid, jsonb) from public, anon;
revoke all on function public.merchant_set_stock(uuid, integer) from public, anon;
revoke all on function public.merchant_set_product_state(uuid, text) from public, anon;
revoke all on function public.merchant_add_image(uuid, text) from public, anon;
revoke all on function public.merchant_remove_image(uuid) from public, anon;
revoke all on function public.merchant_products() from public, anon;
revoke all on function public.admin_product_approvals() from public, anon;
revoke all on function public.admin_product_approval_count() from public, anon;
revoke all on function public.admin_review_product(uuid, boolean, text) from public, anon;
revoke all on function public.admin_review_change(uuid, boolean, text) from public, anon;
revoke all on function public.admin_set_shop_marketplace(uuid, boolean, boolean, numeric) from public, anon;
revoke all on function public.admin_set_default_commission(numeric) from public, anon;
grant execute on function public.merchant_create_product(jsonb, integer) to authenticated;
grant execute on function public.merchant_update_product(uuid, jsonb) to authenticated;
grant execute on function public.merchant_set_stock(uuid, integer) to authenticated;
grant execute on function public.merchant_set_product_state(uuid, text) to authenticated;
grant execute on function public.merchant_add_image(uuid, text) to authenticated;
grant execute on function public.merchant_remove_image(uuid) to authenticated;
grant execute on function public.merchant_products() to authenticated;
grant execute on function public.admin_product_approvals() to authenticated;
grant execute on function public.admin_product_approval_count() to authenticated;
grant execute on function public.admin_review_product(uuid, boolean, text) to authenticated;
grant execute on function public.admin_review_change(uuid, boolean, text) to authenticated;
grant execute on function public.admin_set_shop_marketplace(uuid, boolean, boolean, numeric) to authenticated;
grant execute on function public.admin_set_default_commission(numeric) to authenticated;
