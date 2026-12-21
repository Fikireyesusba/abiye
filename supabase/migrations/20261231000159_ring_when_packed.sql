-- 0159: couriers are rung only when the order is packed (every shop marked it ready), not when the shops accept.
-- The courier app's Home then routes the courier to the next shop (courier_next_stop).

-- "Waiting for the shops" now means: not packed at every shop yet (a part still waiting or preparing).
-- Used by the ringing (offer_next_courier), the open list (courier_available, and so courier_take) and staff re-ring.
create or replace function private.order_waiting_for_shops(p_order uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.order_shop_parts where order_id = p_order and status in ('waiting', 'preparing'))
$$;
revoke all on function private.order_waiting_for_shops(uuid) from public, anon, authenticated;

-- Every shop accepted → the customer is told (no ringing here any more: that starts when the order is packed).
create or replace function private.after_shop_accept(p_order uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.orders;
begin
  select * into v from public.orders where id = p_order for update;
  if v.shops_accepted_at is not null
     or exists (select 1 from public.order_shop_parts where order_id = v.id and status in ('waiting', 'preparing', 'ready') and accepted_at is null)
     or not exists (select 1 from public.order_shop_parts where order_id = v.id and status <> 'cancelled') then
    return;
  end if;
  update public.orders set shops_accepted_at = now() where id = v.id;
  perform private.enqueue_customer_push('customer_order_accepted', 'accepted:' || v.id, v.user_id,
    jsonb_build_object('order_id', v.id, 'order_number', v.order_number, 'locale', v.locale));
end;
$$;
revoke all on function private.after_shop_accept(uuid) from public, anon, authenticated;

-- Packed: the last shop to pack starts the courier search.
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
  -- 0159: couriers are rung only now — once every shop has packed its part.
  if v.courier_id is null and v.collect_shop_id is null and (v.fulfillment_method = 'delivery' or v.partner_shop_id is not null)
     and not private.order_waiting_for_shops(v.id) then
    perform private.start_courier_search(v.id);
  end if;
end;
$function$;

-- Staff "Ring couriers": only once the order is packed.
create or replace function public.admin_ring_couriers(p_order uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.orders;
begin
  perform private.require_permission('orders.manage');
  select * into v from public.orders where id = p_order for update;
  if not found then perform private.app_error('not_found'); end if;
  if v.courier_id is not null or v.payment_status <> 'verified' or v.status not in ('confirmed', 'processing')
     or (v.fulfillment_method <> 'delivery' and v.partner_shop_id is null) then
    perform private.app_error('invalid_transition');
  end if;
  if exists (select 1 from public.order_shop_parts where order_id = v.id and status in ('waiting', 'preparing') and accepted_at is null) then
    perform private.app_error('shop_not_accepted');
  end if;
  if private.order_waiting_for_shops(v.id) then perform private.app_error('order_not_ready'); end if;
  update public.courier_offers set status = 'cancelled', answered_at = now() where order_id = v.id and status = 'ringing';
  update public.orders set courier_search_round = courier_search_round + 1, courier_search_failed_at = null where id = v.id;
  perform private.audit('courier_ring_restarted', 'order', v.id::text, null, null, jsonb_build_object('order_number', v.order_number));
  return private.offer_next_courier(v.id);
end;
$$;
revoke all on function public.admin_ring_couriers(uuid) from public, anon;
grant execute on function public.admin_ring_couriers(uuid) to authenticated;

-- Courier app Home: where to go next — the nearest packed shop still to collect from, else (on the way) the pick-up shop.
create or replace function public.courier_next_stop()
returns table (order_id uuid, order_number text, kind text, name text, lat double precision, lng double precision, address_line text, landmark text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  cp public.courier_profiles;
begin
  perform private.require_view('deliveries.own');
  select * into cp from public.courier_profiles where profile_id = v_uid;
  return query
    select x.id, x.num, x.kind, x.name, x.lat, x.lng, x.address_line, x.landmark
      from (
        select o.id, o.order_number::text as num, 'collect'::text as kind, s.name, s.lat, s.lng, s.address_line, s.landmark, 0 as pri, o.ready_at as since
          from public.orders o
          join public.order_shop_parts sp on sp.order_id = o.id and sp.status = 'ready'
          join public.partner_shops s on s.id = sp.shop_id
         where o.courier_id = v_uid and o.status in ('confirmed', 'processing') and s.lat is not null and s.lng is not null
        union all
        select o.id, o.order_number::text, 'deliver'::text, s.name, s.lat, s.lng, s.address_line, s.landmark, 1, o.picked_up_at
          from public.orders o
          join public.partner_shops s on s.id = o.partner_shop_id
         where o.courier_id = v_uid and o.status = 'out_for_delivery' and s.lat is not null and s.lng is not null
      ) x
     order by x.pri,
              case when cp.last_lat is not null and cp.last_lng is not null then private.distance_km(cp.last_lat, cp.last_lng, x.lat, x.lng) end asc nulls last,
              x.since asc nulls last
     limit 1;
end;
$$;
revoke all on function public.courier_next_stop() from public, anon;
grant execute on function public.courier_next_stop() to authenticated;

-- Courier app: also the last position this phone sent (to draw the route to the next stop).
create or replace function public.courier_location_me()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_view('deliveries.own');
  return (select jsonb_build_object('on_duty', coalesce(cp.on_duty, false), 'device', cp.duty_device, 'located_at', cp.last_located_at,
            'fresh', coalesce(cp.last_located_at >= now() - make_interval(mins => private.location_fresh_minutes()), false),
            'radius_km', private.courier_radius_km(), 'lat', cp.last_lat, 'lng', cp.last_lng)
            from (select 1) one left join public.courier_profiles cp on cp.profile_id = (select auth.uid()));
end;
$$;
revoke all on function public.courier_location_me() from public, anon;
grant execute on function public.courier_location_me() to authenticated;
