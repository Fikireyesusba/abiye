-- 0125: every product belongs to a shop. Abiye's own products belong to the "Abiye" house shop.
--   * partner_shops.is_house: exactly one house shop ("Abiye"). It never sells on the marketplace, is no pickup point,
--     has no city, no shop users, no commission, licences or payouts — orders, money and stock work exactly as before
--     for Abiye's own products (they used to have no shop).
--   * products.shop_id is required; new products made in the admin default to the house shop.
--   * Everything that meant "no shop = Abiye's own" now means "the house shop" (exact text patches, re-runnable).
-- Re-runnable.

alter table public.partner_shops add column if not exists is_house boolean not null default false;
alter table public.partner_shops alter column zone_id drop not null;
alter table public.partner_shops drop constraint if exists partner_shops_house_check;
alter table public.partner_shops add constraint partner_shops_house_check
  check ((is_house and not sells and not is_pickup and commission_pct is null) or (not is_house and zone_id is not null));
create unique index if not exists partner_shops_one_house on public.partner_shops (is_house) where is_house;

insert into public.partner_shops (name, zone_id, address_line, phone, is_house, sells, is_pickup, is_active)
select case when exists (select 1 from public.partner_shops where name = 'Abiye') then 'Abiye (own store)' else 'Abiye' end,
       null, 'Abiye own store', '+251000000000', true, false, false, true
 where not exists (select 1 from public.partner_shops where is_house);

create or replace function private.house_shop_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$ select id from public.partner_shops where is_house $$;
revoke all on function private.house_shop_id() from public, anon;
grant execute on function private.house_shop_id() to anon, authenticated, service_role;

-- Public: lets the shop tell Abiye's own products from marketplace ones.
create or replace function public.house_shop_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$ select private.house_shop_id() $$;
revoke all on function public.house_shop_id() from public;
grant execute on function public.house_shop_id() to anon, authenticated, service_role;

update public.products set shop_id = private.house_shop_id() where shop_id is null;
alter table public.products alter column shop_id set default private.house_shop_id();
alter table public.products alter column shop_id set not null;

-- The house shop has no shop users (no Business app).
create or replace function private.partner_staff_not_house()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.shop_id = private.house_shop_id() then perform private.app_error('invalid_request', 'house shop'); end if;
  return new;
end;
$$;
revoke all on function private.partner_staff_not_house() from public, anon, authenticated;
drop trigger if exists partner_staff_not_house on public.partner_staff;
create trigger partner_staff_not_house before insert or update of shop_id on public.partner_staff
  for each row execute function private.partner_staff_not_house();

-- The house shop cannot be removed or turned into a marketplace shop.
create or replace function private.house_shop_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.is_house then perform private.app_error('invalid_request', 'house shop'); end if;
    return old;
  end if;
  if old.is_house <> new.is_house then perform private.app_error('invalid_request', 'house shop'); end if;
  return new;
end;
$$;
revoke all on function private.house_shop_guard() from public, anon, authenticated;
drop trigger if exists partner_shops_house_guard on public.partner_shops;
create trigger partner_shops_house_guard before update or delete on public.partner_shops
  for each row execute function private.house_shop_guard();

-- Public catalogue: Abiye's own products (house shop) or a selling marketplace shop's.
drop policy if exists products_public_read on public.products;
create policy products_public_read on public.products for select to anon, authenticated
  using (status = 'active' and (shop_id = (select private.house_shop_id()) or private.shop_sells(shop_id)));
drop policy if exists product_images_public_read on public.product_images;
create policy product_images_public_read on public.product_images for select to anon, authenticated
  using (approved and exists (select 1 from public.products p where p.id = product_images.product_id and p.status = 'active'
                                and (p.shop_id = (select private.house_shop_id()) or private.shop_sells(p.shop_id))));
drop policy if exists products_shop_read on public.products;
create policy products_shop_read on public.products for select to authenticated
  using (shop_id = (select private.my_selling_shop()));
drop policy if exists product_images_shop_read on public.product_images;
create policy product_images_shop_read on public.product_images for select to authenticated
  using (exists (select 1 from public.products p where p.id = product_images.product_id and p.shop_id = (select private.my_selling_shop())));

-- "No shop" (= Abiye's own) → "the house shop", in every function that used it.
do $$
declare
  r record;
  v_def text;
begin
  for r in select * from (values
    ('public.create_order(jsonb)', 'if v_product.shop_id is not null then', 'if v_product.shop_id is distinct from private.house_shop_id() then'),
    ('public.create_order(jsonb)', 'where i.order_id = v_order_id and p.shop_id is not null', 'where i.order_id = v_order_id and p.shop_id is distinct from private.house_shop_id()'),
    ('public.admin_analytics(date,date,text)', 'track_inventory and shop_id is null', 'track_inventory and shop_id = private.house_shop_id()'),
    ('public.admin_low_stock_count()', 'stock_quantity <= low_stock_threshold and shop_id is null)', 'stock_quantity <= low_stock_threshold and shop_id = private.house_shop_id())'),
    ('public.admin_dashboard_stats(integer)', 'track_inventory and shop_id is null', 'track_inventory and shop_id = private.house_shop_id()'),
    ('public.metrics_snapshot()', 'track_inventory and shop_id is null', 'track_inventory and shop_id = private.house_shop_id()'),
    ('private.alert_details()', 'p.track_inventory and p.shop_id is null', 'p.track_inventory and p.shop_id = private.house_shop_id()'),
    ('private.products_review_guard()', 'if new.shop_id is not null and', 'if new.shop_id is distinct from private.house_shop_id() and'),
    ('private.order_items_marketplace_guard()', 'where id = new.product_id and shop_id is not null)', 'where id = new.product_id and shop_id is distinct from private.house_shop_id())'),
    ('public.admin_review_product(uuid,boolean,text)', 'where id = p_id and shop_id is not null for update', 'where id = p_id and shop_id is distinct from private.house_shop_id() for update'),
    ('private.order_has_own_items(uuid)', 'or p.shop_id is null)', 'or p.shop_id = private.house_shop_id())'),
    ('private.stock_level_changed()', 'new.status = ''active'' and new.shop_id is null then', 'new.status = ''active'' and new.shop_id = private.house_shop_id() then'),
    ('public.admin_finance_overview(date)', 'where s.is_active or exists (select 1 from public.partner_earnings e where e.shop_id = s.id and e.payout_id is null)) x)',
      'where not s.is_house and (s.is_active or exists (select 1 from public.partner_earnings e where e.shop_id = s.id and e.payout_id is null))) x)')
  ) as t(fn, old_text, new_text) loop
    v_def := pg_get_functiondef(r.fn::regprocedure);
    continue when position(r.new_text in v_def) > 0;
    if position(r.old_text in v_def) = 0 then raise exception '0125: text not found in %: %', r.fn, r.old_text; end if;
    execute replace(v_def, r.old_text, r.new_text);
  end loop;
end;
$$;
