-- =============================================================================
-- 0101 MARKETPLACE (phase 2): orders split per shop
--   * One cart, one payment to Abiye. Each marketplace shop in the order gets a "part" (order_shop_parts): its
--     products, subtotal, Abiye's commission (% fixed at checkout: the shop's own or the default) and the shop's share.
--   * Delivery: the courier collects from every shop (and our office when Abiye's own items or printing are in the order).
--     Each extra stop adds `marketplace.extra_stop_pct` % (default 100) of the delivery price; the courier earns all stops.
--     Shop items travel by courier: home delivery or a partner-shop pickup point (not "collect at our shop").
--   * After payment: each shop prepares its part (Business app → Orders to prepare) → "Packed" → the courier comes and
--     shows a 4-digit code that the shop enters → collected. The courier can leave for the customer only once every
--     shop part is collected (and our own items are packed). Shop-only orders are "ready" when every shop has packed.
--   * Completed: each shop earns its share (partner_earnings kind 'sale'), paid out with the other shop earnings.
--     Cancelled: parts cancelled (stock comes back as before).
--   * Shop products no longer raise Abiye's low-stock alerts; the marketplace opens to customers (selling on).
-- =============================================================================

update public.website_settings set value = jsonb_build_object('extra_stop_pct', 100) || value || jsonb_build_object('selling', true)
 where key = 'marketplace';

alter table public.partner_earnings drop constraint if exists partner_earnings_order_id_key;
alter table public.partner_earnings drop constraint if exists partner_earnings_kind_check;
alter table public.partner_earnings add constraint partner_earnings_kind_check check (kind in ('delivery', 'adjustment', 'sale'));
alter table public.partner_earnings drop constraint if exists partner_earnings_amount_etb_check;
alter table public.partner_earnings add constraint partner_earnings_amount_etb_check check (
  (kind in ('delivery', 'sale') and amount_etb >= 0 and order_id is not null)
  or (kind = 'adjustment' and amount_etb <> 0 and order_id is null and reason is not null));
create unique index if not exists partner_earnings_order_shop_kind on public.partner_earnings (order_id, shop_id, kind) where order_id is not null;

create table public.order_shop_parts (
  id             uuid primary key default gen_random_uuid(),
  order_id       uuid not null references public.orders(id) on delete cascade,
  shop_id        uuid not null references public.partner_shops(id) on delete restrict,
  subtotal_etb   numeric(12,2) not null check (subtotal_etb >= 0),
  commission_pct numeric(5,2) not null check (commission_pct between 0 and 100),
  commission_etb numeric(12,2) not null check (commission_etb >= 0),
  payout_etb     numeric(12,2) not null check (payout_etb >= 0),
  status         text not null default 'waiting' check (status in ('waiting', 'preparing', 'ready', 'collected', 'cancelled')),
  handoff_code   text check (handoff_code ~ '^[0-9]{4}$'),
  handoff_tries  integer not null default 0 check (handoff_tries >= 0),
  ready_at       timestamptz,
  collected_at   timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (order_id, shop_id)
);
create index order_shop_parts_shop_idx on public.order_shop_parts (shop_id, status, created_at desc);
create trigger order_shop_parts_updated_at before update on public.order_shop_parts
  for each row execute function private.set_updated_at();
alter table public.order_shop_parts enable row level security;
revoke all on public.order_shop_parts from anon, authenticated;
grant select on public.order_shop_parts to authenticated;
-- Shops see their own parts once paid; office staff who can see the order see its parts. Writes only through functions.
create policy order_shop_parts_shop_read on public.order_shop_parts for select to authenticated
  using (shop_id = (select private.my_selling_shop()) and status <> 'waiting');
create policy order_shop_parts_staff_read on public.order_shop_parts for select to authenticated
  using ((select private.has_permission('orders.view_all')) or private.can_view_order(order_id));

-- Store: shop products only while selling is on and the shop is open and selling.
create or replace function private.shop_sells(p_shop uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select private.marketplace_selling() and exists (select 1 from public.partner_shops s where s.id = p_shop and s.is_active and s.sells) $$;
revoke all on function private.shop_sells(uuid) from public;
grant execute on function private.shop_sells(uuid) to anon, authenticated, service_role;
drop policy products_public_read on public.products;
create policy products_public_read on public.products for select to anon, authenticated
  using (status = 'active' and (shop_id is null or private.shop_sells(shop_id)));
drop policy product_images_public_read on public.product_images;
create policy product_images_public_read on public.product_images for select to anon, authenticated
  using (approved and exists (select 1 from public.products p where p.id = product_id and p.status = 'active'
                                and (p.shop_id is null or private.shop_sells(p.shop_id))));

-- ------------------------------------------------------------ checkout: parts per shop, delivery per stop
create or replace function public.create_order(p_input jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key         uuid := (p_input ->> 'idempotency_key')::uuid;
  v_phone       text := p_input #>> '{customer,phone}';
  v_name        text := btrim(coalesce(p_input #>> '{customer,full_name}', ''));
  v_method      public.fulfillment_method := (p_input #>> '{fulfillment,method}')::public.fulfillment_method;
  v_address     text := nullif(btrim(coalesce(p_input #>> '{fulfillment,address_line}', '')), '');
  v_instr       text := nullif(btrim(coalesce(p_input #>> '{fulfillment,instructions}', '')), '');
  v_items       jsonb := p_input -> 'items';
  v_delivery    jsonb := private.setting('delivery');
  v_existing    public.orders;
  v_zone        public.delivery_zones;
  v_bank        public.bank_accounts;
  v_product     public.products;
  v_job         public.printing_jobs;
  v_customer_id uuid;
  v_order_id    uuid;
  v_order_no    text;
  v_subtotal    numeric(12,2) := 0;
  v_fee         numeric(12,2) := 0;
  v_unit        numeric(12,2);
  v_after       integer;
  v_threshold   numeric;
  r             record;
  v_lines       jsonb := '[]'::jsonb;
  v_fee_full    numeric(12,2);
  v_promo_code  text := nullif(btrim(coalesce(p_input ->> 'promotion_code', '')), '');
  v_promo       record;
  v_promo_id    uuid;
  v_discount    numeric(12,2) := 0;
  v_shop        public.partner_shops;
  v_partner_id  uuid;
  v_shops       uuid[] := '{}';
  v_own         boolean := false;
  v_stops       integer;
  v_xpct        numeric := coalesce((private.setting('marketplace') ->> 'extra_stop_pct')::numeric, 100);
begin
  if v_key is null then perform private.app_error('invalid_request', 'idempotency_key'); end if;

  -- Serialize concurrent retries of the same checkout.
  perform pg_advisory_xact_lock(hashtext(v_key::text));

  select * into v_existing from public.orders where idempotency_key = v_key;
  if found then
    -- Possession of the (random, client-held) idempotency key proves this is
    -- the same checkout; rotate access tokens so the client gets fresh ones.
    if v_existing.customer_phone <> v_phone or v_existing.status <> 'awaiting_payment' then
      perform private.app_error('idempotency_conflict');
    end if;
    update public.orders
       set access_token_hash = p_input ->> 'access_token_hash',
           tracking_code_hash = p_input ->> 'tracking_code_hash'
     where id = v_existing.id;
    return jsonb_build_object('order_id', v_existing.id, 'order_number', v_existing.order_number,
                              'total_etb', v_existing.total_etb, 'replayed', true);
  end if;

  -- ---- Basic validation (the app validates too; this is defence in depth)
  if char_length(v_name) not between 2 and 120 then perform private.app_error('invalid_name'); end if;
  if v_phone is null or v_phone !~ '^\+251[79][0-9]{8}$' then perform private.app_error('invalid_phone'); end if;
  if v_method is null then perform private.app_error('invalid_fulfillment'); end if;
  if jsonb_typeof(v_items) <> 'array' or jsonb_array_length(v_items) not between 1 and 50 then
    perform private.app_error('invalid_cart');
  end if;
  if exists (
    select 1 from jsonb_array_elements(v_items) e
    where coalesce(e ->> 'type', '') not in ('product', 'printing')
       or (e ->> 'type' = 'product' and (
             coalesce(e ->> 'quantity', '') !~ '^[0-9]{1,3}$'
             or (e ->> 'quantity')::integer not between 1 and 100
             or coalesce(e ->> 'product_id', '') !~ '^[0-9a-f-]{36}$'))
       or (e ->> 'type' = 'printing' and coalesce(e ->> 'printing_job_id', '') !~ '^[0-9a-f-]{36}$')
  ) then
    perform private.app_error('invalid_cart');
  end if;

  -- ---- Products: lock rows in a stable order (prevents deadlocks), verify stock
  for r in
    select (e ->> 'product_id')::uuid as product_id, sum((e ->> 'quantity')::integer)::integer as qty
    from jsonb_array_elements(v_items) e
    where e ->> 'type' = 'product'
    group by 1
    order by 1
  loop
    if r.qty > 100 then perform private.app_error('invalid_quantity', r.product_id::text); end if;
    select * into v_product from public.products where id = r.product_id for update;
    if not found or v_product.status <> 'active' then
      perform private.app_error('product_unavailable', r.product_id::text);
    end if;
    -- Marketplace: a shop's product only while selling is on and the shop is open and selling.
    if v_product.shop_id is not null then
      if not private.marketplace_selling()
         or not exists (select 1 from public.partner_shops s where s.id = v_product.shop_id and s.is_active and s.sells) then
        perform private.app_error('product_unavailable', r.product_id::text);
      end if;
      if not v_product.shop_id = any(v_shops) then v_shops := v_shops || v_product.shop_id; end if;
    else
      v_own := true;
    end if;
    if v_product.track_inventory and v_product.stock_quantity < r.qty then
      perform private.app_error('out_of_stock', r.product_id::text);
    end if;
    v_unit := coalesce(v_product.sale_price_etb, v_product.price_etb);
    v_subtotal := v_subtotal + v_unit * r.qty;
    v_lines := v_lines || jsonb_build_object(
      'item_type', 'product', 'product_id', v_product.id, 'name_en', v_product.name_en,
      'name_am', v_product.name_am, 'sku', v_product.sku, 'unit', v_unit, 'qty', r.qty,
      'track', v_product.track_inventory);
  end loop;

  -- ---- Printing jobs: must be priced, unpaid, unattached, and owned by caller
  for r in
    select distinct (e ->> 'printing_job_id')::uuid as job_id, e ->> 'access_token_hash' as token_hash
    from jsonb_array_elements(v_items) e
    where e ->> 'type' = 'printing'
    order by 1
  loop
    select * into v_job from public.printing_jobs where id = r.job_id for update;
    if not found or v_job.access_token_hash is distinct from r.token_hash then
      perform private.app_error('printing_job_not_found', r.job_id::text);
    end if;
    if v_job.status <> 'awaiting_payment' or v_job.order_id is not null or v_job.total_etb is null then
      perform private.app_error('printing_job_not_payable', v_job.job_number);
    end if;
    v_subtotal := v_subtotal + v_job.total_etb;
    v_own := true;
    v_lines := v_lines || jsonb_build_object(
      'item_type', 'printing', 'printing_job_id', v_job.id,
      'name_en', 'Printing job ' || v_job.job_number, 'name_am', 'የህትመት ስራ ' || v_job.job_number,
      'sku', v_job.job_number, 'unit', v_job.total_etb, 'qty', 1, 'track', false);
  end loop;

  if jsonb_array_length(v_lines) = 0 then perform private.app_error('invalid_cart'); end if;

  -- ---- Fulfillment & delivery fee (server-side only)
  if v_method = 'pickup' and nullif(p_input #>> '{fulfillment,partner_shop_id}', '') is not null then
    -- Pickup at a partner shop in another city: the courier brings it there; the customer pays that city's delivery price.
    select * into v_shop from public.partner_shops
     where id = (p_input #>> '{fulfillment,partner_shop_id}')::uuid and is_active;
    if not found then perform private.app_error('invalid_pickup_point'); end if;
    select * into v_zone from public.delivery_zones where id = v_shop.zone_id and is_active;
    if not found then perform private.app_error('invalid_pickup_point'); end if;
    v_partner_id := v_shop.id;
    v_address := v_shop.name || ' — ' || v_shop.address_line;
    v_fee_full := v_zone.fee_etb;
    v_fee := round(v_zone.fee_etb * (100 - private.delivery_discount_pct_for_amount(v_subtotal)) / 100, 2);
    v_threshold := nullif(v_delivery ->> 'free_delivery_threshold_etb', '')::numeric;
    if v_threshold is not null and v_subtotal >= v_threshold then
      v_fee := 0;
    end if;
  elsif v_method = 'pickup' then
    -- Items from marketplace shops travel with a courier: home delivery or a partner-shop pickup point only.
    if cardinality(v_shops) > 0 then perform private.app_error('marketplace_delivery_only'); end if;
    if not coalesce((v_delivery ->> 'pickup_enabled')::boolean, true) then
      perform private.app_error('pickup_unavailable');
    end if;
    v_address := null;
  else
    if not coalesce((v_delivery ->> 'delivery_enabled')::boolean, true) then
      perform private.app_error('delivery_unavailable');
    end if;
    select * into v_zone from public.delivery_zones
     where id = nullif(p_input #>> '{fulfillment,delivery_zone_id}', '')::uuid and is_active;
    if not found then perform private.app_error('invalid_delivery_zone'); end if;
    if v_address is null or char_length(v_address) not between 3 and 300 then
      perform private.app_error('invalid_address');
    end if;
    -- Full city price (what the courier earns), then the Super Admin's discount for bigger purchases.
    v_fee_full := v_zone.fee_etb;
    v_fee := round(v_zone.fee_etb * (100 - private.delivery_discount_pct_for_amount(v_subtotal)) / 100, 2);
    v_threshold := nullif(v_delivery ->> 'free_delivery_threshold_etb', '')::numeric;
    if v_threshold is not null and v_subtotal >= v_threshold then
      v_fee := 0;
    end if;
  end if;
  -- Marketplace: the courier collects from every shop (and our office): each extra stop adds extra_stop_pct % of
  -- the delivery price (same discount; free delivery stays free). The courier earns the full price of every stop.
  v_stops := (case when v_own then 1 else 0 end) + cardinality(v_shops);
  if v_stops > 1 and v_fee_full is not null then
    v_fee_full := v_fee_full + round(v_fee_full * (v_stops - 1) * v_xpct / 100, 2);
    v_fee := v_fee + round(v_fee * (v_stops - 1) * v_xpct / 100, 2);
  end if;
  if v_instr is not null and char_length(v_instr) > 500 then perform private.app_error('invalid_instructions'); end if;

  -- ---- Promotion code (validated and priced here only; the browser value is never trusted)
  if v_promo_code is not null then
    select * into v_promo from private.apply_promotion(
      v_promo_code, v_lines, v_subtotal, v_fee, nullif(current_setting('app.ordering_user_id', true), '')::uuid, true);
    v_promo_id := v_promo.promotion_id;
    v_discount := v_promo.discount_etb;
  end if;

  -- ---- Bank account shown to the customer (snapshotted)
  select * into v_bank from public.bank_accounts
   where is_active
     and (p_input ->> 'bank_account_id' is null or id = (p_input ->> 'bank_account_id')::uuid)
   order by sort_order, created_at
   limit 1;
  if not found then perform private.app_error('no_bank_account'); end if;

  -- ---- Customer (guest, keyed by phone)
  insert into public.customers as c (full_name, phone, order_count, last_order_at)
  values (v_name, v_phone, 1, now())
  on conflict (phone) do update
     set full_name = excluded.full_name, order_count = c.order_count + 1, last_order_at = now()
  returning id into v_customer_id;

  if v_method = 'delivery' then
    insert into public.addresses as a (customer_id, city, address_line, instructions)
    values (v_customer_id, v_zone.name_en, v_address, v_instr)
    on conflict (customer_id, city, address_line) do update
       set last_used_at = now(), instructions = excluded.instructions;
  end if;

  -- ---- Order
  perform private.set_status_note('Order created');
  insert into public.orders (
    access_token_hash, tracking_code_hash, idempotency_key, customer_id, customer_name, customer_phone,
    fulfillment_method, delivery_zone_id, city, address_line, delivery_instructions,
    subtotal_etb, delivery_fee_etb, delivery_fee_full_etb, discount_etb, total_etb,
    promotion_id, bank_account_id, bank_snapshot, locale, payment_due_at, partner_shop_id, partner_snapshot)
  values (
    p_input ->> 'access_token_hash', p_input ->> 'tracking_code_hash', v_key, v_customer_id, v_name, v_phone,
    v_method, v_zone.id, case when v_method = 'delivery' or v_partner_id is not null then v_zone.name_en end, v_address, v_instr,
    v_subtotal, v_fee, v_fee_full, v_discount, v_subtotal + v_fee - v_discount,
    v_promo_id, v_bank.id,
    jsonb_build_object('bank_name', v_bank.bank_name, 'account_holder', v_bank.account_holder,
                       'account_number', v_bank.account_number, 'branch', v_bank.branch,
                       'instructions_en', v_bank.instructions_en, 'instructions_am', v_bank.instructions_am),
    case when p_input ->> 'locale' = 'am' then 'am' else 'en' end,
    now() + make_interval(hours => coalesce((v_delivery ->> 'payment_window_hours')::integer, 24)),
    v_partner_id,
    case when v_partner_id is not null then jsonb_strip_nulls(jsonb_build_object('name', v_shop.name, 'city', v_zone.name_en, 'city_am', v_zone.name_am,
      'address_line', v_shop.address_line, 'landmark', v_shop.landmark, 'phone', v_shop.phone, 'opening_hours', v_shop.opening_hours, 'map_url', v_shop.map_url)) end)
  returning id, order_number into v_order_id, v_order_no;

  -- ---- Lines + stock reservation
  for r in select * from jsonb_array_elements(v_lines) l(line) loop
    insert into public.order_items (order_id, item_type, product_id, printing_job_id, name_en, name_am, sku,
                                    unit_price_etb, quantity, line_total_etb)
    values (v_order_id, (r.line ->> 'item_type')::public.order_item_type,
            (r.line ->> 'product_id')::uuid, (r.line ->> 'printing_job_id')::uuid,
            r.line ->> 'name_en', r.line ->> 'name_am', r.line ->> 'sku',
            (r.line ->> 'unit')::numeric, (r.line ->> 'qty')::integer,
            (r.line ->> 'unit')::numeric * (r.line ->> 'qty')::integer);

    if (r.line ->> 'track')::boolean then
      update public.products set stock_quantity = stock_quantity - (r.line ->> 'qty')::integer
       where id = (r.line ->> 'product_id')::uuid
      returning stock_quantity into v_after;
      insert into public.inventory_movements (product_id, change, quantity_after, reason, order_id)
      values ((r.line ->> 'product_id')::uuid, -(r.line ->> 'qty')::integer, v_after, 'order_reserved', v_order_id);
    end if;

    if r.line ->> 'item_type' = 'printing' then
      update public.printing_jobs set order_id = v_order_id, customer_id = v_customer_id
       where id = (r.line ->> 'printing_job_id')::uuid;
    end if;
  end loop;

  -- ---- Marketplace: one part per shop (its products, Abiye's commission and the shop's share, fixed now)
  insert into public.order_shop_parts (order_id, shop_id, subtotal_etb, commission_pct, commission_etb, payout_etb)
  select v_order_id, x.shop_id, x.sub, x.pct, round(x.sub * x.pct / 100, 2), x.sub - round(x.sub * x.pct / 100, 2)
    from (select p.shop_id, sum(i.line_total_etb) as sub,
                 coalesce(max(s.commission_pct), (private.setting('marketplace') ->> 'commission_pct')::numeric, 0) as pct
            from public.order_items i join public.products p on p.id = i.product_id join public.partner_shops s on s.id = p.shop_id
           where i.order_id = v_order_id and p.shop_id is not null
           group by p.shop_id) x;

  return jsonb_build_object('order_id', v_order_id, 'order_number', v_order_no,
                            'total_etb', v_subtotal + v_fee - v_discount, 'discount_etb', v_discount, 'replayed', false);
end;
$$;

-- Partner-shop handling fee: same as before (several earnings per order are possible now).
create or replace function public.partner_hand_over(p_order_id uuid, p_pin text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.orders := private.partner_order(p_order_id);
begin
  if v.status <> 'ready_for_pickup' then perform private.app_error('invalid_transition'); end if;
  if v.delivery_code_tries >= 5 then perform private.app_error('delivery_locked'); end if;
  if v.delivery_code is null or coalesce(btrim(p_pin), '') <> v.delivery_code then
    update public.orders set delivery_code_tries = delivery_code_tries + 1 where id = v.id returning * into v;
    if v.delivery_code_tries >= 5 then
      perform private.audit('delivery_code_locked', 'order', v.id::text, null, null, jsonb_build_object('order_number', v.order_number));
      perform private.delivery_event(v, 'code_locked', jsonb_build_object('shop', v.partner_snapshot ->> 'name'));
    end if;
    return false;
  end if;
  perform private.set_status_note('Collected by the customer at partner shop ' || coalesce(v.partner_snapshot ->> 'name', '') || ' — PIN checked');
  update public.orders set status = 'completed', delivered_at = now() where id = v.id returning * into v;
  insert into public.partner_earnings (shop_id, order_id, order_number, amount_etb)
  values (v.partner_shop_id, v.id, v.order_number, (select handling_fee_etb from public.partner_shops where id = v.partner_shop_id))
  on conflict (order_id, shop_id, kind) where order_id is not null do nothing;
  perform private.audit('partner_order_collected', 'order', v.id::text, null, null,
    jsonb_build_object('order_number', v.order_number, 'shop', v.partner_snapshot ->> 'name'));
  perform private.delivery_event(v, 'collected', jsonb_build_object('shop', v.partner_snapshot ->> 'name'));
  return true;
end;
$$;

-- ------------------------------------------------------------ helpers
-- Abiye's own items in the order (products without a shop, or printing): the office prepares those.
create or replace function private.order_has_own_items(p_order uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.order_items i left join public.products p on p.id = i.product_id
                  where i.order_id = p_order and (i.item_type <> 'product' or p.shop_id is null))
$$;
revoke all on function private.order_has_own_items(uuid) from public;

-- Paid → shops start preparing (with a hand-over code for the courier); cancelled → parts cancelled;
-- completed → each shop earns its share.
create or replace function private.order_parts_sync()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.payment_status = 'verified' and old.payment_status is distinct from 'verified' then
    update public.order_shop_parts set status = 'preparing', handoff_code = lpad((floor(random() * 10000))::int::text, 4, '0')
     where order_id = new.id and status = 'waiting';
  end if;
  if new.status = 'cancelled' and old.status <> 'cancelled' then
    update public.order_shop_parts set status = 'cancelled' where order_id = new.id and status <> 'cancelled';
  end if;
  if new.status = 'completed' and old.status <> 'completed' then
    insert into public.partner_earnings (shop_id, order_id, order_number, amount_etb, kind)
    select shop_id, new.id, new.order_number, payout_etb, 'sale' from public.order_shop_parts
     where order_id = new.id and status <> 'cancelled'
    on conflict (order_id, shop_id, kind) where order_id is not null do nothing;
  end if;
  return null;
end;
$$;
revoke all on function private.order_parts_sync() from public;
create trigger orders_parts_sync after update of status, payment_status on public.orders
  for each row execute function private.order_parts_sync();


-- Shop-only orders are not given to office staff to prepare.
create or replace function private.auto_assign_order_staff(p_order_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_staff uuid;
  v public.orders;
begin
  select * into v from public.orders where id = p_order_id for update;
  if not found or v.assigned_to is not null or v.payment_status <> 'verified' or v.status not in ('confirmed', 'processing') then return null; end if;
  -- Shop-only orders: the shops prepare them, nothing for the office to pack.
  if not private.order_has_own_items(v.id) then return null; end if;
  v_staff := private.pick_on_duty_staff('order');
  if v_staff is null then return null; end if;   -- nobody on duty: waits until someone is
  update public.orders set assigned_to = v_staff where id = v.id;
  update public.profiles set last_auto_assigned_at = clock_timestamp() where id = v_staff;
  perform private.audit('order_auto_assigned', 'order', v.id::text, null, null,
    jsonb_build_object('order_number', v.order_number, 'staff_user_id', private.member_of(v_staff)));
  return v_staff;
end;
$$;


-- ------------------------------------------------------------ Business app: parts to prepare
create or replace function public.merchant_parts()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_shop uuid := private.partner_shop_required();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', sp.id, 'order_number', o.order_number, 'status', sp.status, 'paid_at', o.payment_verified_at,
      'subtotal_etb', sp.subtotal_etb, 'commission_pct', sp.commission_pct, 'commission_etb', sp.commission_etb, 'payout_etb', sp.payout_etb,
      'ready_at', sp.ready_at, 'collected_at', sp.collected_at, 'locked', sp.handoff_tries >= 5,
      'courier_name', case when sp.status in ('preparing', 'ready') then cpr.full_name end,
      'courier_phone', case when sp.status in ('preparing', 'ready') then cp.phone end,
      'cancel_note', case when sp.status = 'cancelled' then (select h.note from public.order_status_history h where h.order_id = o.id and h.to_status = 'cancelled' order by h.created_at desc limit 1) end,
      'items', (select jsonb_agg(jsonb_build_object('name', i.name_en, 'sku', i.sku, 'quantity', i.quantity) order by i.name_en)
                  from public.order_items i join public.products p on p.id = i.product_id where i.order_id = o.id and p.shop_id = v_shop))
      order by case sp.status when 'preparing' then 0 when 'ready' then 1 when 'cancelled' then 2 else 3 end, o.payment_verified_at)
    from public.order_shop_parts sp join public.orders o on o.id = sp.order_id
    left join public.profiles cpr on cpr.id = o.courier_id
    left join public.courier_profiles cp on cp.profile_id = o.courier_id
    where sp.shop_id = v_shop and sp.status <> 'waiting'
      and (sp.status in ('preparing', 'ready') or sp.updated_at > now() - interval '7 days')), '[]'::jsonb);
end;
$$;

-- Packed: waiting for the courier. A shop-only order is ready once every shop has packed.
create or replace function public.merchant_part_ready(p_part uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop uuid := private.partner_shop_required();
  sp public.order_shop_parts;
  v public.orders;
begin
  select * into sp from public.order_shop_parts where id = p_part and shop_id = v_shop for update;
  if sp.id is null then perform private.app_error('not_found'); end if;
  select * into v from public.orders where id = sp.order_id for update;
  if sp.status <> 'preparing' or v.status not in ('confirmed', 'processing') or v.payment_status <> 'verified' then
    perform private.app_error('invalid_transition');
  end if;
  update public.order_shop_parts set status = 'ready', ready_at = now() where id = sp.id;
  perform private.audit('shop_part_ready', 'order', v.id::text, null, null,
    jsonb_build_object('order_number', v.order_number, 'shop_id', v_shop));
  if v.courier_id is not null then
    perform private.notify_courier(v.courier_id, 'assigned', 'Packed at ' || (select name from public.partner_shops where id = v_shop) || ': ' || v.order_number,
      'Collect it at ' || (select name || ' — ' || address_line from public.partner_shops where id = v_shop), v.id);
  end if;
  if v.ready_at is null and not private.order_has_own_items(v.id)
     and not exists (select 1 from public.order_shop_parts where order_id = v.id and status in ('waiting', 'preparing')) then
    perform private.set_status_note('Packed at every shop — ready for the courier');
    update public.orders set ready_at = now() where id = v.id returning * into v;
    perform private.delivery_event(v, 'ready');
  end if;
end;
$$;

-- The courier is at the shop: the shop enters the 4-digit code from the courier's app (5 wrong codes lock it).
create or replace function public.merchant_part_handover(p_part uuid, p_code text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop uuid := private.partner_shop_required();
  sp public.order_shop_parts;
  v public.orders;
begin
  select * into sp from public.order_shop_parts where id = p_part and shop_id = v_shop for update;
  if sp.id is null then perform private.app_error('not_found'); end if;
  select * into v from public.orders where id = sp.order_id;
  if sp.status <> 'ready' or v.status not in ('confirmed', 'processing') then perform private.app_error('invalid_transition'); end if;
  if v.courier_id is null then perform private.app_error('courier_required'); end if;
  if sp.handoff_tries >= 5 then perform private.app_error('handoff_locked'); end if;
  if coalesce(btrim(p_code), '') <> sp.handoff_code then
    update public.order_shop_parts set handoff_tries = handoff_tries + 1 where id = sp.id returning * into sp;
    if sp.handoff_tries >= 5 then
      perform private.audit('shop_part_handoff_locked', 'order', v.id::text, null, null, jsonb_build_object('order_number', v.order_number, 'shop_id', v_shop));
    end if;
    return false;
  end if;
  update public.order_shop_parts set status = 'collected', collected_at = now() where id = sp.id;
  perform private.audit('shop_part_collected', 'order', v.id::text, null, null,
    jsonb_build_object('order_number', v.order_number, 'shop_id', v_shop, 'courier_user_id', private.member_of(v.courier_id)));
  return true;
end;
$$;

-- ------------------------------------------------------------ courier app: the shops to collect from
create or replace function public.courier_shop_stops()
returns table (order_id uuid, order_number text, part_id uuid, shop text, city text, address_line text, landmark text, phone text,
               map_url text, opening_hours text, status text, code text, items integer, locked boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_permission('deliveries.own');
  return query
    select o.id, o.order_number::text, sp.id, s.name, z.name_en, s.address_line, s.landmark, s.phone, s.map_url, s.opening_hours,
           sp.status, case when sp.status = 'ready' then sp.handoff_code end,
           (select coalesce(sum(i.quantity), 0)::int from public.order_items i join public.products p on p.id = i.product_id
             where i.order_id = o.id and p.shop_id = sp.shop_id),
           sp.handoff_tries >= 5
      from public.orders o
      join public.order_shop_parts sp on sp.order_id = o.id and sp.status in ('preparing', 'ready', 'collected')
      join public.partner_shops s on s.id = sp.shop_id
      join public.delivery_zones z on z.id = s.zone_id
     where o.courier_id = (select auth.uid()) and o.status in ('confirmed', 'processing')
     order by o.courier_assigned_at, s.name;
end;
$$;

-- ------------------------------------------------------------ admin order page: parts per shop
create or replace function public.admin_order_parts(p_order uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.can_view_order(p_order) then perform private.app_error('not_found'); end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', sp.id, 'shop', s.name, 'shop_id', s.id, 'phone', s.phone, 'address_line', s.address_line,
             'status', sp.status, 'subtotal_etb', sp.subtotal_etb, 'commission_pct', sp.commission_pct, 'commission_etb', sp.commission_etb,
             'payout_etb', sp.payout_etb, 'ready_at', sp.ready_at, 'collected_at', sp.collected_at, 'locked', sp.handoff_tries >= 5,
             'items', (select jsonb_agg(jsonb_build_object('name', i.name_en, 'quantity', i.quantity) order by i.name_en)
                         from public.order_items i join public.products p on p.id = i.product_id where i.order_id = sp.order_id and p.shop_id = sp.shop_id))
             order by s.name)
      from public.order_shop_parts sp join public.partner_shops s on s.id = sp.shop_id
     where sp.order_id = p_order), '[]'::jsonb);
end;
$$;

-- Office: marketplace open to customers + price of each extra stop.
create or replace function public.admin_set_marketplace_options(p_selling boolean, p_extra_stop_pct numeric)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_permission('partners.manage');
  if p_extra_stop_pct is null or p_extra_stop_pct < 0 or p_extra_stop_pct > 100 then perform private.app_error('invalid_request', 'extra stop'); end if;
  update public.website_settings set value = value || jsonb_build_object('selling', coalesce(p_selling, false), 'extra_stop_pct', round(p_extra_stop_pct, 2))
   where key = 'marketplace';
  perform private.audit('marketplace_options_set', 'website_settings', 'marketplace', null, null,
    jsonb_build_object('selling', coalesce(p_selling, false), 'extra_stop_pct', p_extra_stop_pct));
end;
$$;

-- Shop products don't raise Abiye's low-stock alerts (the shop manages its own stock).
create or replace function public.admin_low_stock_count()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select case when private.has_permission('inventory.manage') then
    (select count(*)::int from public.products where track_inventory and status = 'active' and stock_quantity <= low_stock_threshold and shop_id is null)
  else 0 end
$$;

revoke all on function public.merchant_parts() from public, anon;
revoke all on function public.merchant_part_ready(uuid) from public, anon;
revoke all on function public.merchant_part_handover(uuid, text) from public, anon;
revoke all on function public.courier_shop_stops() from public, anon;
revoke all on function public.admin_order_parts(uuid) from public, anon;
revoke all on function public.admin_set_marketplace_options(boolean, numeric) from public, anon;
grant execute on function public.merchant_parts() to authenticated;
grant execute on function public.merchant_part_ready(uuid) to authenticated;
grant execute on function public.merchant_part_handover(uuid, text) to authenticated;
grant execute on function public.courier_shop_stops() to authenticated;
grant execute on function public.admin_order_parts(uuid) to authenticated;
grant execute on function public.admin_set_marketplace_options(boolean, numeric) to authenticated;


-- Courier: leaves for the customer only with every shop's items.
create or replace function public.courier_pick_up(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.orders := private.courier_order(p_order_id);
begin
  if v.status not in ('confirmed', 'processing') then perform private.app_error('invalid_transition'); end if;
  -- Marketplace: every shop part must be in the courier's hands first.
  if exists (select 1 from public.order_shop_parts where order_id = v.id and status not in ('collected', 'cancelled')) then
    perform private.app_error('shop_items_not_collected');
  end if;
  if v.ready_at is null then perform private.app_error('order_not_ready'); end if;
  perform private.set_status_note('Picked up by the courier');
  update public.orders set status = 'out_for_delivery', picked_up_at = now(), delivery_failed_at = null, delivery_fail_reason = null
   where id = v.id returning * into v;
  perform private.audit('delivery_picked_up', 'order', v.id::text, null, null, jsonb_build_object('order_number', v.order_number));
  perform private.delivery_event(v, 'picked_up');
end;
$$;


create or replace function private.stock_level_changed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event text;
  v_key text := new.id || ':' || txid_current();
  v_payload jsonb;
begin
  if not new.track_inventory then return null; end if;
  v_payload := jsonb_build_object('product_id', new.id, 'name', new.name_en, 'name_am', new.name_am, 'sku', new.sku, 'slug', new.slug,
                                  'stock', new.stock_quantity, 'threshold', new.low_stock_threshold);
  -- Marketplace shops manage their own stock: no Abiye low-stock alerts for their products.
  if new.status = 'active' and new.shop_id is null then
    if new.stock_quantity = 0 and old.stock_quantity > 0 then v_event := 'out_of_stock';
    elsif new.stock_quantity <= new.low_stock_threshold and old.stock_quantity > new.low_stock_threshold then v_event := 'low_stock';
    end if;
    if v_event is not null then
      perform private.enqueue_notification(v_event, v_event || ':' || v_key, v_payload);
    end if;
  end if;
  if new.status = 'active' and new.stock_quantity > 0 and old.stock_quantity = 0 then
    perform private.enqueue_customer_email('customer_back_in_stock', 'back_in_stock:' || a.id, a.user_id, v_payload)
       from public.stock_alerts a
      where a.product_id = new.id and a.notified_at is null and private.is_active_user(a.user_id);
    update public.stock_alerts set notified_at = now() where product_id = new.id and notified_at is null;
  end if;
  return null;
end;
$$;


-- Business app header: parts to prepare + this month's sales.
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
      'to_prepare', (select count(*) from public.order_shop_parts sp where sp.shop_id = s.id and sp.status in ('preparing', 'ready')),
      'month_sales_etb', (select coalesce(sum(amount_etb), 0) from public.partner_earnings e where e.kind = 'sale' and e.shop_id = s.id and e.earned_at >= v_month),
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



-- Checkout display: whether shop products sell and the price of each extra stop (no commission figures).
create or replace function public.marketplace_public()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('selling', private.marketplace_selling(),
    'extra_stop_pct', coalesce((private.setting('marketplace') ->> 'extra_stop_pct')::numeric, 100));
$$;
revoke all on function public.marketplace_public() from public;
grant execute on function public.marketplace_public() to anon, authenticated;
