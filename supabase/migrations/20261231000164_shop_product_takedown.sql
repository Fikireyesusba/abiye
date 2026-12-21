-- 0164: Abiye can take any shop product off the website, even after approving it (Admin → Shops → a shop → Products,
-- or the product's page). The product is hidden at once, the shop sees "Removed by Abiye" with the reason in the
-- Business app, and it can only go live again after Abiye approves it (the shop may edit it and send it again).
-- "Put back" lists it again. Admin also reads every product of one shop (all states) for the shop's Products tab.

alter table public.products add column if not exists taken_down_at timestamptz;
alter table public.products add column if not exists taken_down_by uuid references public.profiles(id) on delete set null;

-- Approved again (product approvals or Put back): no longer "removed by Abiye".
create or replace function private.products_clear_takedown()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.review_status = 'approved' and old.review_status is distinct from 'approved' then
    new.taken_down_at := null;
    new.taken_down_by := null;
  end if;
  return new;
end;
$$;
revoke all on function private.products_clear_takedown() from public, anon, authenticated;
drop trigger if exists products_clear_takedown on public.products;
create trigger products_clear_takedown before update of review_status on public.products
  for each row execute function private.products_clear_takedown();

-- Remove a shop's product from the website (with the reason the shop sees).
create or replace function public.admin_take_down_product(p_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  r public.products;
begin
  perform private.require_permission('products.approve');
  if v_reason is null or char_length(v_reason) < 3 or char_length(v_reason) > 500 then perform private.app_error('invalid_request', 'reason'); end if;
  select * into r from public.products where id = p_id and shop_id is distinct from private.house_shop_id() for update;
  if r.id is null or r.status = 'archived' then perform private.app_error('not_found'); end if;
  if r.taken_down_at is not null then perform private.app_error('invalid_transition'); end if;
  update public.products set status = 'draft', review_status = 'rejected', review_note = 'Removed by Abiye: ' || v_reason,
         taken_down_at = now(), taken_down_by = auth.uid(), reviewed_by = auth.uid(), updated_by = auth.uid()
   where id = p_id;
  update public.product_change_requests set status = 'rejected', review_note = 'Product removed by Abiye', reviewed_at = now()
   where product_id = p_id and status = 'pending';
  perform private.audit('product_taken_down', 'product', p_id::text, null, null,
    jsonb_build_object('shop_id', r.shop_id, 'name', r.name_en, 'reason', v_reason, 'was', r.status));
end;
$$;
revoke all on function public.admin_take_down_product(uuid, text) from public, anon;
grant execute on function public.admin_take_down_product(uuid, text) to authenticated;

-- Put a removed product back on the website.
create or replace function public.admin_restore_product(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.products;
begin
  perform private.require_permission('products.approve');
  select * into r from public.products where id = p_id and shop_id is distinct from private.house_shop_id() for update;
  if r.id is null or r.status = 'archived' then perform private.app_error('not_found'); end if;
  if r.taken_down_at is null then perform private.app_error('invalid_transition'); end if;
  update public.product_images set approved = true where product_id = p_id;
  update public.products set review_status = 'approved', review_note = null, status = 'active', reviewed_by = auth.uid(), updated_by = auth.uid()
   where id = p_id;
  perform private.audit('product_restored', 'product', p_id::text, null, null, jsonb_build_object('shop_id', r.shop_id, 'name', r.name_en));
end;
$$;
revoke all on function public.admin_restore_product(uuid) from public, anon;
grant execute on function public.admin_restore_product(uuid) to authenticated;

-- One shop's products for Admin → Shops → the shop → Products: every state, what the shop sees, plus sales.
create or replace function public.admin_shop_products(p_shop uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_view('partners.manage');
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', p.id, 'sku', p.sku, 'slug', p.slug, 'name_en', p.name_en, 'category', c.name_en,
      'price_etb', p.price_etb, 'sale_price_etb', p.sale_price_etb, 'stock_quantity', p.stock_quantity, 'status', p.status,
      'review_status', p.review_status, 'review_note', p.review_note, 'submitted_at', p.submitted_at, 'approved_at', p.approved_at,
      'created_at', p.created_at, 'taken_down_at', p.taken_down_at,
      'change_waiting', exists (select 1 from public.product_change_requests r where r.product_id = p.id and r.status = 'pending'),
      'sold', coalesce((select sum(i.quantity) from public.order_items i join public.orders o on o.id = i.order_id
                         where i.product_id = p.id and o.payment_status = 'verified' and o.status <> 'cancelled'), 0),
      'image', (select i.storage_path from public.product_images i where i.product_id = p.id order by i.is_primary desc, i.sort_order limit 1))
      order by (p.status = 'archived'), p.created_at desc)
    from public.products p left join public.categories c on c.id = p.category_id
    where p.shop_id = p_shop), '[]'::jsonb);
end;
$$;
revoke all on function public.admin_shop_products(uuid) from public, anon;
grant execute on function public.admin_shop_products(uuid) to authenticated;

-- Business app: the shop sees that Abiye removed the product (and why, in review_note).
create or replace function public.merchant_products()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_shop uuid := private.selling_shop_required();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', p.id, 'sku', p.sku, 'slug', p.slug, 'name_en', p.name_en, 'name_am', p.name_am, 'description_en', p.description_en,
      'description_am', p.description_am, 'brand', p.brand, 'audience', p.audience, 'category_id', p.category_id, 'category', c.name_en,
      'price_etb', p.price_etb, 'sale_price_etb', p.sale_price_etb, 'stock_quantity', p.stock_quantity, 'status', p.status,
      'review_status', p.review_status, 'review_note', p.review_note, 'submitted_at', p.submitted_at, 'approved_at', p.approved_at, 'taken_down', p.taken_down_at is not null,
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
$function$;
