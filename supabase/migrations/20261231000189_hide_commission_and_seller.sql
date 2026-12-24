-- 0189: Abiye's commission stays inside Abiye, and the selling shop stays hidden from the customer until payment.
--
--   * Shops (Business app, Telegram) and couriers no longer get Abiye's commission: partner_me, merchant_billing
--     (statements show only the shop's share), merchant_parts and shop_order_message drop the commission (and the
--     sales total, which gives it away). The commission columns of order_shop_parts, partner_shops and
--     courier_earnings can no longer be read with a user key; admins read a shop's commission with
--     admin_shop_commission() (partners.manage).
--   * Marketplace: customers no longer see who sells a product. public_shop / public_shops (shop pages and
--     "Sold by") are removed. collect_shop() gives only the city. A "collect it myself" order keeps the seller's
--     name, address, phone and map out of the order until the payment is approved (then filled in by a trigger).
-- Re-runnable.

create or replace function public.partner_me()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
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
      'lat', s.lat, 'lng', s.lng, 'location_label', s.location_label, 'location_set_at', s.location_set_at,
      'slug', s.slug, 'is_owner', (select ps.is_owner from public.partner_staff ps where ps.profile_id = v_uid),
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

create or replace function public.merchant_billing()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  v_shop uuid := private.shop_owner_required();
  v_month date := date_trunc('month', private.today_local())::date;
begin
  return jsonb_build_object(
    'price_etb', (select licence_price_etb from private.shop_billing where shop_id = v_shop),
    'people', private.shop_licence_people(v_shop),
    'months', (select jsonb_agg(private.shop_statement(v_shop, (v_month - make_interval(months => g))::date) - 'sales_etb' - 'commission_etb' order by g) from generate_series(0, 11) g));
end;
$$;

create or replace function public.merchant_parts()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  v_shop uuid := private.partner_shop_required();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', sp.id, 'order_number', o.order_number, 'status', sp.status, 'paid_at', o.payment_verified_at,
      'accepted_at', sp.accepted_at, 'accept_due_at', sp.accept_due_at,
      'subtotal_etb', sp.subtotal_etb, 'discount_etb', sp.discount_etb, 'payout_etb', sp.payout_etb, 'refunded_etb', sp.refunded_etb,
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
$$;

create or replace function public.shop_order_message(p_part uuid)
 returns jsonb
 language sql
 stable security definer
 set search_path to ''
as $$
  select jsonb_build_object(
    'shop', s.name, 'chat_id', t.chat_id, 'bot_id', t.bot_id, 'status', sp.status,
    'order_number', o.order_number, 'paid_at', o.payment_verified_at,
    'subtotal_etb', sp.subtotal_etb, 'payout_etb', sp.payout_etb,
    'items', (select coalesce(jsonb_agg(jsonb_build_object('name', i.name_en, 'sku', i.sku, 'quantity', i.quantity,
                       'unit_price_etb', i.unit_price_etb, 'line_total_etb', i.line_total_etb) order by i.name_en), '[]'::jsonb)
                from public.order_items i join public.products p on p.id = i.product_id where i.order_id = o.id and p.shop_id = sp.shop_id))
    from public.order_shop_parts sp
    join public.orders o on o.id = sp.order_id
    join public.partner_shops s on s.id = sp.shop_id
    left join private.shop_telegram t on t.shop_id = sp.shop_id
   where sp.id = p_part;
$$;

-- ---- Commission columns: not readable with a user key (every other column stays as it was).
do $do$
declare
  r record;
  v_cols text;
begin
  for r in select * from (values ('order_shop_parts', array['commission_pct', 'commission_etb']),
                                 ('partner_shops', array['commission_pct']),
                                 ('courier_earnings', array['commission_etb'])) v(tbl, hidden) loop
    select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into v_cols
      from information_schema.columns
     where table_schema = 'public' and table_name = r.tbl and column_name <> all (r.hidden);
    execute format('revoke select on public.%I from anon, authenticated', r.tbl);
    execute format('revoke select (%s) on public.%I from anon, authenticated', array_to_string(r.hidden, ', '), r.tbl);
    execute format('grant select (%s) on public.%I to authenticated', v_cols, r.tbl);
  end loop;
end
$do$;

-- A shop's own commission (null = the default), for Admin → Partners → shop.
create or replace function public.admin_shop_commission(p_shop uuid)
 returns numeric
 language plpgsql
 stable security definer
 set search_path to ''
as $$
begin
  perform private.require_view('partners.manage');
  return (select commission_pct from public.partner_shops where id = p_shop);
end;
$$;
revoke all on function public.admin_shop_commission(uuid) from public, anon;
grant execute on function public.admin_shop_commission(uuid) to authenticated, service_role;

-- ---- No public shop pages, no "Sold by".
drop function if exists public.public_shop(text);
drop function if exists public.public_shops(uuid[]);

-- "Collect it myself": before payment the customer learns only the city.
drop function if exists public.collect_shop(uuid);
create function public.collect_shop(p_shop uuid)
 returns table(id uuid, zone_id uuid, city text, city_am text)
 language sql
 stable security definer
 set search_path to ''
as $$
  select s.id, s.zone_id, z.name_en, z.name_am
    from public.partner_shops s join public.delivery_zones z on z.id = s.zone_id and z.is_active
   where s.id = p_shop and s.is_active and s.sells and not s.is_house and private.marketplace_selling()
$$;
revoke all on function public.collect_shop(uuid) from public;
grant execute on function public.collect_shop(uuid) to anon, authenticated, service_role;

-- The seller's details join a "collect it myself" order only once the payment is approved.
create or replace function private.orders_collect_seller()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $$
begin
  if new.collect_shop_id is null then return new; end if;
  if new.payment_status in ('verified', 'refunded') then
    if not coalesce(new.partner_snapshot ? 'name', false) then
      select coalesce(new.partner_snapshot, '{"collect":true}'::jsonb) || jsonb_strip_nulls(jsonb_build_object('name', s.name,
               'address_line', s.address_line, 'landmark', s.landmark, 'phone', s.phone, 'opening_hours', s.opening_hours, 'map_url', s.map_url))
        into new.partner_snapshot
        from public.partner_shops s where s.id = new.collect_shop_id;
    end if;
  elsif tg_op = 'INSERT' then
    new.partner_snapshot := new.partner_snapshot - array['name', 'address_line', 'landmark', 'phone', 'opening_hours', 'map_url'];
  end if;
  return new;
end;
$$;
revoke all on function private.orders_collect_seller() from public, anon, authenticated;
drop trigger if exists orders_collect_seller on public.orders;
create trigger orders_collect_seller before insert or update of payment_status on public.orders
  for each row execute function private.orders_collect_seller();

-- Unpaid "collect it myself" orders placed before this change: take the seller's details out.
update public.orders set partner_snapshot = partner_snapshot - array['name', 'address_line', 'landmark', 'phone', 'opening_hours', 'map_url']
 where collect_shop_id is not null and payment_status not in ('verified', 'refunded') and partner_snapshot ? 'name';

-- CHECK: should return true
-- select exists (select 1 from pg_proc where proname = 'admin_shop_commission')
--    and not exists (select 1 from pg_proc where proname in ('public_shop', 'public_shops'))
--    and not has_column_privilege('authenticated', 'public.order_shop_parts', 'commission_etb', 'select');
