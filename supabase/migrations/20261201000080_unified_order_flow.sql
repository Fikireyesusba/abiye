-- =============================================================================
-- 0080 ONE ORDER FLOW (admin order page → courier app → partner shop app)
--   Paid → "Start preparing" (a staff member is assigned) → "Ready — hand to courier" (a courier is required;
--   chosen automatically at payment or picked here) → the courier picks it up in the app (only once it is
--   ready) → delivered with the customer's PIN / handed to the partner shop (PINs) → collected (customer PIN).
--   Shop pickup (our shop): Paid → Start preparing → Ready for pickup → Collected.
--   The office cannot move a delivery forward by hand once it is with the courier; it can cancel, or change
--   the courier while it waits for pickup. Couriers and partner shops see the order number and the customer's
--   name and phone (no products or prices).
-- =============================================================================

alter table public.orders add column if not exists ready_at timestamptz;
-- Orders already with a courier (on the way or further) count as ready.
update public.orders set ready_at = coalesce(picked_up_at, courier_assigned_at, updated_at)
 where ready_at is null and status in ('out_for_delivery', 'ready_for_pickup', 'completed') and (fulfillment_method = 'delivery' or partner_shop_id is not null);

-- ------------------------------------------------------------ office: start preparing (a staff member takes it)
create or replace function public.admin_start_preparing(p_order_id uuid, p_staff uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.orders;
  v_manager boolean := private.has_permission('orders.manage');
  v_name text;
begin
  if not (v_manager or private.has_permission('orders.update_fulfillment')) then perform private.app_error('forbidden'); end if;
  if not private.can_view_order(p_order_id) then perform private.app_error('not_found'); end if;
  select * into v from public.orders where id = p_order_id for update;
  if not found then perform private.app_error('not_found'); end if;
  if v.status <> 'confirmed' or v.payment_status <> 'verified' then perform private.app_error('invalid_transition'); end if;
  -- Staff without orders.manage can only take it themselves.
  if p_staff is null or (not v_manager and p_staff <> (select auth.uid())) then perform private.app_error('staff_required'); end if;
  select p.full_name into v_name from public.profiles p join public.admin_roles r on r.id = p.role_id
   where p.id = p_staff and p.is_active and p.removed_at is null and r.key not in ('courier', 'partner');
  if v_name is null then perform private.app_error('invalid_assignee'); end if;
  perform private.set_status_note('Being prepared by ' || v_name);
  update public.orders set assigned_to = p_staff, status = 'processing' where id = v.id;
  perform private.audit('order_preparing', 'order', v.id::text, null, null,
    jsonb_build_object('order_number', v.order_number, 'staff_user_id', private.member_of(p_staff)));
end;
$$;

-- ------------------------------------------------------------ office: ready (delivery / partner shop: a courier is required)
create or replace function public.admin_mark_ready(p_order_id uuid, p_courier uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.orders;
  v_courier uuid;
begin
  if not (private.has_permission('orders.manage') or private.has_permission('orders.update_fulfillment')) then perform private.app_error('forbidden'); end if;
  if not private.can_view_order(p_order_id) then perform private.app_error('not_found'); end if;
  select * into v from public.orders where id = p_order_id for update;
  if not found then perform private.app_error('not_found'); end if;
  if v.status <> 'processing' or v.ready_at is not null then perform private.app_error('invalid_transition'); end if;
  if v.fulfillment_method = 'pickup' and v.partner_shop_id is null then
    -- Our own shop: ready for the customer to collect.
    perform private.set_status_note('Ready for pickup at the shop');
    update public.orders set status = 'ready_for_pickup', ready_at = now() where id = v.id;
    perform private.audit('order_ready', 'order', v.id::text, null, null, jsonb_build_object('order_number', v.order_number));
    return;
  end if;
  v_courier := coalesce(p_courier, v.courier_id);
  if v_courier is null then perform private.app_error('courier_required'); end if;
  if v_courier is distinct from v.courier_id then
    perform private.assign_courier(v.id, v_courier);
  end if;
  perform private.set_status_note('Packed — ready for the courier');
  update public.orders set ready_at = now() where id = v.id returning * into v;
  perform private.notify_courier(v.courier_id, 'assigned', 'Ready for pickup: ' || v.order_number,
    'Packed and waiting for you at the office' || coalesce(' — to ' || nullif(v.partner_snapshot ->> 'name', ''), coalesce(' — ' || v.city, '')), v.id);
  perform private.audit('order_ready', 'order', v.id::text, null, null,
    jsonb_build_object('order_number', v.order_number, 'courier_user_id', private.member_of(v.courier_id)));
  perform private.delivery_event(v, 'ready');
end;
$$;

-- ------------------------------------------------------------ status changes by hand: only what the apps do not do
create or replace function public.admin_update_order_status(p_order_id uuid, p_status public.order_status, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
  v_note  text := nullif(btrim(coalesce(p_note, '')), '');
  v_ok    boolean;
  -- Delivery and partner-shop orders move forward only through "Ready" + the courier / Business apps.
  v_app   boolean;
begin
  if not private.can_view_order(p_order_id) then perform private.app_error('not_found'); end if;
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then perform private.app_error('not_found'); end if;
  v_app := v_order.fulfillment_method = 'delivery' or v_order.partner_shop_id is not null;

  v_ok := case
    when p_status = 'cancelled' then v_order.status in
      ('awaiting_payment', 'payment_rejected', 'pending_verification', 'confirmed', 'processing', 'out_for_delivery', 'ready_for_pickup')
    when v_order.status = 'confirmed' then p_status = 'processing' and v_order.assigned_to is not null
    when v_order.status = 'processing' then p_status = 'ready_for_pickup' and not v_app
    when v_order.status = 'ready_for_pickup' then p_status = 'completed' and not v_app
    else false
  end;
  if not v_ok then
    if v_order.status = 'confirmed' and p_status = 'processing' then perform private.app_error('staff_required'); end if;
    perform private.app_error('invalid_transition', v_order.status::text || '->' || p_status::text || case when v_app then ' (courier app)' else '' end);
  end if;

  if p_status = 'cancelled' then
    perform private.require_permission('orders.manage');
    if v_note is null then perform private.app_error('note_required'); end if;
    perform private.release_order_stock(v_order.id);
    update public.printing_jobs set status = 'cancelled'
     where order_id = v_order.id and status not in ('completed', 'cancelled');
    perform private.enqueue_notification('order_cancelled', 'order_cancelled:' || v_order.id,
      jsonb_build_object('order_number', v_order.order_number, 'note', v_note,
                         'refund_required', v_order.payment_status = 'verified'));
    if v_order.courier_id is not null then
      perform private.notify_courier(v_order.courier_id, 'cancelled', 'Cancelled: ' || v_order.order_number,
        'Cancelled by the office: ' || left(v_note, 200) || case when v_order.status in ('out_for_delivery', 'ready_for_pickup') then ' — bring the parcel back to the office.' else '' end, v_order.id);
    end if;
    if v_order.courier_id is not null or v_order.partner_shop_id is not null then
      perform private.delivery_event(v_order, 'cancelled', jsonb_build_object('reason', v_note, 'shop', v_order.partner_snapshot ->> 'name', 'was', v_order.status));
    end if;
  elsif not (private.has_permission('orders.manage') or private.has_permission('orders.update_fulfillment')) then
    perform private.app_error('forbidden', 'orders.update_fulfillment');
  end if;

  perform private.set_status_note(v_note);
  update public.orders
     set status = p_status,
         ready_at = case when p_status = 'ready_for_pickup' then coalesce(ready_at, now()) else ready_at end,
         cancelled_at = case when p_status = 'cancelled' then now() else cancelled_at end
   where id = v_order.id;

  perform private.audit('order_status', 'order', v_order.id::text,
    jsonb_build_object('status', v_order.status), jsonb_build_object('status', p_status, 'note', v_note));
end;
$$;

-- ------------------------------------------------------------ courier: pick up only once packed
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
  if v.ready_at is null then perform private.app_error('order_not_ready'); end if;
  perform private.set_status_note('Picked up by the courier');
  update public.orders set status = 'out_for_delivery', picked_up_at = now(), delivery_failed_at = null, delivery_fail_reason = null
   where id = v.id returning * into v;
  perform private.audit('delivery_picked_up', 'order', v.id::text, null, null, jsonb_build_object('order_number', v.order_number));
  perform private.delivery_event(v, 'picked_up');
end;
$$;

-- ------------------------------------------------------------ courier and Business app lists: customer name and phone; packed or not
drop function if exists public.courier_deliveries();
create function public.courier_deliveries()
returns table (order_id uuid, order_number text, status text, customer_name text, customer_phone text, city text,
               address_line text, delivery_instructions text, assigned_at timestamptz,
               picked_up_at timestamptz, delivered_at timestamptz, fail_reason text, active boolean,
               partner_shop text, partner_phone text, partner_landmark text, partner_map_url text, partner_hours text,
               handoff_code text, handoff_courier_done boolean, handoff_shop_done boolean, cancel_note text, ready boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_permission('deliveries.own');
  return query
    select o.id, o.order_number::text, o.status::text,
           case when a or o.status = 'cancelled' then o.customer_name end,
           case when a then o.customer_phone end, o.city,
           case when a then case when o.partner_shop_id is null then o.address_line else o.partner_snapshot ->> 'address_line' end end,
           case when a and o.partner_shop_id is null then o.delivery_instructions end,
           o.courier_assigned_at, o.picked_up_at, coalesce(o.at_shop_at, o.delivered_at, o.cancelled_at), o.delivery_fail_reason, a,
           o.partner_snapshot ->> 'name', case when a then o.partner_snapshot ->> 'phone' end, case when a then o.partner_snapshot ->> 'landmark' end,
           case when a then o.partner_snapshot ->> 'map_url' end, case when a then o.partner_snapshot ->> 'opening_hours' end,
           case when a and o.status = 'out_for_delivery' then o.handoff_courier_code end,
           o.handoff_courier_at is not null, o.handoff_shop_at is not null,
           case when o.status = 'cancelled' then (select h.note from public.order_status_history h where h.order_id = o.id and h.to_status = 'cancelled' order by h.created_at desc limit 1) end,
           o.ready_at is not null
      from public.orders o
      cross join lateral (select o.status in ('confirmed', 'processing', 'out_for_delivery') as a) x
     where o.courier_id = (select auth.uid())
       and (a or coalesce(o.at_shop_at, o.delivered_at, o.cancelled_at) > now() - interval '24 hours')
     order by a desc, o.courier_assigned_at;
end;
$$;
revoke all on function public.courier_deliveries() from public, anon;
grant execute on function public.courier_deliveries() to authenticated;

drop function if exists public.partner_orders();
create function public.partner_orders()
returns table (order_id uuid, order_number text, status text, stage text, customer_name text, customer_phone text,
               courier_name text, courier_phone text, shop_code text, shop_confirmed boolean, courier_confirmed boolean, handoff_locked boolean,
               pin_locked boolean, paid_at timestamptz, at_shop_at timestamptz, collected_at timestamptz, cancel_note text, cancelled_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_shop uuid := private.partner_shop_required();
begin
  return query
    select o.id, o.order_number::text, o.status::text, st,
           case when st <> 'collected' then o.customer_name end,
           case when st in ('expected', 'incoming', 'at_shop') then o.customer_phone end,
           case when st in ('expected', 'incoming') then cpr.full_name end,
           case when st in ('expected', 'incoming') then cp.phone end,
           case when st = 'incoming' then o.handoff_shop_code end,
           o.handoff_shop_at is not null, o.handoff_courier_at is not null, o.handoff_tries >= 5,
           o.delivery_code_tries >= 5, o.payment_verified_at, o.at_shop_at, case when st = 'collected' then o.delivered_at end,
           case when st = 'cancelled' then (select h.note from public.order_status_history h where h.order_id = o.id and h.to_status = 'cancelled' order by h.created_at desc limit 1) end,
           o.cancelled_at
      from public.orders o
      cross join lateral (select case when o.status = 'out_for_delivery' then 'incoming' when o.status = 'ready_for_pickup' then 'at_shop'
                                      when o.status = 'completed' then 'collected' when o.status = 'cancelled' then 'cancelled' else 'expected' end as st) x
      left join public.profiles cpr on cpr.id = o.courier_id
      left join public.courier_profiles cp on cp.profile_id = o.courier_id
     where o.partner_shop_id = v_shop and o.payment_status in ('verified', 'refunded')
       and (o.status in ('confirmed', 'processing', 'out_for_delivery', 'ready_for_pickup')
            or (o.status = 'completed' and o.delivered_at > now() - interval '7 days')
            or (o.status = 'cancelled' and o.cancelled_at > now() - interval '7 days'))
     order by case st when 'cancelled' then 0 when 'incoming' then 1 when 'at_shop' then 2 when 'expected' then 3 else 4 end, o.payment_verified_at;
end;
$$;
revoke all on function public.partner_orders() from public, anon;
grant execute on function public.partner_orders() to authenticated;

-- ------------------------------------------------------------ late: "not picked up" counts from when it is ready
create or replace function private.delivery_overdue()
returns table (order_id uuid, order_number text, kind text, since timestamptz, hours numeric, courier_id uuid, city text, shop text)
language sql
stable
security definer
set search_path = ''
as $$
  with o as (
    select o.*, (o.partner_shop_id is not null) as at_partner from public.orders o
     where o.payment_status = 'verified' and (o.fulfillment_method = 'delivery' or o.partner_shop_id is not null)
       and o.status in ('confirmed', 'processing', 'out_for_delivery', 'ready_for_pickup')
  ), k as (
    select o.id, o.order_number::text, 'not_dispatched'::text as kind, o.payment_verified_at as since, o.courier_id, o.city, o.partner_snapshot ->> 'name' as shop,
           private.monitor_setting('dispatch_wait_hours', 2) as limit_h
      from o where o.status in ('confirmed', 'processing') and o.courier_id is null and o.payment_verified_at is not null
    union all
    -- Not picked up: counted from when the order is packed and the courier is assigned (whichever is later).
    select o.id, o.order_number::text, 'not_picked_up', greatest(o.courier_assigned_at, o.ready_at), o.courier_id, o.city, o.partner_snapshot ->> 'name',
           private.monitor_setting('pickup_hours', 2)
      from o where o.status in ('confirmed', 'processing') and o.courier_id is not null and o.courier_assigned_at is not null and o.ready_at is not null
    union all
    select o.id, o.order_number::text, 'delivery_late', o.picked_up_at, o.courier_id, o.city, o.partner_snapshot ->> 'name',
           private.monitor_setting('delivery_hours', 6)
      from o where o.status = 'out_for_delivery' and o.picked_up_at is not null
    union all
    select o.id, o.order_number::text, 'not_collected', o.at_shop_at, o.courier_id, o.city, o.partner_snapshot ->> 'name',
           private.monitor_setting('shop_collect_days', 3) * 24
      from o where o.status = 'ready_for_pickup' and o.at_partner and o.at_shop_at is not null
  )
  select k.id, k.order_number, k.kind, k.since, round(extract(epoch from now() - k.since)::numeric / 3600, 1), k.courier_id, k.city, k.shop
    from k where k.since < now() - make_interval(secs => (k.limit_h * 3600)::double precision)
   order by k.since
$$;

revoke all on function public.admin_start_preparing(uuid, uuid) from public, anon;
revoke all on function public.admin_mark_ready(uuid, uuid) from public, anon;
grant execute on function public.admin_start_preparing(uuid, uuid) to authenticated;
grant execute on function public.admin_mark_ready(uuid, uuid) to authenticated;
