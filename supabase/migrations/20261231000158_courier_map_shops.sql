-- 0158: courier app home map — the shops couriers collect from or deliver to (active shops with a saved location).
-- Only couriers (deliveries.own); no phone numbers or money, just what a map pin needs.
create or replace function public.courier_map_shops()
returns table (id uuid, name text, lat double precision, lng double precision, address_line text, landmark text, sells boolean, is_pickup boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_view('deliveries.own');
  return query
    select s.id, s.name, s.lat, s.lng, s.address_line, s.landmark, s.sells, s.is_pickup
      from public.partner_shops s
     where s.is_active and s.lat is not null and s.lng is not null and (s.sells or s.is_pickup)
     order by s.name
     limit 500;
end;
$$;
revoke all on function public.courier_map_shops() from public, anon;
grant execute on function public.courier_map_shops() to authenticated;
