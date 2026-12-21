-- 0154: couriers are rung by distance to the shop, with a turn for couriers idle too long.
--   * Courier app: while a courier is on duty the app sends their location (at most every 15 seconds). It is
--     cleared when they go off duty. Only the courier, and staff who can see deliveries, see it.
--   * Shops: the owner saves the shop's location once in the Business app (search the address or use the phone's
--     location); Abiye staff can set it too. It is fixed, never tracked.
--   * Ringing order (one courier at a time, as before): free couriers first; then couriers idle longer than
--     N minutes (setting, default 45; 0 = off), longest idle first; then the nearest to the shop (straight-line km
--     from the courier's last location, if fresh — default 10 minutes); couriers without a fresh location last.
--     The distance is kept on the offer and shown to the courier.
-- Re-runnable.

-- ---------------------------------------------------------------- columns
alter table public.courier_profiles
  add column if not exists last_lat double precision check (last_lat is null or last_lat between -90 and 90),
  add column if not exists last_lng double precision check (last_lng is null or last_lng between -180 and 180),
  add column if not exists last_accuracy_m integer check (last_accuracy_m is null or last_accuracy_m between 0 and 100000),
  add column if not exists last_located_at timestamptz;

alter table public.partner_shops
  add column if not exists lat double precision check (lat is null or lat between -90 and 90),
  add column if not exists lng double precision check (lng is null or lng between -180 and 180),
  add column if not exists location_label text check (location_label is null or char_length(location_label) <= 300),
  add column if not exists location_set_at timestamptz,
  add column if not exists location_set_by uuid references public.profiles(id) on delete set null;

alter table public.courier_offers add column if not exists distance_km numeric(8,2);

update public.website_settings set value = jsonb_build_object('idle_priority_minutes', 45, 'location_fresh_minutes', 10) || value
 where key = 'courier' and not (value ? 'idle_priority_minutes');

-- ---------------------------------------------------------------- helpers
create or replace function private.distance_km(p_lat1 double precision, p_lng1 double precision, p_lat2 double precision, p_lng2 double precision)
returns numeric
language sql
immutable
set search_path = ''
as $$
  -- great-circle (haversine) distance in km, 2 decimals; null when a point is missing
  select case when p_lat1 is null or p_lng1 is null or p_lat2 is null or p_lng2 is null then null else
    round((2 * 6371.0 * asin(sqrt(least(1.0,
      power(sin(radians(p_lat2 - p_lat1) / 2), 2) + cos(radians(p_lat1)) * cos(radians(p_lat2)) * power(sin(radians(p_lng2 - p_lng1) / 2), 2)))))::numeric, 2) end
$$;

create or replace function private.idle_priority_minutes()
returns integer language sql stable security definer set search_path = '' as $$
  select least(600, greatest(0, coalesce((private.setting('courier') ->> 'idle_priority_minutes')::integer, 45)))
$$;

create or replace function private.location_fresh_minutes()
returns integer language sql stable security definer set search_path = '' as $$
  select least(120, greatest(1, coalesce((private.setting('courier') ->> 'location_fresh_minutes')::integer, 10)))
$$;

-- Distance from the courier's fresh location to the nearest shop of the order that has a location
-- (the shops of the order's parts and the partner pick-up shop). Null when either side is unknown.
create or replace function private.courier_shop_km(p_order uuid, p_courier uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select min(private.distance_km(cp.last_lat, cp.last_lng, s.lat, s.lng))
    from public.courier_profiles cp
    join public.partner_shops s on s.lat is not null and s.lng is not null
     and (s.id in (select sp.shop_id from public.order_shop_parts sp where sp.order_id = p_order and sp.status <> 'cancelled')
          or s.id = (select o.partner_shop_id from public.orders o where o.id = p_order))
   where cp.profile_id = p_courier and cp.last_lat is not null
     and cp.last_located_at >= now() - make_interval(mins => private.location_fresh_minutes())
$$;

create or replace function private.courier_idle_since(p_courier uuid)
returns timestamptz language sql stable security definer set search_path = '' as $$
  select greatest((select cp.on_duty_since from public.courier_profiles cp where cp.profile_id = p_courier),
                  (select max(o.courier_assigned_at) from public.orders o where o.courier_id = p_courier),
                  (select max(o.delivered_at) from public.orders o where o.courier_id = p_courier))
$$;

revoke all on function private.distance_km(double precision, double precision, double precision, double precision) from public, anon, authenticated;
revoke all on function private.idle_priority_minutes() from public, anon, authenticated;
revoke all on function private.location_fresh_minutes() from public, anon, authenticated;
revoke all on function private.courier_shop_km(uuid, uuid) from public, anon, authenticated;
revoke all on function private.courier_idle_since(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- courier location
create or replace function public.courier_set_location(p_lat double precision, p_lng double precision, p_accuracy integer default null)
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
     or (p_accuracy is not null and p_accuracy not between 0 and 100000) then
    perform private.app_error('invalid_request');
  end if;
  select * into cp from public.courier_profiles where profile_id = v_uid;
  -- Only while on duty, and at most every 15 seconds (the app sends about once a minute).
  if cp.profile_id is null or not cp.on_duty or cp.last_located_at > now() - interval '15 seconds' then return false; end if;
  update public.courier_profiles set last_lat = p_lat, last_lng = p_lng, last_accuracy_m = p_accuracy, last_located_at = now()
   where profile_id = v_uid;
  return true;
end;
$$;
revoke all on function public.courier_set_location(double precision, double precision, integer) from public, anon;
grant execute on function public.courier_set_location(double precision, double precision, integer) to authenticated;

-- Off duty → the location is removed (it is only for finding nearby orders while working).
create or replace function private.courier_clear_location()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not new.on_duty then
    new.last_lat := null; new.last_lng := null; new.last_accuracy_m := null; new.last_located_at := null;
  end if;
  return new;
end;
$$;
revoke all on function private.courier_clear_location() from public, anon, authenticated;
drop trigger if exists courier_profiles_clear_location on public.courier_profiles;
create trigger courier_profiles_clear_location before insert or update of on_duty on public.courier_profiles
  for each row execute function private.courier_clear_location();

-- ---------------------------------------------------------------- shop location
create or replace function private.save_shop_location(p_shop uuid, p_lat double precision, p_lng double precision, p_label text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_label text := nullif(btrim(coalesce(p_label, '')), '');
begin
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180
     or char_length(coalesce(v_label, '')) > 300 then
    perform private.app_error('invalid_request');
  end if;
  update public.partner_shops
     set lat = p_lat, lng = p_lng, location_label = v_label, location_set_at = now(), location_set_by = (select auth.uid()),
         -- the checkout "Open map" link follows the saved location
         map_url = 'https://www.google.com/maps/search/?api=1&query=' || round(p_lat::numeric, 6) || ',' || round(p_lng::numeric, 6),
         updated_at = now()
   where id = p_shop;
  if not found then perform private.app_error('not_found'); end if;
  perform private.audit('shop_location_set', 'partner_shop', p_shop::text, null, null,
    jsonb_build_object('lat', round(p_lat::numeric, 6), 'lng', round(p_lng::numeric, 6), 'label', v_label));
end;
$$;
revoke all on function private.save_shop_location(uuid, double precision, double precision, text) from public, anon, authenticated;

-- Business app: the shop owner (not agents).
create or replace function public.merchant_set_shop_location(p_lat double precision, p_lng double precision, p_label text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.save_shop_location(private.shop_owner_required(), p_lat, p_lng, p_label);
end;
$$;
revoke all on function public.merchant_set_shop_location(double precision, double precision, text) from public, anon;
grant execute on function public.merchant_set_shop_location(double precision, double precision, text) to authenticated;

-- Admin → Partner shops.
create or replace function public.admin_set_shop_location(p_shop uuid, p_lat double precision, p_lng double precision, p_label text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_permission('partners.manage');
  perform private.save_shop_location(p_shop, p_lat, p_lng, p_label);
end;
$$;
revoke all on function public.admin_set_shop_location(uuid, double precision, double precision, text) from public, anon;
grant execute on function public.admin_set_shop_location(uuid, double precision, double precision, text) to authenticated;

-- partner_me: + the saved location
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
      'lat', s.lat, 'lng', s.lng, 'location_label', s.location_label, 'location_set_at', s.location_set_at,
      'slug', s.slug, 'is_owner', (select ps.is_owner from public.partner_staff ps where ps.profile_id = v_uid),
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

-- ---------------------------------------------------------------- ringing order
create or replace function private.offer_next_courier(p_order_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.orders;
  v_courier uuid;
  v_km numeric;
  v_secs integer := private.ring_seconds();
  v_idle integer := private.idle_priority_minutes();
  v_new boolean;
  r record;
begin
  select * into v from public.orders where id = p_order_id for update;
  if not found or v.courier_id is not null or v.payment_status <> 'verified' or v.status not in ('confirmed', 'processing')
     or (v.fulfillment_method <> 'delivery' and v.partner_shop_id is null)
     or private.order_waiting_for_shops(v.id)
     or exists (select 1 from public.courier_offers where order_id = v.id and status = 'ringing') then
    return null;
  end if;
  -- free first; then idle too long (longest first); then nearest to the shop; no fresh location last.
  select x.courier_id, x.km into v_courier, v_km
    from (select c.courier_id, c.active, private.courier_idle_since(c.courier_id) as idle_since, private.courier_shop_km(v.id, c.courier_id) as km
            from private.couriers_for_order(v) c
           where not exists (select 1 from public.courier_offers f where f.order_id = v.id and f.courier_id = c.courier_id and f.round = v.courier_search_round)) x
   order by (x.active > 0),
            (v_idle > 0 and coalesce(x.idle_since <= now() - make_interval(mins => v_idle), true)) desc,
            case when v_idle > 0 and coalesce(x.idle_since <= now() - make_interval(mins => v_idle), true) then x.idle_since end asc nulls first,
            x.km asc nulls last,
            x.idle_since asc nulls first
   limit 1;
  if v_courier is not null then
    insert into public.courier_offers (order_id, courier_id, round, expires_at, distance_km)
    values (v.id, v_courier, v.courier_search_round, now() + make_interval(secs => v_secs), v_km);
    perform private.notify_courier(v_courier, 'offer', 'Delivery request: ' || v.order_number,
      coalesce(v.city, '') || coalesce(' — ' || (v.partner_snapshot ->> 'name'), '')
        || coalesce(' — ' || v_km || ' km from you to the shop', '')
        || ' — accept within ' || (v_secs / 60) || ' min in the courier app.', v.id);
    update public.orders set courier_search_failed_at = null where id = v.id and courier_search_failed_at is not null;
    return v_courier;
  end if;
  -- Nobody left to ring: alert the operations team once per round; any courier on duty there may still take it.
  v_new := v.courier_search_failed_at is null;
  update public.orders set courier_search_failed_at = coalesce(courier_search_failed_at, now()) where id = v.id;
  if v_new then
    perform private.enqueue_notification('ops_no_courier', 'ops_no_courier:' || v.id || ':' || v.courier_search_round,
      private.ops_order_details(v.id, jsonb_build_object('rung', (select count(*) from public.courier_offers where order_id = v.id and round = v.courier_search_round))));
    for r in select c.courier_id from private.couriers_for_order(v) c loop
      perform private.notify_courier(r.courier_id, 'available', 'Open delivery: ' || v.order_number, coalesce(v.city, '') || ' — tap Take it in Deliveries.', v.id);
    end loop;
    perform private.delivery_event(v, 'open', jsonb_build_object('shop', v.partner_snapshot ->> 'name'));
  end if;
  return null;
end;
$$;

-- courier app: the offer shows the distance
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
    select f.id, o.id, o.order_number::text, o.city, o.partner_snapshot ->> 'name', coalesce(o.delivery_fee_full_etb, o.delivery_fee_etb),
           (select count(*)::int from public.order_shop_parts sp where sp.order_id = o.id and sp.status <> 'cancelled'),
           f.expires_at, greatest(0, extract(epoch from f.expires_at - now()))::int, f.distance_km
      from public.courier_offers f join public.orders o on o.id = f.order_id
     where f.courier_id = (select auth.uid()) and f.status = 'ringing' and f.expires_at > now()
     order by f.expires_at;
end;
$$;
revoke all on function public.courier_offers_me() from public, anon;
grant execute on function public.courier_offers_me() to authenticated;

-- admin order page: who was rung, and how far they were
create or replace function public.admin_order_offers(p_order uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.can_view_order(p_order) then perform private.app_error('not_found'); end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('courier', p.full_name, 'status', f.status, 'round', f.round, 'offered_at', f.offered_at,
             'expires_at', f.expires_at, 'answered_at', f.answered_at, 'reason', f.reason, 'distance_km', f.distance_km) order by f.offered_at desc)
      from public.courier_offers f join public.profiles p on p.id = f.courier_id where f.order_id = p_order), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------- settings
create or replace function public.order_flow_settings()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('ring_minutes', private.ring_seconds() / 60,
    'shop_accept_hours', least(72, greatest(1, coalesce((private.setting('order_flow') ->> 'shop_accept_hours')::integer, 6))),
    'idle_priority_minutes', private.idle_priority_minutes(), 'location_fresh_minutes', private.location_fresh_minutes())
$$;

create or replace function public.admin_set_courier_dispatch(p_idle_minutes integer, p_fresh_minutes integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_permission('orders.manage');
  if p_idle_minutes is null or p_idle_minutes not between 0 and 600 or p_fresh_minutes is null or p_fresh_minutes not between 1 and 120 then
    perform private.app_error('invalid_request');
  end if;
  update public.website_settings set value = value || jsonb_build_object('idle_priority_minutes', p_idle_minutes, 'location_fresh_minutes', p_fresh_minutes)
   where key = 'courier';
  perform private.audit('courier_dispatch_set', 'website_settings', 'courier', null, null,
    jsonb_build_object('idle_priority_minutes', p_idle_minutes, 'location_fresh_minutes', p_fresh_minutes));
end;
$$;
revoke all on function public.admin_set_courier_dispatch(integer, integer) from public, anon;
grant execute on function public.admin_set_courier_dispatch(integer, integer) to authenticated;

-- Staff who manage couriers (same people who can read courier_profiles): where are the couriers on duty.
create or replace function public.admin_courier_locations()
returns table (courier_id uuid, member_id text, full_name text, lat double precision, lng double precision, accuracy_m integer,
               located_at timestamptz, fresh boolean, active bigint, idle_since timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_view('couriers.manage');
  return query
    select p.id, private.member_of(p.id), p.full_name, cp.last_lat, cp.last_lng, cp.last_accuracy_m, cp.last_located_at,
           coalesce(cp.last_located_at >= now() - make_interval(mins => private.location_fresh_minutes()), false),
           (select count(*) from public.orders o where o.courier_id = p.id and o.status in ('confirmed', 'processing', 'out_for_delivery')),
           private.courier_idle_since(p.id)
      from public.courier_profiles cp join public.profiles p on p.id = cp.profile_id
     where cp.on_duty and p.is_active and p.removed_at is null
     order by p.full_name;
end;
$$;
revoke all on function public.admin_courier_locations() from public, anon;
grant execute on function public.admin_courier_locations() to authenticated;
