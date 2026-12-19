-- 0148: Shop promotions (owner document 19.12, part 3).
--   * A marketplace shop owner creates promotion codes for the shop's own products in the Abiye Business app
--     (% or ETB off, all its products or one, minimum order, start and end, usage limit). Each one waits for Abiye's
--     approval (Admin → Promotions → Shop promotions: approve, or reject with a reason). The owner can withdraw a code
--     that was never used, or end a live one.
--   * The discount comes off the shop's share: Abiye's commission is on the price after the discount
--     (order_shop_parts.discount_etb). Abiye's own promotions stay paid by Abiye, as before.
--   * The code is priced only in create_order (private.apply_promotion), as every code: only approved codes work, and
--     only on that shop's products.
-- Re-runnable.

alter table public.promotions add column if not exists shop_id uuid references public.partner_shops (id) on delete cascade;
alter table public.promotions add column if not exists review_status text not null default 'approved';
alter table public.promotions add column if not exists review_note text;
alter table public.promotions add column if not exists submitted_at timestamptz;
alter table public.promotions add column if not exists reviewed_at timestamptz;
alter table public.promotions add column if not exists reviewed_by uuid references auth.users (id) on delete set null;
alter table public.promotions drop constraint if exists promotions_review_status_check;
alter table public.promotions add constraint promotions_review_status_check check (review_status in ('pending', 'approved', 'rejected'));
alter table public.promotions drop constraint if exists promotions_review_note_check;
alter table public.promotions add constraint promotions_review_note_check check (review_note is null or char_length(review_note) <= 300);
-- A shop's promotion is a code for its own products, for every customer, never on the homepage.
alter table public.promotions drop constraint if exists promotions_shop_shape_check;
alter table public.promotions add constraint promotions_shop_shape_check check (
  shop_id is null or (code is not null and not restricted and not show_on_homepage and category_id is null and ends_at is not null));
create index if not exists promotions_shop_idx on public.promotions (shop_id) where shop_id is not null;

alter table public.order_shop_parts add column if not exists discount_etb numeric(12,2) not null default 0;
alter table public.order_shop_parts drop constraint if exists order_shop_parts_discount_check;
alter table public.order_shop_parts add constraint order_shop_parts_discount_check check (discount_etb >= 0 and discount_etb <= subtotal_etb);

-- ------------------------------------------------------------ pricing
CREATE OR REPLACE FUNCTION private.apply_promotion(p_code text, p_lines jsonb, p_subtotal numeric, p_fee numeric, p_user uuid, p_lock boolean)
 RETURNS TABLE(promotion_id uuid, discount_etb numeric, title_en text, title_am text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v        public.promotions;
  v_code   text := lower(btrim(coalesce(p_code, '')));
  v_amount numeric(12,2);
  v_disc   numeric(12,2);
begin
  if v_code !~ '^[a-z0-9_-]{3,30}$' then perform private.app_error('invalid_promo_code'); end if;
  if p_lock then
    select * into v from public.promotions p where lower(p.code::text) = v_code for update;
  else
    select * into v from public.promotions p where lower(p.code::text) = v_code;
  end if;
  if not found or not v.is_active or v.review_status <> 'approved'
     or (v.starts_at is not null and v.starts_at > now())
     or (v.ends_at is not null and v.ends_at <= now()) then
    perform private.app_error('invalid_promo_code');
  end if;
  -- Personal codes: only the chosen customer accounts can use them (others: "not valid").
  if v.restricted and (p_user is null or not exists (
       select 1 from public.promotion_customers pc where pc.promotion_id = v.id and pc.user_id = p_user)) then
    perform private.app_error('invalid_promo_code');
  end if;
  if p_subtotal < v.min_order_etb then
    perform private.app_error('promo_min_order', v.min_order_etb::text);
  end if;

  select coalesce(sum((l ->> 'unit')::numeric * (l ->> 'qty')::integer), 0) into v_amount
    from jsonb_array_elements(p_lines) l
    left join public.products pr on pr.id = (l ->> 'product_id')::uuid
    left join public.categories c on c.id = pr.category_id
   where l ->> 'item_type' = 'product'
     and (v.product_id is null or pr.id = v.product_id)
     and (v.shop_id is null or pr.shop_id = v.shop_id)
     and (v.category_id is null or pr.category_id = v.category_id or c.parent_id = v.category_id);
  if v_amount <= 0 then perform private.app_error('promo_not_applicable'); end if;

  if v.max_redemptions is not null and (
       select count(*) from public.orders o
        where o.promotion_id = v.id and o.status not in ('expired', 'cancelled')) >= v.max_redemptions then
    perform private.app_error('promo_limit_reached');
  end if;
  if v.once_per_customer and p_user is not null and exists (
       select 1 from public.orders o
        where o.promotion_id = v.id and o.user_id = p_user and o.status not in ('expired', 'cancelled')) then
    perform private.app_error('promo_already_used');
  end if;

  v_disc := case when v.discount_type = 'percent' then round(v_amount * v.discount_value / 100, 2)
                 else least(v.discount_value, v_amount) end;
  v_disc := least(v_disc, p_subtotal + p_fee - 1); -- an order always costs at least 1 ETB
  if v_disc <= 0 then perform private.app_error('promo_not_applicable'); end if;
  return query select v.id, v_disc, v.title_en, v.title_am;
end;
$function$;

CREATE OR REPLACE FUNCTION public.create_order(p_input jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  v_promo_shop  uuid;
  v_shop        public.partner_shops;
  v_partner_id  uuid;
  v_shops       uuid[] := '{}';
  v_own         boolean := false;
  v_stops       integer;
  v_collect     uuid := nullif(p_input #>> '{fulfillment,collect_shop_id}', '')::uuid;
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
    where coalesce(e ->> 'type', '') <> 'product'
       or (e ->> 'type' = 'product' and (
             coalesce(e ->> 'quantity', '') !~ '^[0-9]{1,3}$'
             or (e ->> 'quantity')::integer not between 1 and 100
             or coalesce(e ->> 'product_id', '') !~ '^[0-9a-f-]{36}$'))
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
    if v_product.shop_id is distinct from private.house_shop_id() then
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

  if jsonb_array_length(v_lines) = 0 then perform private.app_error('invalid_cart'); end if;

  -- ---- Fulfillment & delivery fee (server-side only)
  if v_method = 'pickup' and v_collect is not null then
    -- The customer collects the order at the marketplace shop that sells every item: no courier, no delivery fee.
    if v_own or cardinality(v_shops) <> 1 or v_shops[1] <> v_collect then perform private.app_error('invalid_pickup_point'); end if;
    select * into v_shop from public.partner_shops
     where id = v_collect and is_active and sells and not is_house;
    if not found then perform private.app_error('invalid_pickup_point'); end if;
    select * into v_zone from public.delivery_zones where id = v_shop.zone_id and is_active;
    if not found then perform private.app_error('invalid_pickup_point'); end if;
    v_address := v_shop.name || ' — ' || v_shop.address_line;
    v_fee := 0;
  elsif v_method = 'pickup' and nullif(p_input #>> '{fulfillment,partner_shop_id}', '') is not null then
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
    select p.shop_id into v_promo_shop from public.promotions p where p.id = v_promo_id;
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
    promotion_id, bank_account_id, bank_snapshot, locale, payment_due_at, partner_shop_id, partner_snapshot, collect_shop_id)
  values (
    p_input ->> 'access_token_hash', p_input ->> 'tracking_code_hash', v_key, v_customer_id, v_name, v_phone,
    v_method, case when v_collect is null then v_zone.id end, case when v_method = 'delivery' or v_partner_id is not null or v_collect is not null then v_zone.name_en end, v_address, v_instr,
    v_subtotal, v_fee, v_fee_full, v_discount, v_subtotal + v_fee - v_discount,
    v_promo_id, v_bank.id,
    jsonb_build_object('bank_name', v_bank.bank_name, 'account_holder', v_bank.account_holder,
                       'account_number', v_bank.account_number, 'branch', v_bank.branch,
                       'instructions_en', v_bank.instructions_en, 'instructions_am', v_bank.instructions_am),
    case when p_input ->> 'locale' = 'am' then 'am' else 'en' end,
    now() + make_interval(hours => coalesce((v_delivery ->> 'payment_window_hours')::integer, 24)),
    v_partner_id,
    case when v_partner_id is not null or v_collect is not null then (case when v_collect is not null then '{"collect":true}'::jsonb else '{}'::jsonb end) || jsonb_strip_nulls(jsonb_build_object('name', v_shop.name, 'city', v_zone.name_en, 'city_am', v_zone.name_am,
      'address_line', v_shop.address_line, 'landmark', v_shop.landmark, 'phone', v_shop.phone, 'opening_hours', v_shop.opening_hours, 'map_url', v_shop.map_url)) end,
    v_collect)
  returning id, order_number into v_order_id, v_order_no;

  -- ---- Lines + stock reservation
  for r in select * from jsonb_array_elements(v_lines) l(line) loop
    insert into public.order_items (order_id, item_type, product_id, name_en, name_am, sku,
                                    unit_price_etb, quantity, line_total_etb)
    values (v_order_id, (r.line ->> 'item_type')::public.order_item_type,
            (r.line ->> 'product_id')::uuid,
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
  end loop;

  -- ---- Marketplace: one part per shop (its products, Abiye's commission and the shop's share, fixed now).
  -- A shop's own promotion code comes off that shop's share: the commission is on the price after the discount.
  insert into public.order_shop_parts (order_id, shop_id, subtotal_etb, discount_etb, commission_pct, commission_etb, payout_etb)
  select v_order_id, x.shop_id, x.sub, x.disc, x.pct, round((x.sub - x.disc) * x.pct / 100, 2), (x.sub - x.disc) - round((x.sub - x.disc) * x.pct / 100, 2)
    from (select p.shop_id, sum(i.line_total_etb) as sub,
                 case when p.shop_id = v_promo_shop then least(v_discount, sum(i.line_total_etb)) else 0 end as disc,
                 coalesce(max(s.commission_pct), (private.setting('marketplace') ->> 'commission_pct')::numeric, 0) as pct
            from public.order_items i join public.products p on p.id = i.product_id join public.partner_shops s on s.id = p.shop_id
           where i.order_id = v_order_id and p.shop_id is distinct from private.house_shop_id()
           group by p.shop_id) x;

  return jsonb_build_object('order_id', v_order_id, 'order_number', v_order_no,
                            'total_etb', v_subtotal + v_fee - v_discount, 'discount_etb', v_discount, 'replayed', false);
end;
$function$;

-- Telegram promotion alerts name the shop.
create or replace function private.promo_summary(p public.promotions)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'promotion_id', p.id, 'title', p.title_en, 'code', p.code::text,
    'discount', case when p.discount_type = 'percent' then trim(to_char(p.discount_value, 'FM990.##')) || '% off'
                     else trim(to_char(p.discount_value, 'FM999999990.##')) || ' ETB off' end,
    'audience', case when p.restricted then 'Selected customers' else 'Every customer' end,
    'applies_to', coalesce((select 'Product: ' || pr.name_en from public.products pr where pr.id = p.product_id),
                           (select 'Category: ' || c.name_en from public.categories c where c.id = p.category_id), 'All products'),
    'shop', (select s.name from public.partner_shops s where s.id = p.shop_id),
    'review', case when p.shop_id is not null then p.review_status end,
    'min_order_etb', nullif(p.min_order_etb, 0), 'usage_limit', p.max_redemptions,
    'starts_at', p.starts_at, 'ends_at', p.ends_at, 'active', p.is_active, 'homepage', nullif(p.show_on_homepage, false)))
$$;

-- ------------------------------------------------------------ shop side (Business app, shop owner)
create or replace function private.shop_promo_json(p public.promotions)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p.id, 'title', p.title_en, 'code', p.code::text, 'discount_type', p.discount_type, 'discount_value', p.discount_value,
    'product_id', p.product_id, 'product', (select pr.name_en from public.products pr where pr.id = p.product_id),
    'min_order_etb', p.min_order_etb, 'max_redemptions', p.max_redemptions, 'starts_at', p.starts_at, 'ends_at', p.ends_at,
    'review_status', p.review_status, 'review_note', p.review_note, 'submitted_at', p.submitted_at, 'reviewed_at', p.reviewed_at,
    'status', case
      when p.review_status = 'pending' then 'pending'
      when p.review_status = 'rejected' then 'rejected'
      when p.revoked_at is not null then 'revoked'
      when not p.is_active or p.ends_at <= now() then 'ended'
      when p.starts_at is not null and p.starts_at > now() then 'scheduled'
      else 'live' end,
    'revoked_reason', p.revoked_reason,
    'used', (select count(*) from public.orders o where o.promotion_id = p.id and o.payment_status = 'verified' and o.status not in ('expired', 'cancelled')),
    'discount_total_etb', (select coalesce(sum(sp.discount_etb), 0) from public.order_shop_parts sp join public.orders o on o.id = sp.order_id
                            where o.promotion_id = p.id and sp.shop_id = p.shop_id and o.payment_status = 'verified' and o.status not in ('expired', 'cancelled')))
$$;
revoke all on function private.shop_promo_json(public.promotions) from public, anon, authenticated;

create or replace function public.merchant_promotions()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_shop uuid := private.partner_shop_required();
begin
  return coalesce((select jsonb_agg(private.shop_promo_json(p) order by p.created_at desc)
                     from public.promotions p where p.shop_id = v_shop), '[]'::jsonb);
end;
$$;

create or replace function public.merchant_save_promotion(
  p_title text, p_code text, p_type text, p_value numeric, p_ends timestamptz,
  p_id uuid default null, p_product uuid default null, p_min numeric default 0, p_starts timestamptz default null, p_max integer default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop  uuid := private.shop_owner_required();
  v_title text := btrim(coalesce(p_title, ''));
  v_code  text := upper(btrim(coalesce(p_code, '')));
  v_old   public.promotions;
  v_id    uuid;
begin
  if not exists (select 1 from public.partner_shops s where s.id = v_shop and s.is_active and s.sells) then
    perform private.app_error('forbidden', 'shop does not sell');
  end if;
  if char_length(v_title) not between 3 and 80 then perform private.app_error('invalid_request', 'title'); end if;
  if v_code !~ '^[A-Z0-9_-]{3,30}$' then perform private.app_error('invalid_promo_code'); end if;
  if p_type not in ('percent', 'fixed') or p_value is null or p_value <= 0
     or (p_type = 'percent' and p_value > 90) or (p_type = 'fixed' and p_value > 1000000) then
    perform private.app_error('invalid_request', 'discount');
  end if;
  if coalesce(p_min, 0) < 0 or coalesce(p_min, 0) > 10000000 then perform private.app_error('invalid_request', 'minimum'); end if;
  if p_ends is null or p_ends <= now() or p_ends <= coalesce(p_starts, now()) or p_ends > now() + interval '1 year' then
    perform private.app_error('invalid_request', 'dates');
  end if;
  if p_max is not null and p_max not between 1 and 100000 then perform private.app_error('invalid_request', 'limit'); end if;
  if p_product is not null and not exists (
       select 1 from public.products pr where pr.id = p_product and pr.shop_id = v_shop and pr.status <> 'archived') then
    perform private.app_error('not_found', 'product');
  end if;

  if p_id is null then
    insert into public.promotions (title_en, title_am, code, discount_type, discount_value, min_order_etb, product_id,
                                   starts_at, ends_at, max_redemptions, is_active, shop_id, review_status, submitted_at)
    values (v_title, v_title, v_code, p_type, p_value, coalesce(p_min, 0), p_product,
            p_starts, p_ends, p_max, false, v_shop, 'pending', now())
    on conflict (code) do nothing
    returning id into v_id;
    if v_id is null then perform private.app_error('promo_code_taken'); end if;
  else
    select * into v_old from public.promotions where id = p_id and shop_id = v_shop for update;
    if not found then perform private.app_error('not_found'); end if;
    -- An approved code is fixed (customers may have it); the shop can only end it.
    if v_old.review_status = 'approved' then perform private.app_error('promo_locked'); end if;
    if exists (select 1 from public.promotions p where p.code = v_code::extensions.citext and p.id <> p_id) then
      perform private.app_error('promo_code_taken');
    end if;
    update public.promotions
       set title_en = v_title, title_am = v_title, code = v_code, discount_type = p_type, discount_value = p_value,
           min_order_etb = coalesce(p_min, 0), product_id = p_product, starts_at = p_starts, ends_at = p_ends,
           max_redemptions = p_max, is_active = false, review_status = 'pending', review_note = null,
           submitted_at = now(), reviewed_at = null, reviewed_by = null
     where id = p_id;
    v_id := p_id;
  end if;
  perform private.audit('shop_promotion_submitted', 'promotion', v_id::text, null, null,
    jsonb_build_object('shop', (select name from public.partner_shops where id = v_shop), 'code', v_code));
  return v_id;
end;
$$;

-- Withdraw a code that waits for approval or was rejected (deleted), or end a live / scheduled one now.
create or replace function public.merchant_end_promotion(p_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop uuid := private.shop_owner_required();
  v public.promotions;
begin
  select * into v from public.promotions where id = p_id and shop_id = v_shop for update;
  if not found then perform private.app_error('not_found'); end if;
  perform private.audit('shop_promotion_ended', 'promotion', v.id::text, null, null,
    jsonb_build_object('shop', (select name from public.partner_shops where id = v_shop), 'code', v.code::text, 'was', v.review_status));
  if v.review_status <> 'approved' and not exists (select 1 from public.orders o where o.promotion_id = v.id) then
    delete from public.promotions where id = v.id;
    return 'withdrawn';
  end if;
  update public.promotions set is_active = false, ends_at = least(ends_at, now()) where id = v.id;
  return 'ended';
end;
$$;

-- ------------------------------------------------------------ Abiye side (Promotions → Shop promotions)
create or replace function public.admin_shop_promotions()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_view('promotions.manage');
  return coalesce((select jsonb_agg(private.shop_promo_json(p) || jsonb_build_object(
             'shop_id', p.shop_id, 'shop', s.name, 'commission_pct',
             coalesce(s.commission_pct, (private.setting('marketplace') ->> 'commission_pct')::numeric, 0))
           order by (p.review_status = 'pending') desc, p.submitted_at desc nulls last)
      from public.promotions p join public.partner_shops s on s.id = p.shop_id), '[]'::jsonb);
end;
$$;

create or replace function public.admin_review_shop_promotion(p_id uuid, p_approve boolean, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.promotions;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  perform private.require_permission('promotions.manage');
  select * into v from public.promotions where id = p_id and shop_id is not null for update;
  if not found then perform private.app_error('not_found'); end if;
  if v.review_status <> 'pending' then perform private.app_error('invalid_request', 'not waiting'); end if;
  if not coalesce(p_approve, false) and (v_note is null or char_length(v_note) < 5) then
    perform private.app_error('invalid_request', 'reason');
  end if;
  if v_note is not null and char_length(v_note) > 300 then perform private.app_error('invalid_request', 'reason'); end if;
  update public.promotions
     set review_status = case when p_approve then 'approved' else 'rejected' end,
         is_active = coalesce(p_approve, false), review_note = v_note,
         reviewed_at = now(), reviewed_by = (select auth.uid())
   where id = v.id;
  perform private.audit(case when p_approve then 'shop_promotion_approved' else 'shop_promotion_rejected' end,
    'promotion', v.id::text, null, null,
    jsonb_strip_nulls(jsonb_build_object('shop', (select name from public.partner_shops where id = v.shop_id), 'code', v.code::text, 'reason', v_note)));
end;
$$;


-- ------------------------------------------------------------ orders: the shop's promotion discount on its part
CREATE OR REPLACE FUNCTION public.merchant_parts()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_shop uuid := private.partner_shop_required();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', sp.id, 'order_number', o.order_number, 'status', sp.status, 'paid_at', o.payment_verified_at,
      'accepted_at', sp.accepted_at, 'accept_due_at', sp.accept_due_at,
      'subtotal_etb', sp.subtotal_etb, 'discount_etb', sp.discount_etb, 'commission_pct', sp.commission_pct, 'commission_etb', sp.commission_etb, 'payout_etb', sp.payout_etb, 'refunded_etb', sp.refunded_etb,
      'house', sp.shop_id = private.house_shop_id(),
      'collect', o.collect_shop_id = v_shop, 'order_status', o.status, 'pin_locked', o.delivery_code_tries >= 5,
      'customer_name', case when o.collect_shop_id = v_shop and sp.status in ('preparing', 'ready') then o.customer_name end,
      'customer_phone', case when o.collect_shop_id = v_shop and sp.status in ('preparing', 'ready') then o.customer_phone end,
      'ready_at', sp.ready_at, 'collected_at', sp.collected_at, 'locked', sp.handoff_tries >= 5,
      'courier_name', case when sp.status in ('preparing', 'ready') then cpr.full_name end,
      'courier_phone', case when sp.status in ('preparing', 'ready') then cp.phone end,
      'cancel_note', case when sp.status = 'cancelled' then coalesce(sp.cancel_reason, (select h.note from public.order_status_history h where h.order_id = o.id and h.to_status = 'cancelled' order by h.created_at desc limit 1)) end,
      'items', (select jsonb_agg(jsonb_build_object('name', i.name_en, 'sku', i.sku, 'quantity', i.quantity, 'unit_price_etb', i.unit_price_etb, 'line_total_etb', i.line_total_etb) order by i.name_en)
                  from public.order_items i join public.products p on p.id = i.product_id where i.order_id = o.id and p.shop_id = v_shop))
      order by case when sp.status = 'preparing' and sp.accepted_at is null then 0 when sp.status = 'preparing' then 1 when sp.status = 'ready' then 2 when sp.status = 'cancelled' then 3 else 4 end, o.payment_verified_at)
    from public.order_shop_parts sp join public.orders o on o.id = sp.order_id
    left join public.profiles cpr on cpr.id = o.courier_id
    left join public.courier_profiles cp on cp.profile_id = o.courier_id
    where sp.shop_id = v_shop and sp.status <> 'waiting'
      and (sp.status in ('preparing', 'ready') or sp.updated_at > now() - interval '7 days')), '[]'::jsonb);
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_order_parts(p_order uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.can_view_order(p_order) then perform private.app_error('not_found'); end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', sp.id, 'shop', s.name, 'shop_id', s.id, 'phone', s.phone, 'address_line', s.address_line, 'house', s.is_house,
             'status', sp.status, 'subtotal_etb', sp.subtotal_etb, 'discount_etb', sp.discount_etb, 'commission_pct', sp.commission_pct, 'commission_etb', sp.commission_etb,
             'payout_etb', sp.payout_etb, 'refunded_etb', sp.refunded_etb, 'ready_at', sp.ready_at, 'collected_at', sp.collected_at, 'locked', sp.handoff_tries >= 5,
             'accepted_at', sp.accepted_at, 'accept_due_at', sp.accept_due_at, 'cancel_reason', sp.cancel_reason,
             'items', (select jsonb_agg(jsonb_build_object('name', i.name_en, 'quantity', i.quantity) order by i.name_en)
                         from public.order_items i join public.products p on p.id = i.product_id where i.order_id = sp.order_id and p.shop_id = sp.shop_id))
             order by s.name)
      from public.order_shop_parts sp join public.partner_shops s on s.id = sp.shop_id
     where sp.order_id = p_order), '[]'::jsonb);
end;
$function$;

revoke all on function public.merchant_promotions() from public, anon;
revoke all on function public.merchant_save_promotion(text, text, text, numeric, timestamptz, uuid, uuid, numeric, timestamptz, integer) from public, anon;
revoke all on function public.merchant_end_promotion(uuid) from public, anon;
revoke all on function public.admin_shop_promotions() from public, anon;
revoke all on function public.admin_review_shop_promotion(uuid, boolean, text) from public, anon;
grant execute on function public.merchant_promotions() to authenticated;
grant execute on function public.merchant_save_promotion(text, text, text, numeric, timestamptz, uuid, uuid, numeric, timestamptz, integer) to authenticated;
grant execute on function public.merchant_end_promotion(uuid) to authenticated;
grant execute on function public.admin_shop_promotions() to authenticated;
grant execute on function public.admin_review_shop_promotion(uuid, boolean, text) to authenticated;
