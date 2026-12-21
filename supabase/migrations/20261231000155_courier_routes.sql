-- 0155: Admin → Couriers & delivery → Map shows each courier's way to the shop(s) they still have to collect from.
--   For every courier on duty with a location: their assigned orders not picked up yet, and the order's shops
--   (with a saved location) whose part is not collected or cancelled, with the straight-line km. The admin page
--   draws the road route (or a straight line when no route is found). Only staff who manage couriers.
-- Re-runnable.

create or replace function public.admin_courier_routes()
returns table (courier_id uuid, order_id uuid, order_number text, shop_id uuid, shop_name text,
               shop_lat double precision, shop_lng double precision, part_status text, distance_km numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_view('couriers.manage');
  return query
    select o.courier_id, o.id, o.order_number, s.id, s.name, s.lat, s.lng, sp.status,
           private.distance_km(cp.last_lat, cp.last_lng, s.lat, s.lng)
      from public.orders o
      join public.courier_profiles cp on cp.profile_id = o.courier_id and cp.on_duty and cp.last_lat is not null and cp.last_lng is not null
      join public.profiles p on p.id = o.courier_id and p.is_active and p.removed_at is null
      join public.order_shop_parts sp on sp.order_id = o.id and sp.status not in ('collected', 'cancelled')
      join public.partner_shops s on s.id = sp.shop_id and s.lat is not null and s.lng is not null
     where o.status in ('confirmed', 'processing') and o.picked_up_at is null
     order by o.courier_id, private.distance_km(cp.last_lat, cp.last_lng, s.lat, s.lng), o.order_number;
end;
$$;
revoke all on function public.admin_courier_routes() from public, anon;
grant execute on function public.admin_courier_routes() to authenticated;
