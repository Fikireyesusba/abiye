-- 0156: couriers start work with their phone's location (no more ticking cities), rung by distance; delivery fee by
-- distance between the selling shop(s) and the customer's pick-up shop; Abiye's delivery commission; home delivery off.
--   * Start work: the courier app sends this phone's location (courier_start_work). Going on duty without a
--     location is refused (location_required). While on duty the latest phone that sends a location is the
--     tracked one (changing phones: the new phone must allow location).
--   * Ringing: couriers on duty with a fresh location within N km (setting radius_km, default 10) of the shop(s)
--     the order is collected from (the selling shops; Abiye's own items: the house shop). Orders whose shops have
--     no saved location: any courier on duty. Nearest first, as in 0154.
--   * Delivery fee (Super Admin, setting delivery_pricing): base + price per km × distance (straight line × road
--     factor) from the farthest selling shop to the pick-up shop, between a minimum and maximum. Used when switched
--     on and every shop involved has a location; otherwise the pick-up shop's city price, as before.
--   * Commission (Super Admin): Abiye keeps N % of the full delivery fee; the courier earns the rest. Fixed on the
--     order when it is placed (later changes do not touch existing orders).
--   * Home delivery is switched off for customers (Delivery settings can switch it back on).
-- Re-runnable.

-- ---------------------------------------------------------------- settings and columns
insert into public.website_settings (key, value, is_public) values
  ('delivery_pricing', '{"enabled": false, "base_etb": 50, "per_km_etb": 12, "min_etb": 60, "max_etb": null, "road_factor": 1.3, "commission_pct": 0}'::jsonb, false)
on conflict (key) do nothing;
update public.website_settings set value = value || '{"delivery_enabled": false}'::jsonb
 where key = 'delivery' and not exists (select 1 from public.website_settings where key = 'delivery_pricing' and value ? 'home_delivery_removed');
update public.website_settings set value = value || '{"home_delivery_removed": true}'::jsonb where key = 'delivery_pricing';
update public.website_settings set value = jsonb_build_object('radius_km', 10) || value where key = 'courier' and not (value ? 'radius_km');

alter table public.orders
  add column if not exists courier_commission_pct numeric(5,2) check (courier_commission_pct is null or courier_commission_pct between 0 and 100),
  add column if not exists delivery_km numeric(8,2) check (delivery_km is null or delivery_km >= 0);
alter table public.courier_earnings add column if not exists commission_etb numeric(12,2) check (commission_etb is null or commission_etb >= 0);
alter table public.courier_profiles add column if not exists duty_device text check (duty_device is null or duty_device ~ '^[A-Za-z0-9_-]{8,64}$');

-- ---------------------------------------------------------------- helpers
create or replace function private.delivery_pricing()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'enabled', coalesce((s ->> 'enabled')::boolean, false),
    'base_etb', greatest(0, coalesce((s ->> 'base_etb')::numeric, 0)),
    'per_km_etb', greatest(0, coalesce((s ->> 'per_km_etb')::numeric, 0)),
    'min_etb', greatest(0, coalesce((s ->> 'min_etb')::numeric, 0)),
    'max_etb', nullif(s ->> 'max_etb', '')::numeric,
    'road_factor', least(3, greatest(1, coalesce((s ->> 'road_factor')::numeric, 1.3))),
    'commission_pct', least(100, greatest(0, coalesce((s ->> 'commission_pct')::numeric, 0))))
    from (select coalesce(private.setting('delivery_pricing'), '{}'::jsonb) as s) x
$$;

create or replace function private.courier_radius_km()
returns numeric language sql stable security definer set search_path = '' as $$
  select least(200, greatest(1, coalesce((private.setting('courier') ->> 'radius_km')::numeric, 10)))
$$;

-- The shops an order is collected from: its marketplace shops (not cancelled) and the house shop for Abiye's items.
create or replace function private.order_from_shops(p_order uuid)
returns uuid[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct x.id), '{}') from (
    select sp.shop_id as id from public.order_shop_parts sp where sp.order_id = p_order and sp.status <> 'cancelled'
    union
    select private.house_shop_id() from public.order_items i join public.products p on p.id = i.product_id
     where i.order_id = p_order and p.shop_id is not distinct from private.house_shop_id()) x
   where x.id is not null
$$;

-- Road km from the farthest of the given shops to the pick-up shop (straight line × road factor).
-- Null when any of them has no saved location.
create or replace function private.delivery_km_between(p_from uuid[], p_to uuid)
returns numeric language sql stable security definer set search_path = '' as $$
  select case when cardinality(coalesce(p_from, '{}')) = 0 or t.lat is null or t.lng is null
                or exists (select 1 from unnest(p_from) f(id) left join public.partner_shops s on s.id = f.id where s.lat is null or s.lng is null)
              then null
              else round((select max(private.distance_km(s.lat, s.lng, t.lat, t.lng)) from public.partner_shops s where s.id = any(p_from))
                         * ((private.delivery_pricing() ->> 'road_factor')::numeric), 2) end
    from public.partner_shops t where t.id = p_to
$$;

-- Full delivery fee for a distance (whole ETB), or null when distance pricing is off / the distance is unknown.
create or replace function private.distance_delivery_fee(p_km numeric)
returns numeric language sql stable security definer set search_path = '' as $$
  select case when not (c ->> 'enabled')::boolean or p_km is null then null else
    round(least(coalesce((c ->> 'max_etb')::numeric, 1e9),
                greatest((c ->> 'min_etb')::numeric, (c ->> 'base_etb')::numeric + (c ->> 'per_km_etb')::numeric * p_km)), 0) end
    from (select private.delivery_pricing() as c) x
$$;

-- 0154's distance now measures to the shops the courier collects from (the pick-up shop only when none is known).
create or replace function private.courier_shop_km(p_order uuid, p_courier uuid)
returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select min(private.distance_km(cp.last_lat, cp.last_lng, s.lat, s.lng))
       from public.courier_profiles cp join public.partner_shops s on s.id = any(private.order_from_shops(p_order)) and s.lat is not null and s.lng is not null
      where cp.profile_id = p_courier and cp.last_lat is not null and cp.last_located_at >= now() - make_interval(mins => private.location_fresh_minutes())),
    (select private.distance_km(cp.last_lat, cp.last_lng, s.lat, s.lng)
       from public.courier_profiles cp join public.orders o on o.id = p_order join public.partner_shops s on s.id = o.partner_shop_id
      where cp.profile_id = p_courier and cp.last_lat is not null and cp.last_located_at >= now() - make_interval(mins => private.location_fresh_minutes())
        and not exists (select 1 from public.partner_shops s2 where s2.id = any(private.order_from_shops(p_order)) and s2.lat is not null)))
$$;

-- Couriers who may take this order: active, on duty, never declined it, and (when the shops' locations are known)
-- with a fresh location within the radius of one of them. Least busy first.
create or replace function private.couriers_for_order(p_order public.orders)
returns table (courier_id uuid, active bigint)
language sql
stable
security definer
set search_path = ''
as $$
  with shops as (
    select s.lat, s.lng from public.partner_shops s
     where s.id = any(private.order_from_shops(p_order.id)) and s.lat is not null and s.lng is not null)
  select p.id, (select count(*) from public.orders o where o.courier_id = p.id and o.status in ('confirmed', 'processing', 'out_for_delivery')) as active
    from public.profiles p
    join public.admin_roles r on r.id = p.role_id and r.key = 'courier'
    join public.courier_profiles cp on cp.profile_id = p.id and cp.on_duty
   where p.is_active and p.removed_at is null
     and (not exists (select 1 from shops)
          or (cp.last_lat is not null and cp.last_located_at >= now() - make_interval(mins => private.location_fresh_minutes())
              and exists (select 1 from shops s where private.distance_km(cp.last_lat, cp.last_lng, s.lat, s.lng) <= private.courier_radius_km())))
     and not exists (select 1 from public.audit_logs a where a.action = 'delivery_declined' and a.entity_id = p_order.id::text and a.actor_id = p.id)
   order by 2, cp.on_duty_since nulls last
$$;

revoke all on function private.delivery_pricing() from public, anon, authenticated;
revoke all on function private.courier_radius_km() from public, anon, authenticated;
revoke all on function private.order_from_shops(uuid) from public, anon, authenticated;
revoke all on function private.delivery_km_between(uuid[], uuid) from public, anon, authenticated;
revoke all on function private.distance_delivery_fee(numeric) from public, anon, authenticated;
revoke all on function private.courier_shop_km(uuid, uuid) from public, anon, authenticated;
revoke all on function private.couriers_for_order(public.orders) from public, anon, authenticated;

-- ---------------------------------------------------------------- courier: start work with this phone's location
create or replace function public.courier_start_work(p_lat double precision, p_lng double precision, p_accuracy integer, p_device text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  perform private.require_permission('deliveries.own');
  if p_lat is null or p_lng is null then perform private.app_error('location_required'); end if;
  if p_lat not between -90 and 90 or p_lng not between -180 and 180 or (p_accuracy is not null and p_accuracy not between 0 and 100000)
     or p_device is null or p_device !~ '^[A-Za-z0-9_-]{8,64}$' then
    perform private.app_error('invalid_request');
  end if;
  insert into public.courier_profiles (profile_id, on_duty, on_duty_since)
  values (v_uid, true, now())
  on conflict (profile_id) do update set on_duty = true,
    on_duty_since = case when public.courier_profiles.on_duty then public.courier_profiles.on_duty_since else now() end;
  update public.courier_profiles set last_lat = p_lat, last_lng = p_lng, last_accuracy_m = p_accuracy, last_located_at = now(), duty_device = p_device
   where profile_id = v_uid;
  perform private.audit('courier_on_duty', 'courier', v_uid::text, null, null, jsonb_build_object('with_location', true));
end;
$$;
revoke all on function public.courier_start_work(double precision, double precision, integer, text) from public, anon;
grant execute on function public.courier_start_work(double precision, double precision, integer, text) to authenticated;

-- Going on duty by choosing cities is gone: on duty only with a location (courier_start_work); off duty as before.
create or replace function public.courier_set_duty(p_on boolean, p_zone_ids uuid[] default '{}')
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_permission('deliveries.own');
  if p_on then perform private.app_error('location_required'); end if;
  insert into public.courier_profiles (profile_id, on_duty, on_duty_since) values ((select auth.uid()), false, null)
  on conflict (profile_id) do update set on_duty = false, on_duty_since = null, duty_device = null;
  perform private.audit('courier_off_duty', 'courier', (select auth.uid())::text);
end;
$$;

-- Location while on duty (at most every 15 seconds). The phone that sends it becomes the tracked phone.
drop function if exists public.courier_set_location(double precision, double precision, integer);
create or replace function public.courier_set_location(p_lat double precision, p_lng double precision, p_accuracy integer default null, p_device text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  cp public.courier_profiles;
begin
  perform private.require_permission('deliveries.own');
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180
     or (p_accuracy is not null and p_accuracy not between 0 and 100000)
     or (p_device is not null and p_device !~ '^[A-Za-z0-9_-]{8,64}$') then
    perform private.app_error('invalid_request');
  end if;
  select * into cp from public.courier_profiles where profile_id = v_uid;
  if cp.profile_id is null or not cp.on_duty then return false; end if;
  -- A new phone takes over at once; the same phone at most every 15 seconds.
  if cp.last_located_at > now() - interval '15 seconds' and (p_device is null or p_device = cp.duty_device) then return false; end if;
  update public.courier_profiles set last_lat = p_lat, last_lng = p_lng, last_accuracy_m = p_accuracy, last_located_at = now(),
         duty_device = coalesce(p_device, duty_device)
   where profile_id = v_uid;
  return true;
end;
$$;
revoke all on function public.courier_set_location(double precision, double precision, integer, text) from public, anon;
grant execute on function public.courier_set_location(double precision, double precision, integer, text) to authenticated;

-- Courier app: on duty, which phone is tracked and whether the location is fresh.
create or replace function public.courier_location_me()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_view('deliveries.own');
  return (select jsonb_build_object('on_duty', coalesce(cp.on_duty, false), 'device', cp.duty_device, 'located_at', cp.last_located_at,
            'fresh', coalesce(cp.last_located_at >= now() - make_interval(mins => private.location_fresh_minutes()), false),
            'radius_km', private.courier_radius_km())
            from (select 1) one left join public.courier_profiles cp on cp.profile_id = (select auth.uid()));
end;
$$;
revoke all on function public.courier_location_me() from public, anon;
grant execute on function public.courier_location_me() to authenticated;

-- ---------------------------------------------------------------- what the courier earns (after Abiye's commission)
create or replace function private.courier_pay_of(o public.orders)
returns numeric language sql stable set search_path = '' as $$
  select round(coalesce(o.delivery_fee_full_etb, o.delivery_fee_etb, 0) * (100 - coalesce(o.courier_commission_pct, 0)) / 100, 2)
$$;
revoke all on function private.courier_pay_of(public.orders) from public, anon, authenticated;

-- Runs before the trip-pay rule (triggers fire in name order): the courier's share of the delivery fee.
create or replace function private.apply_delivery_commission()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_pct numeric;
  v_pay numeric;
begin
  if coalesce(new.kind, 'delivery') <> 'delivery' or new.order_id is null then return new; end if;
  select courier_commission_pct into v_pct from public.orders where id = new.order_id;
  if coalesce(v_pct, 0) <= 0 then return new; end if;
  v_pay := round(new.amount_etb * (100 - v_pct) / 100, 2);
  new.commission_etb := new.amount_etb - v_pay;
  new.amount_etb := v_pay;
  return new;
end;
$$;
revoke all on function private.apply_delivery_commission() from public, anon, authenticated;
drop trigger if exists courier_earnings_commission on public.courier_earnings;
create trigger courier_earnings_commission before insert on public.courier_earnings
  for each row execute function private.apply_delivery_commission();

drop function if exists public.courier_offers_me();
create function public.courier_offers_me()
returns table (offer_id uuid, order_id uuid, order_number text, city text, partner_shop text, pay_etb numeric, shops integer,
               expires_at timestamptz, seconds_left integer, distance_km numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_view('deliveries.own');
  return query
    select f.id, o.id, o.order_number::text, o.city, o.partner_snapshot ->> 'name', private.courier_pay_of(o),
           (select count(*)::int from public.order_shop_parts sp where sp.order_id = o.id and sp.status <> 'cancelled'),
           f.expires_at, greatest(0, extract(epoch from f.expires_at - now()))::int, f.distance_km
      from public.courier_offers f join public.orders o on o.id = f.order_id
     where f.courier_id = (select auth.uid()) and f.status = 'ringing' and f.expires_at > now()
     order by f.expires_at;
end;
$$;
revoke all on function public.courier_offers_me() from public, anon;
grant execute on function public.courier_offers_me() to authenticated;

create or replace function public.courier_available()
returns table (order_id uuid, order_number text, city text, partner_shop text, pay_etb numeric, paid_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  perform private.require_permission('deliveries.own');
  return query
    select o.id, o.order_number::text, o.city, o.partner_snapshot ->> 'name', private.courier_pay_of(o), o.payment_verified_at
      from public.orders o
     where o.courier_id is null and o.payment_status = 'verified' and o.status in ('confirmed', 'processing')
       and (o.fulfillment_method = 'delivery' or o.partner_shop_id is not null)
       and not private.order_waiting_for_shops(o.id)
       and not exists (select 1 from public.courier_offers f where f.order_id = o.id and f.status = 'ringing')
       and exists (select 1 from private.couriers_for_order(o) c where c.courier_id = v_uid)
     order by o.payment_verified_at
     limit 50;
end;
$$;

-- Dispatch board: the courier pay shown is after Abiye's delivery commission.
create or replace function public.admin_dispatch_orders()
returns table (order_id uuid, order_number text, status text, zone_id uuid, city text, address_line text, total_etb numeric, paid_at timestamptz,
               courier_id uuid, delivery_attempts integer, fail_reason text, items integer, courier_pay_etb numeric, delivery_fee_etb numeric,
               partner_shop text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_permission('orders.manage');
  return query
    select o.id, o.order_number::text, o.status::text, o.delivery_zone_id, o.city,
           case when o.partner_shop_id is null then o.address_line else o.partner_snapshot ->> 'address_line' end,
           o.total_etb, o.payment_verified_at, o.courier_id,
           o.delivery_attempts, o.delivery_fail_reason, (select coalesce(sum(i.quantity), 0)::int from public.order_items i where i.order_id = o.id),
           private.courier_pay_of(o), o.delivery_fee_etb, o.partner_snapshot ->> 'name'
      from public.orders o
     where (o.fulfillment_method = 'delivery' or o.partner_shop_id is not null) and o.status in ('confirmed', 'processing')
       and o.payment_status = 'verified'
       and (o.courier_id is null or o.delivery_failed_at is not null)
     order by o.payment_verified_at nulls last
     limit 200;
end;
$$;

-- ---------------------------------------------------------------- checkout: pick-up shops with their fee for this cart
drop function if exists public.public_partner_shops();
create function public.public_partner_shops()
returns table (id uuid, name text, zone_id uuid, city text, city_am text, fee_etb numeric, address_line text, landmark text, phone text,
               opening_hours text, map_url text, lat double precision, lng double precision)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.name, z.id, z.name_en, z.name_am, z.fee_etb, s.address_line, s.landmark, s.phone, s.opening_hours, s.map_url, s.lat, s.lng
    from public.partner_shops s join public.delivery_zones z on z.id = s.zone_id and z.is_active
   where s.is_active and s.is_pickup
   order by z.sort_order, z.name_en, s.name
$$;
revoke all on function public.public_partner_shops() from public;
grant execute on function public.public_partner_shops() to anon, authenticated;

-- Full delivery fee (before discounts and extra stops) to each pick-up shop for these products (same rule as
-- create_order). km is null when distance pricing is not used for that shop.
create or replace function public.pickup_shop_fees(p_product_ids uuid[])
returns table (shop_id uuid, fee_etb numeric, km numeric)
language sql
stable
security definer
set search_path = ''
as $$
  with src as (
    select coalesce(array_agg(distinct coalesce(p.shop_id, private.house_shop_id())), '{}') as ids
      from public.products p where p.id = any(coalesce(p_product_ids[1:50], '{}')) and p.status = 'active'),
  t as (
    select s.id, z.fee_etb as city_fee, private.delivery_km_between((select ids from src), s.id) as km
      from public.partner_shops s join public.delivery_zones z on z.id = s.zone_id and z.is_active
     where s.is_active and s.is_pickup)
  select t.id, coalesce(private.distance_delivery_fee(t.km), t.city_fee),
         case when private.distance_delivery_fee(t.km) is not null then t.km end
    from t
$$;
revoke all on function public.pickup_shop_fees(uuid[]) from public;
grant execute on function public.pickup_shop_fees(uuid[]) to anon, authenticated;

-- ---------------------------------------------------------------- admin: prices, commission, ring radius
create or replace function public.admin_delivery_pricing()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_view('settings.manage');
  return private.delivery_pricing();
end;
$$;
revoke all on function public.admin_delivery_pricing() from public, anon;
grant execute on function public.admin_delivery_pricing() to authenticated;

create or replace function public.admin_set_delivery_pricing(p jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v jsonb;
  v_before jsonb := private.delivery_pricing();
begin
  perform private.require_permission('settings.manage');
  if coalesce(private.current_role_key(), '') <> 'super_admin' then perform private.app_error('forbidden', 'super_admin'); end if;
  v := jsonb_build_object(
    'enabled', coalesce((p ->> 'enabled')::boolean, false),
    'base_etb', (p ->> 'base_etb')::numeric,
    'per_km_etb', (p ->> 'per_km_etb')::numeric,
    'min_etb', coalesce((p ->> 'min_etb')::numeric, 0),
    'max_etb', nullif(p ->> 'max_etb', '')::numeric,
    'road_factor', coalesce((p ->> 'road_factor')::numeric, 1.3),
    'commission_pct', coalesce((p ->> 'commission_pct')::numeric, 0));
  if (v ->> 'base_etb') is null or (v ->> 'per_km_etb') is null
     or (v ->> 'base_etb')::numeric not between 0 and 100000 or (v ->> 'per_km_etb')::numeric not between 0 and 10000
     or (v ->> 'min_etb')::numeric not between 0 and 100000
     or ((v ->> 'max_etb') is not null and ((v ->> 'max_etb')::numeric not between 1 and 1000000 or (v ->> 'max_etb')::numeric < (v ->> 'min_etb')::numeric))
     or (v ->> 'road_factor')::numeric not between 1 and 3 or (v ->> 'commission_pct')::numeric not between 0 and 100 then
    perform private.app_error('invalid_request');
  end if;
  update public.website_settings set value = value || v where key = 'delivery_pricing';
  perform private.audit('delivery_pricing_set', 'website_settings', 'delivery_pricing', v_before, v);
end;
$$;
revoke all on function public.admin_set_delivery_pricing(jsonb) from public, anon;
grant execute on function public.admin_set_delivery_pricing(jsonb) to authenticated;

create or replace function public.order_flow_settings()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('ring_minutes', private.ring_seconds() / 60,
    'shop_accept_hours', least(72, greatest(1, coalesce((private.setting('order_flow') ->> 'shop_accept_hours')::integer, 6))),
    'idle_priority_minutes', private.idle_priority_minutes(), 'location_fresh_minutes', private.location_fresh_minutes(),
    'radius_km', private.courier_radius_km())
$$;

drop function if exists public.admin_set_courier_dispatch(integer, integer);
create or replace function public.admin_set_courier_dispatch(p_idle_minutes integer, p_fresh_minutes integer, p_radius_km numeric default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  p_radius_km := coalesce(p_radius_km, private.courier_radius_km());   -- not given: keep the current radius
  perform private.require_permission('orders.manage');
  if p_idle_minutes is null or p_idle_minutes not between 0 and 600 or p_fresh_minutes is null or p_fresh_minutes not between 1 and 120
     or p_radius_km is null or p_radius_km not between 1 and 200 then
    perform private.app_error('invalid_request');
  end if;
  update public.website_settings
     set value = value || jsonb_build_object('idle_priority_minutes', p_idle_minutes, 'location_fresh_minutes', p_fresh_minutes, 'radius_km', p_radius_km)
   where key = 'courier';
  perform private.audit('courier_dispatch_set', 'website_settings', 'courier', null, null,
    jsonb_build_object('idle_priority_minutes', p_idle_minutes, 'location_fresh_minutes', p_fresh_minutes, 'radius_km', p_radius_km));
end;
$$;
revoke all on function public.admin_set_courier_dispatch(integer, integer, numeric) from public, anon;
grant execute on function public.admin_set_courier_dispatch(integer, integer, numeric) to authenticated;

-- ---------------------------------------------------------------- orders: distance fee and commission fixed when placed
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
  v_km          numeric;
  v_dist_fee    numeric;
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
    -- Pickup at a partner shop: the courier brings it there. Fee by distance from the farthest selling shop (0156) when
    -- switched on and every location is known; otherwise that city's delivery price.
    select * into v_shop from public.partner_shops
     where id = (p_input #>> '{fulfillment,partner_shop_id}')::uuid and is_active;
    if not found then perform private.app_error('invalid_pickup_point'); end if;
    select * into v_zone from public.delivery_zones where id = v_shop.zone_id and is_active;
    if not found then perform private.app_error('invalid_pickup_point'); end if;
    v_partner_id := v_shop.id;
    v_address := v_shop.name || ' — ' || v_shop.address_line;
    v_km := private.delivery_km_between(v_shops || case when v_own then array[private.house_shop_id()] else '{}'::uuid[] end, v_shop.id);
    v_dist_fee := private.distance_delivery_fee(v_km);
    if v_dist_fee is null then v_km := null; end if;
    v_fee_full := coalesce(v_dist_fee, v_zone.fee_etb);
    v_fee := round(v_fee_full * (100 - private.delivery_discount_pct_for_amount(v_subtotal)) / 100, 2);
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
    promotion_id, bank_account_id, bank_snapshot, locale, payment_due_at, partner_shop_id, partner_snapshot, collect_shop_id,
    delivery_km, courier_commission_pct)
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
    v_collect,
    v_km, case when v_fee_full is not null then (private.delivery_pricing() ->> 'commission_pct')::numeric end)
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
