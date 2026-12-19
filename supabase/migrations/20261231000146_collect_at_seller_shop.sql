-- =============================================================================
-- 0146 Collect at the seller shop (no courier, no delivery fee)
--   * Checkout: when every item comes from ONE marketplace shop (no Abiye items), the customer can choose
--     "Collect at the shop". The website offers it when the shop is in the customer's city (Personal details).
--   * The order is a pickup (no courier is rung, no delivery fee) with orders.collect_shop_id = that shop and the
--     shop's address in partner_snapshot (with "collect": true) so the customer's order page shows where to go.
--   * The customer gets a 4-digit PIN at payment. The shop accepts and packs as usual (Business app → Orders);
--     packed = "ready for pickup"; the shop enters the customer's PIN → completed → the shop earns its share.
--   * public.collect_shop(p_shop) gives checkout the shop's address/city (selling shops only).
-- =============================================================================

alter table public.orders add column if not exists collect_shop_id uuid references public.partner_shops(id) on delete restrict;
alter table public.orders drop constraint if exists orders_collect_shop_chk;
alter table public.orders add constraint orders_collect_shop_chk
  check (collect_shop_id is null or (fulfillment_method = 'pickup' and partner_shop_id is null));
create index if not exists orders_collect_shop_idx on public.orders (collect_shop_id) where collect_shop_id is not null;

-- Checkout: the new "collect at the shop" choice (everything else as before).
create or replace function public.create_order(p_input jsonb)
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

  -- ---- Marketplace: one part per shop (its products, Abiye's commission and the shop's share, fixed now)
  insert into public.order_shop_parts (order_id, shop_id, subtotal_etb, commission_pct, commission_etb, payout_etb)
  select v_order_id, x.shop_id, x.sub, x.pct, round(x.sub * x.pct / 100, 2), x.sub - round(x.sub * x.pct / 100, 2)
    from (select p.shop_id, sum(i.line_total_etb) as sub,
                 coalesce(max(s.commission_pct), (private.setting('marketplace') ->> 'commission_pct')::numeric, 0) as pct
            from public.order_items i join public.products p on p.id = i.product_id join public.partner_shops s on s.id = p.shop_id
           where i.order_id = v_order_id and p.shop_id is distinct from private.house_shop_id()
           group by p.shop_id) x;

  return jsonb_build_object('order_id', v_order_id, 'order_number', v_order_no,
                            'total_etb', v_subtotal + v_fee - v_discount, 'discount_etb', v_discount, 'replayed', false);
end;
$function$;

create or replace function public.merchant_part_ready(p_part uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  if sp.accepted_at is null then perform private.app_error('shop_not_accepted'); end if;
  update public.order_shop_parts set status = 'ready', ready_at = now() where id = sp.id;
  perform private.audit('shop_part_ready', 'order', v.id::text, null, null,
    jsonb_build_object('order_number', v.order_number, 'shop_id', v_shop));
  if v.courier_id is not null then
    perform private.notify_courier(v.courier_id, 'assigned', 'Packed at ' || (select name from public.partner_shops where id = v_shop) || ': ' || v.order_number,
      'Collect it at ' || (select name || ' — ' || address_line from public.partner_shops where id = v_shop), v.id);
  end if;
  if v.ready_at is null and not private.order_has_own_items(v.id)
     and not exists (select 1 from public.order_shop_parts where order_id = v.id and status in ('waiting', 'preparing')) then
    if v.collect_shop_id is not null then
      -- Collected by the customer at this shop: waiting for them (they show their 4-digit PIN), no courier.
      perform private.set_status_note('Packed — waiting for the customer at ' || coalesce(v.partner_snapshot ->> 'name', 'the shop'));
      update public.orders set status = 'ready_for_pickup', ready_at = now(), at_shop_at = now(), delivery_code_tries = 0 where id = v.id returning * into v;
      perform private.delivery_event(v, 'at_shop', jsonb_build_object('shop', v.partner_snapshot ->> 'name'));
    elsif v.fulfillment_method <> 'delivery' and v.partner_shop_id is null then
      -- Collected by the customer at Abiye's own store.
      perform private.set_status_note('Packed — ready for the customer at the Abiye store');
      update public.order_shop_parts set status = 'collected', collected_at = now() where order_id = v.id and status = 'ready';
      update public.orders set status = 'ready_for_pickup', ready_at = now() where id = v.id;
    else
      perform private.set_status_note('Packed at every shop — ready for the courier');
      update public.orders set ready_at = now() where id = v.id returning * into v;
      perform private.delivery_event(v, 'ready');
    end if;
  end if;
end;
$function$;

create or replace function public.merchant_parts()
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
      'subtotal_etb', sp.subtotal_etb, 'commission_pct', sp.commission_pct, 'commission_etb', sp.commission_etb, 'payout_etb', sp.payout_etb, 'refunded_etb', sp.refunded_etb,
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

create or replace function private.delivery_pin_at_payment()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.payment_status = 'verified' and new.delivery_code is null
     and (new.fulfillment_method = 'delivery' or new.partner_shop_id is not null or new.collect_shop_id is not null) then
    new.delivery_code := lpad((floor(random() * 10000))::int::text, 4, '0');
  end if;
  return new;
end;
$function$;

create or replace function private.log_wrong_pin()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_kind text;
  v_tries integer;
  v_app text := case when private.has_permission('partner.own') and not private.has_permission('deliveries.own') then 'business' else 'courier' end;
  v_limit integer := private.monitor_setting('wrong_pin_alert', 3)::integer;
begin
  if new.delivery_code_tries > old.delivery_code_tries then
    v_kind := case when new.partner_shop_id is not null or new.collect_shop_id is not null then 'customer_pin_at_shop' else 'customer_pin_at_door' end;
    v_tries := new.delivery_code_tries;
  elsif new.handoff_tries > old.handoff_tries then
    v_kind := 'handover_pin';
    v_tries := new.handoff_tries;
  else
    return new;
  end if;
  perform private.audit('pin_wrong', 'order', new.id::text, null, null,
    jsonb_build_object('order_number', new.order_number, 'pin', v_kind, 'try', v_tries, 'app', v_app,
                       'shop', new.partner_snapshot ->> 'name'));
  if v_tries = v_limit and v_limit < 5 and coalesce((private.setting('delivery_monitor') ->> 'enabled')::boolean, true) then
    perform private.enqueue_notification('delivery_pin_alert', 'pin:' || new.id || ':' || v_kind || ':' || v_tries || ':' || coalesce(new.courier_assigned_at::text, ''),
      jsonb_build_object('order_id', new.id, 'order_number', new.order_number, 'pin', v_kind, 'tries', v_tries, 'app', v_app,
        'by_user_id', private.member_of((select auth.uid())), 'courier_user_id', private.member_of(new.courier_id),
        'shop', new.partner_snapshot ->> 'name', 'city', new.city, 'at', now()));
  end if;
  return new;
end;
$function$;

-- The customer came to the shop: the shop enters the customer's PIN → completed (5 wrong PINs lock it).
create or replace function public.merchant_part_collect(p_part uuid, p_pin text)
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
  select * into v from public.orders where id = sp.order_id for update;
  if v.collect_shop_id is distinct from v_shop or v.status <> 'ready_for_pickup' or v.payment_status <> 'verified' or sp.status <> 'ready' then
    perform private.app_error('invalid_transition');
  end if;
  if v.delivery_code_tries >= 5 then perform private.app_error('delivery_locked'); end if;
  if v.delivery_code is null or coalesce(btrim(p_pin), '') <> v.delivery_code then
    update public.orders set delivery_code_tries = delivery_code_tries + 1 where id = v.id returning * into v;
    if v.delivery_code_tries >= 5 then
      perform private.audit('delivery_code_locked', 'order', v.id::text, null, null, jsonb_build_object('order_number', v.order_number));
      perform private.delivery_event(v, 'code_locked', jsonb_build_object('shop', v.partner_snapshot ->> 'name'));
    end if;
    return false;
  end if;
  update public.order_shop_parts set status = 'collected', collected_at = now() where id = sp.id;
  perform private.set_status_note('Collected by the customer at ' || coalesce(v.partner_snapshot ->> 'name', 'the shop') || ' — PIN checked');
  update public.orders set status = 'completed', delivered_at = now() where id = v.id returning * into v;
  perform private.audit('shop_order_collected', 'order', v.id::text, null, null,
    jsonb_build_object('order_number', v.order_number, 'shop_id', v_shop));
  perform private.delivery_event(v, 'collected', jsonb_build_object('shop', v.partner_snapshot ->> 'name'));
  return true;
end;
$$;
revoke all on function public.merchant_part_collect(uuid, text) from public, anon;
grant execute on function public.merchant_part_collect(uuid, text) to authenticated, service_role;

-- Checkout: where a selling shop is (for "Collect at the shop"). Public shop details only.
create or replace function public.collect_shop(p_shop uuid)
returns table (id uuid, name text, zone_id uuid, city text, city_am text, address_line text, landmark text, phone text,
               opening_hours text, map_url text)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.name, s.zone_id, z.name_en, z.name_am, s.address_line, s.landmark, s.phone, s.opening_hours, s.map_url
    from public.partner_shops s join public.delivery_zones z on z.id = s.zone_id and z.is_active
   where s.id = p_shop and s.is_active and s.sells and not s.is_house and private.marketplace_selling()
$$;
revoke all on function public.collect_shop(uuid) from public;
grant execute on function public.collect_shop(uuid) to anon, authenticated, service_role;
