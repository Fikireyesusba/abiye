-- 0139: the order flow the owner described.
--   1. Payment approved (Finance for bank transfer, automatically for online payment) → every shop in the order gets
--      its part (Telegram + Business app) and must ACCEPT it within N hours (default 6, set by admin). Not accepted in
--      time → the operations team gets a Telegram alert with order, shop and customer details.
--   2. A shop may CANCEL with a written reason: the whole order is cancelled for the customer (with the reason), the
--      operations team gets a Telegram alert (refund to arrange with Finance).
--   3. Only when EVERY shop has accepted, couriers are rung one at a time: on duty, same city, the longest idle first.
--      Each ring lasts N minutes (default 5, set by admin); declined / not answered → the next courier. Nobody left →
--      the operations team is alerted and the order stays open for any courier who comes on duty.
--   4. Abiye's own store (house shop) can have Business app users like any other shop: once it has at least one,
--      its products in an order get a part and go through the same accept / pack / hand-over steps. Until then the
--      office flow stays as it was.
--   5. The customer gets a phone notification when the shops accepted and when a courier is assigned (other steps
--      already had one); a cancellation carries its reason.
--   6. Permission sets: Engineering may change orders; a new "Operations" set can only view them.
-- Re-runnable.

-- ---------------------------------------------------------------- settings
insert into public.website_settings (key, value, is_public) values ('order_flow', '{"shop_accept_hours": 6}'::jsonb, false)
on conflict (key) do nothing;
update public.website_settings set value = jsonb_build_object('ring_seconds', 300) || value where key = 'courier' and not value ? 'ring_seconds';

-- ---------------------------------------------------------------- shop parts: accept / cancel
alter table public.order_shop_parts
  add column if not exists accepted_at timestamptz,
  add column if not exists accepted_by uuid references public.profiles(id) on delete set null,
  add column if not exists accept_due_at timestamptz,
  add column if not exists overdue_alerted_at timestamptz,
  add column if not exists cancel_reason text check (cancel_reason is null or char_length(cancel_reason) <= 300),
  add column if not exists cancelled_by uuid references public.profiles(id) on delete set null;
-- Parts already being prepared before this change count as accepted (no surprise alerts).
update public.order_shop_parts set accepted_at = coalesce(updated_at, now())
 where accepted_at is null and status in ('preparing', 'ready', 'collected');
create index if not exists order_shop_parts_accept_due_idx on public.order_shop_parts (accept_due_at)
  where status = 'preparing' and accepted_at is null;

alter table public.orders
  add column if not exists shops_accepted_at timestamptz,
  add column if not exists courier_search_round integer not null default 0,
  add column if not exists courier_search_failed_at timestamptz;

-- ---------------------------------------------------------------- courier ring offers
create table if not exists public.courier_offers (
  id          uuid primary key default gen_random_uuid(),
  order_id    uuid not null references public.orders(id) on delete cascade,
  courier_id  uuid not null references public.profiles(id) on delete cascade,
  round       integer not null default 0,
  status      text not null default 'ringing' check (status in ('ringing', 'accepted', 'declined', 'expired', 'cancelled')),
  offered_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  answered_at timestamptz,
  reason      text check (reason is null or char_length(reason) <= 300)
);
create index if not exists courier_offers_order_idx on public.courier_offers (order_id, round);
create index if not exists courier_offers_ringing_idx on public.courier_offers (expires_at) where status = 'ringing';
create unique index if not exists courier_offers_one_ringing on public.courier_offers (order_id) where status = 'ringing';
create index if not exists courier_offers_courier_idx on public.courier_offers (courier_id, status);
alter table public.courier_offers enable row level security;
revoke all on public.courier_offers from anon, authenticated;
grant select on public.courier_offers to authenticated;
drop policy if exists courier_offers_own_read on public.courier_offers;
create policy courier_offers_own_read on public.courier_offers for select to authenticated
  using (courier_id = (select auth.uid()));
drop policy if exists courier_offers_staff_read on public.courier_offers;
create policy courier_offers_staff_read on public.courier_offers for select to authenticated
  using ((select private.has_permission('orders.view_all')) or (select private.has_permission('couriers.manage')));

alter table public.courier_notifications drop constraint if exists courier_notifications_kind_check;
alter table public.courier_notifications add constraint courier_notifications_kind_check
  check (kind in ('assigned', 'unassigned', 'payout', 'message', 'available', 'cancelled', 'offer'));

-- ---------------------------------------------------------------- operations Telegram group
create or replace function private.telegram_group(p_event text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_event in ('security_event', 'security_alert', 'admin_action', 'security_test', 'promotion_alert', 'account_pending', 'delivery_pin_alert', 'document_expiry', 'internal_ticket', 'partner_request', 'ticket_level', 'partner_application') then 'security'
    when p_event in ('low_stock', 'out_of_stock', 'stock_test') then 'stock'
    when p_event in ('receipt_record', 'receipts_test', 'excel_export') then 'receipts'
    when p_event in ('delivery_update', 'delivery_test') then 'delivery'
    when p_event in ('support_ticket', 'support_reply', 'support_rating', 'support_test') then 'support'
    when p_event in ('shop_order_paid', 'shop_telegram_test', 'shop_telegram_linked', 'shop_telegram_group_removed') then 'shops'
    when p_event in ('ops_shop_overdue', 'ops_shop_cancelled', 'ops_no_courier', 'operations_test') then 'operations'
    else 'orders'
  end
$$;

-- Everything the operations team needs to act on one order (they call the shop and the customer).
create or replace function private.ops_order_details(p_order uuid, p_extra jsonb default '{}'::jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'order_id', o.id, 'order_number', o.order_number, 'total_etb', o.total_etb,
    'payment_method', o.payment_method, 'paid_at', o.payment_verified_at,
    'fulfillment', o.fulfillment_method, 'city', o.city, 'address', o.address_line,
    'customer_name', o.customer_name, 'customer_phone', o.customer_phone,
    'pickup_shop', o.partner_snapshot ->> 'name',
    'shops', (select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
                'name', s.name, 'phone', s.phone, 'address', s.address_line, 'status', sp.status,
                'accepted', sp.accepted_at is not null, 'subtotal_etb', sp.subtotal_etb,
                'items', (select string_agg(i.quantity || '× ' || i.name_en, ', ' order by i.name_en)
                            from public.order_items i join public.products p on p.id = i.product_id
                           where i.order_id = o.id and p.shop_id = sp.shop_id))) order by s.name)
                from public.order_shop_parts sp join public.partner_shops s on s.id = sp.shop_id where sp.order_id = o.id)
  )) || coalesce(p_extra, '{}'::jsonb)
  from public.orders o where o.id = p_order
$$;
revoke all on function private.ops_order_details(uuid, jsonb) from public, anon, authenticated;

-- Customer phone notification only (the email for these steps would be too many).
create or replace function private.enqueue_customer_push(p_event text, p_dedupe text, p_user uuid, p_payload jsonb)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notifications_outbox (channel, event_type, dedupe_key, payload, recipient_user_id, max_attempts)
  select 'push', p_event, 'push:' || p_dedupe, p_payload, p_user, 4
   where p_user is not null and exists (select 1 from public.push_subscriptions s where s.user_id = p_user)
  on conflict (dedupe_key) do nothing;
$$;
revoke all on function private.enqueue_customer_push(text, text, uuid, jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------- house shop in the Business app
drop trigger if exists partner_staff_not_house on public.partner_staff;

-- The house shop takes part in the shop flow once it has at least one active Business app user.
create or replace function private.house_shop_online()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.partner_staff ps join public.profiles p on p.id = ps.profile_id
                  where ps.shop_id = private.house_shop_id() and p.is_active and p.removed_at is null)
$$;
revoke all on function private.house_shop_online() from public, anon, authenticated;

-- "Own items for the office to handle" = Abiye's products with no house-shop part (older orders, or no house users).
create or replace function private.order_has_own_items(p_order uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.order_items i left join public.products p on p.id = i.product_id
                  where i.order_id = p_order and (i.item_type <> 'product' or p.shop_id = private.house_shop_id()))
     and not exists (select 1 from public.order_shop_parts sp where sp.order_id = p_order and sp.shop_id = private.house_shop_id())
$$;

-- Payment approved: Abiye's own products get a house-shop part (before office staff are assigned: trigger name sorts first).
create or replace function private.house_part_on_payment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.payment_status = 'verified' and old.payment_status is distinct from 'verified' and private.house_shop_online()
     and not exists (select 1 from public.order_shop_parts where order_id = new.id and shop_id = private.house_shop_id()) then
    insert into public.order_shop_parts (order_id, shop_id, subtotal_etb, commission_pct, commission_etb, payout_etb)
    select new.id, private.house_shop_id(), sum(i.line_total_etb), 0, 0, sum(i.line_total_etb)
      from public.order_items i join public.products p on p.id = i.product_id
     where i.order_id = new.id and p.shop_id = private.house_shop_id()
    having count(*) > 0;
  end if;
  return null;
end;
$$;
revoke all on function private.house_part_on_payment() from public, anon, authenticated;
drop trigger if exists orders_a_house_part on public.orders;
create trigger orders_a_house_part after update of payment_status on public.orders
  for each row execute function private.house_part_on_payment();

-- Shop parts can be read by the shop's users (house shop included, not only selling shops).
drop policy if exists order_shop_parts_shop_read on public.order_shop_parts;
create policy order_shop_parts_shop_read on public.order_shop_parts for select to authenticated
  using (shop_id = (select private.my_partner_shop()) and status <> 'waiting');

-- ---------------------------------------------------------------- courier search (ring one at a time)
create or replace function private.order_waiting_for_shops(p_order uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.order_shop_parts where order_id = p_order and status in ('waiting', 'preparing', 'ready') and accepted_at is null)
$$;
revoke all on function private.order_waiting_for_shops(uuid) from public, anon, authenticated;

create or replace function private.ring_seconds()
returns integer
language sql
stable
security definer
set search_path = ''
as $$ select least(1800, greatest(60, coalesce((private.setting('courier') ->> 'ring_seconds')::integer, 300))) $$;
revoke all on function private.ring_seconds() from public, anon, authenticated;

-- Ring the next courier: on duty, same city, never declined / rung for this order in this round; free couriers
-- first, then the one idle the longest (since going on duty or the last delivery given to them).
create or replace function private.offer_next_courier(p_order_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.orders;
  v_courier uuid;
  v_secs integer := private.ring_seconds();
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
  select c.courier_id into v_courier
    from private.couriers_for_order(v) c
    join public.courier_profiles cp on cp.profile_id = c.courier_id
   where not exists (select 1 from public.courier_offers f where f.order_id = v.id and f.courier_id = c.courier_id and f.round = v.courier_search_round)
   order by (c.active > 0),
            greatest(cp.on_duty_since,
                     (select max(o.courier_assigned_at) from public.orders o where o.courier_id = c.courier_id),
                     (select max(o.delivered_at) from public.orders o where o.courier_id = c.courier_id)) asc nulls first
   limit 1;
  if v_courier is not null then
    insert into public.courier_offers (order_id, courier_id, round, expires_at)
    values (v.id, v_courier, v.courier_search_round, now() + make_interval(secs => v_secs));
    perform private.notify_courier(v_courier, 'offer', 'Delivery request: ' || v.order_number,
      coalesce(v.city, '') || coalesce(' — ' || (v.partner_snapshot ->> 'name'), '') || ' — accept within ' || (v_secs / 60) || ' min in the courier app.', v.id);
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
revoke all on function private.offer_next_courier(uuid) from public, anon, authenticated;

create or replace function private.start_courier_search(p_order_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not coalesce((private.setting('courier') ->> 'auto_assign')::boolean, true) then return null; end if;
  return private.offer_next_courier(p_order_id);
end;
$$;
revoke all on function private.start_courier_search(uuid) from public, anon, authenticated;

-- Older callers (admin "Auto-assign", a courier giving a delivery back) now start the ringing instead.
create or replace function private.auto_assign_courier(p_order_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.offer_next_courier(p_order_id);
  return null;
end;
$$;

-- Couriers are no longer given the order at payment: the shops accept first (see order_parts_sync).
drop trigger if exists orders_auto_assign on public.orders;

-- Expired rings → the next courier. Returns how many rings ended.
create or replace function private.expire_courier_offers()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  n integer := 0;
begin
  for r in select id, order_id from public.courier_offers where status = 'ringing' and expires_at <= now()
            order by expires_at limit 50 for update skip locked loop
    update public.courier_offers set status = 'expired', answered_at = now() where id = r.id;
    perform private.offer_next_courier(r.order_id);
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke all on function private.expire_courier_offers() from public, anon, authenticated;

-- ---------------------------------------------------------------- payment approved / cancelled / completed
create or replace function private.order_parts_sync()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hours integer := least(72, greatest(1, coalesce((private.setting('order_flow') ->> 'shop_accept_hours')::integer, 6)));
begin
  if new.payment_status = 'verified' and old.payment_status is distinct from 'verified' then
    update public.order_shop_parts set status = 'preparing', handoff_code = lpad((floor(random() * 10000))::int::text, 4, '0'),
           accept_due_at = now() + make_interval(hours => v_hours)
     where order_id = new.id and status = 'waiting';
    -- No shop has to accept (older orders, Abiye's own products handled at the office): ring couriers now.
    if new.status in ('confirmed', 'processing') and not private.order_waiting_for_shops(new.id) then
      perform private.start_courier_search(new.id);
    end if;
  end if;
  if new.status = 'cancelled' and old.status <> 'cancelled' then
    update public.order_shop_parts set status = 'cancelled' where order_id = new.id and status <> 'cancelled';
    update public.courier_offers set status = 'cancelled', answered_at = now() where order_id = new.id and status = 'ringing';
  end if;
  if new.status = 'completed' and old.status <> 'completed' then
    insert into public.partner_earnings (shop_id, order_id, order_number, amount_etb, kind)
    select shop_id, new.id, new.order_number, payout_etb, 'sale' from public.order_shop_parts
     where order_id = new.id and status <> 'cancelled' and shop_id is distinct from private.house_shop_id()
    on conflict (order_id, shop_id, kind) where order_id is not null do nothing;
  end if;
  return null;
end;
$$;

-- Customer: a phone notification when a courier is assigned (any way: accepted ring, taken from the list, by staff).
create or replace function private.customer_courier_push()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.courier_id is not null and old.courier_id is distinct from new.courier_id and new.status in ('confirmed', 'processing') then
    perform private.enqueue_customer_push('customer_order_courier', 'courier:' || new.id || ':' || new.courier_id, new.user_id,
      jsonb_build_object('order_id', new.id, 'order_number', new.order_number,
        'courier_name', split_part(coalesce((select full_name from public.profiles where id = new.courier_id), ''), ' ', 1),
        'fulfillment', new.fulfillment_method, 'locale', new.locale));
  end if;
  return null;
end;
$$;
revoke all on function private.customer_courier_push() from public, anon, authenticated;
drop trigger if exists orders_customer_courier_push on public.orders;
create trigger orders_customer_courier_push after update of courier_id on public.orders
  for each row execute function private.customer_courier_push();

-- Every shop accepted → customer notified, couriers rung.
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
  if v.shops_accepted_at is not null or private.order_waiting_for_shops(v.id)
     or not exists (select 1 from public.order_shop_parts where order_id = v.id and status <> 'cancelled') then
    return;
  end if;
  update public.orders set shops_accepted_at = now() where id = v.id;
  perform private.enqueue_customer_push('customer_order_accepted', 'accepted:' || v.id, v.user_id,
    jsonb_build_object('order_id', v.id, 'order_number', v.order_number, 'locale', v.locale));
  perform private.start_courier_search(v.id);
end;
$$;
revoke all on function private.after_shop_accept(uuid) from public, anon, authenticated;

create or replace function private.accept_part(p_part uuid, p_shop uuid, p_by_staff boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  sp public.order_shop_parts;
  v public.orders;
begin
  select * into sp from public.order_shop_parts where id = p_part and (p_shop is null or shop_id = p_shop) for update;
  if sp.id is null then perform private.app_error('not_found'); end if;
  select * into v from public.orders where id = sp.order_id for update;
  if sp.status not in ('preparing', 'ready') or sp.accepted_at is not null
     or v.status not in ('confirmed', 'processing') or v.payment_status <> 'verified' then
    perform private.app_error('invalid_transition');
  end if;
  update public.order_shop_parts set accepted_at = now(), accepted_by = (select auth.uid()) where id = sp.id;
  perform private.audit(case when p_by_staff then 'shop_part_accepted_by_staff' else 'shop_part_accepted' end, 'order', v.id::text, null, null,
    jsonb_build_object('order_number', v.order_number, 'shop', (select name from public.partner_shops where id = sp.shop_id)));
  perform private.after_shop_accept(v.id);
end;
$$;
revoke all on function private.accept_part(uuid, uuid, boolean) from public, anon, authenticated;

create or replace function public.merchant_part_accept(p_part uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.accept_part(p_part, private.partner_shop_required(), false);
end;
$$;
revoke all on function public.merchant_part_accept(uuid) from public, anon;
grant execute on function public.merchant_part_accept(uuid) to authenticated;

-- Staff accept for a shop (e.g. the shop confirmed on the phone).
create or replace function public.admin_part_accept(p_part uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_permission('orders.manage');
  perform private.accept_part(p_part, null, true);
end;
$$;
revoke all on function public.admin_part_accept(uuid) from public, anon;
grant execute on function public.admin_part_accept(uuid) to authenticated;

-- The shop cannot supply the order: written reason required; the whole order is cancelled for the customer.
create or replace function public.merchant_part_cancel(p_part uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop uuid := private.partner_shop_required();
  v_reason text := btrim(coalesce(p_reason, ''));
  v_name text;
  sp public.order_shop_parts;
  v public.orders;
  v_note text;
begin
  if char_length(v_reason) not between 5 and 300 then perform private.app_error('invalid_reason'); end if;
  select * into sp from public.order_shop_parts where id = p_part and shop_id = v_shop for update;
  if sp.id is null then perform private.app_error('not_found'); end if;
  select * into v from public.orders where id = sp.order_id for update;
  if sp.status not in ('preparing', 'ready') or v.status not in ('confirmed', 'processing') or v.payment_status <> 'verified' then
    perform private.app_error('invalid_transition');
  end if;
  select name into v_name from public.partner_shops where id = v_shop;
  v_note := 'Cancelled by the shop (' || v_name || '): ' || v_reason;
  update public.order_shop_parts set cancel_reason = v_reason, cancelled_by = (select auth.uid()) where id = sp.id;
  perform private.release_order_stock(v.id);
  perform private.enqueue_notification('ops_shop_cancelled', 'ops_shop_cancelled:' || v.id,
    private.ops_order_details(v.id, jsonb_build_object('reason', v_reason, 'cancelled_by_shop', v_name, 'refund_required', true)));
  if v.courier_id is not null then
    perform private.notify_courier(v.courier_id, 'cancelled', 'Cancelled: ' || v.order_number, left(v_note, 300), v.id);
  end if;
  if v.courier_id is not null or v.partner_shop_id is not null then
    perform private.delivery_event(v, 'cancelled', jsonb_build_object('reason', v_note, 'shop', v.partner_snapshot ->> 'name', 'was', v.status));
  end if;
  perform private.set_status_note(v_note);
  update public.orders set status = 'cancelled', cancelled_at = now() where id = v.id;
  perform private.audit('shop_cancelled_order', 'order', v.id::text, jsonb_build_object('status', v.status), jsonb_build_object('status', 'cancelled'),
    jsonb_build_object('order_number', v.order_number, 'shop', v_name, 'reason', v_reason));
end;
$$;
revoke all on function public.merchant_part_cancel(uuid, text) from public, anon;
grant execute on function public.merchant_part_cancel(uuid, text) to authenticated;

-- Packing needs the order accepted first; an office-pickup order (Abiye's own store) is ready for the customer once packed.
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
    if v.fulfillment_method <> 'delivery' and v.partner_shop_id is null then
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
$$;

-- The shop's list: accept deadline, cancel reason; courier only once accepted.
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
      'accepted_at', sp.accepted_at, 'accept_due_at', sp.accept_due_at,
      'subtotal_etb', sp.subtotal_etb, 'commission_pct', sp.commission_pct, 'commission_etb', sp.commission_etb, 'payout_etb', sp.payout_etb, 'refunded_etb', sp.refunded_etb,
      'house', sp.shop_id = private.house_shop_id(),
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
    select jsonb_agg(jsonb_build_object('id', sp.id, 'shop', s.name, 'shop_id', s.id, 'phone', s.phone, 'address_line', s.address_line, 'house', s.is_house,
             'status', sp.status, 'subtotal_etb', sp.subtotal_etb, 'commission_pct', sp.commission_pct, 'commission_etb', sp.commission_etb,
             'payout_etb', sp.payout_etb, 'refunded_etb', sp.refunded_etb, 'ready_at', sp.ready_at, 'collected_at', sp.collected_at, 'locked', sp.handoff_tries >= 5,
             'accepted_at', sp.accepted_at, 'accept_due_at', sp.accept_due_at, 'cancel_reason', sp.cancel_reason,
             'items', (select jsonb_agg(jsonb_build_object('name', i.name_en, 'quantity', i.quantity) order by i.name_en)
                         from public.order_items i join public.products p on p.id = i.product_id where i.order_id = sp.order_id and p.shop_id = sp.shop_id))
             order by s.name)
      from public.order_shop_parts sp join public.partner_shops s on s.id = sp.shop_id
     where sp.order_id = p_order), '[]'::jsonb);
end;
$$;

-- Staff: the rings of one order (who, when, answer).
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
             'expires_at', f.expires_at, 'answered_at', f.answered_at, 'reason', f.reason) order by f.offered_at desc)
      from public.courier_offers f join public.profiles p on p.id = f.courier_id where f.order_id = p_order), '[]'::jsonb);
end;
$$;
revoke all on function public.admin_order_offers(uuid) from public, anon;
grant execute on function public.admin_order_offers(uuid) to authenticated;

-- Staff: start the ringing again from the first courier (e.g. after more couriers came on duty).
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
  if private.order_waiting_for_shops(v.id) then perform private.app_error('shop_not_accepted'); end if;
  update public.courier_offers set status = 'cancelled', answered_at = now() where order_id = v.id and status = 'ringing';
  update public.orders set courier_search_round = courier_search_round + 1, courier_search_failed_at = null where id = v.id;
  perform private.audit('courier_ring_restarted', 'order', v.id::text, null, null, jsonb_build_object('order_number', v.order_number));
  return private.offer_next_courier(v.id);
end;
$$;
revoke all on function public.admin_ring_couriers(uuid) from public, anon;
grant execute on function public.admin_ring_couriers(uuid) to authenticated;

-- ---------------------------------------------------------------- courier app
create or replace function public.courier_offers_me()
returns table (offer_id uuid, order_id uuid, order_number text, city text, partner_shop text, pay_etb numeric,
               shops integer, expires_at timestamptz, seconds_left integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_permission('deliveries.own');
  return query
    select f.id, o.id, o.order_number::text, o.city, o.partner_snapshot ->> 'name', coalesce(o.delivery_fee_full_etb, o.delivery_fee_etb),
           (select count(*)::int from public.order_shop_parts sp where sp.order_id = o.id and sp.status <> 'cancelled'),
           f.expires_at, greatest(0, extract(epoch from f.expires_at - now()))::int
      from public.courier_offers f join public.orders o on o.id = f.order_id
     where f.courier_id = (select auth.uid()) and f.status = 'ringing' and f.expires_at > now()
     order by f.expires_at;
end;
$$;
revoke all on function public.courier_offers_me() from public, anon;
grant execute on function public.courier_offers_me() to authenticated;

create or replace function public.courier_offer_accept(p_offer uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  f public.courier_offers;
  v public.orders;
begin
  perform private.require_permission('deliveries.own');
  select * into f from public.courier_offers where id = p_offer and courier_id = (select auth.uid()) for update;
  if f.id is null then perform private.app_error('not_found'); end if;
  if f.status <> 'ringing' or f.expires_at <= now() then perform private.app_error('offer_expired'); end if;
  select * into v from public.orders where id = f.order_id for update;
  if v.courier_id is not null or v.status not in ('confirmed', 'processing') then
    update public.courier_offers set status = 'cancelled', answered_at = now() where id = f.id;
    perform private.app_error('offer_expired');
  end if;
  update public.courier_offers set status = 'accepted', answered_at = now() where id = f.id;
  perform private.assign_courier(v.id, f.courier_id);
  perform private.audit('delivery_offer_accepted', 'order', v.id::text, null, null, jsonb_build_object('order_number', v.order_number));
  return v.id;
end;
$$;
revoke all on function public.courier_offer_accept(uuid) from public, anon;
grant execute on function public.courier_offer_accept(uuid) to authenticated;

create or replace function public.courier_offer_decline(p_offer uuid, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  f public.courier_offers;
begin
  perform private.require_permission('deliveries.own');
  select * into f from public.courier_offers where id = p_offer and courier_id = (select auth.uid()) for update;
  if f.id is null then perform private.app_error('not_found'); end if;
  if f.status <> 'ringing' then return; end if;
  update public.courier_offers set status = 'declined', answered_at = now(), reason = nullif(left(btrim(coalesce(p_reason, '')), 300), '') where id = f.id;
  perform private.audit('delivery_offer_declined', 'order', f.order_id::text, null, null,
    jsonb_build_object('order_number', (select order_number from public.orders where id = f.order_id)));
  perform private.offer_next_courier(f.order_id);
end;
$$;
revoke all on function public.courier_offer_decline(uuid, text) from public, anon;
grant execute on function public.courier_offer_decline(uuid, text) to authenticated;

-- Open list: not while the shops still have to accept or a courier is being rung.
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
    select o.id, o.order_number::text, o.city, o.partner_snapshot ->> 'name',
           coalesce(o.delivery_fee_full_etb, o.delivery_fee_etb), o.payment_verified_at
      from public.orders o
      join public.courier_profiles cp on cp.profile_id = v_uid and cp.on_duty
     where o.courier_id is null and o.payment_status = 'verified' and o.status in ('confirmed', 'processing')
       and (o.fulfillment_method = 'delivery' or o.partner_shop_id is not null)
       and o.delivery_zone_id = any(coalesce(cp.available_zone_ids, '{}'))
       and not private.order_waiting_for_shops(o.id)
       and not exists (select 1 from public.courier_offers f where f.order_id = o.id and f.status = 'ringing')
       and not exists (select 1 from public.audit_logs a where a.action = 'delivery_declined' and a.entity_id = o.id::text and a.actor_id = v_uid)
     order by o.payment_verified_at
     limit 50;
end;
$$;

-- Phone alert (rings on the lock screen) for ring requests too; the in-app ringer counts them.
create or replace function private.courier_push_alert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.kind in ('assigned', 'offer') and exists (select 1 from public.push_subscriptions s where s.user_id = new.courier_id) then
    insert into public.notifications_outbox (channel, event_type, dedupe_key, payload, recipient_user_id, max_attempts)
    values ('push', 'courier_alert', 'push:courier:' || new.id,
            jsonb_build_object('title', new.title, 'body', coalesce(new.body, ''), 'order_id', new.order_id, 'notification_id', new.id),
            new.courier_id, 4)
    on conflict (dedupe_key) do nothing;
  end if;
  return null;
end;
$$;

do $$
declare
  v_def text;
begin
  select pg_get_functiondef('public.courier_me()'::regprocedure) into v_def;
  if position('n.kind = ''assigned''),' in v_def) > 0 then
    execute replace(v_def, 'n.kind = ''assigned''),', 'n.kind in (''assigned'', ''offer'')),');
  end if;
end;
$$;

-- ---------------------------------------------------------------- timers (rings, shop deadlines)
-- Called while the staff, courier and Business apps are open (and by the server); runs at most every 15 seconds.
-- Returns how many things happened (the app then sends the queued alerts).
create or replace function public.order_flow_tick()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_last timestamptz;
  n integer := 0;
  r record;
begin
  if (select auth.uid()) is not null
     and not exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_active and p.removed_at is null) then
    return 0;
  end if;
  if not pg_try_advisory_xact_lock(hashtext('order_flow_tick')) then return 0; end if;
  v_last := nullif(private.setting('order_flow') ->> 'last_tick_at', '')::timestamptz;
  if v_last is not null and v_last > now() - interval '15 seconds' then return 0; end if;
  update public.website_settings set value = value || jsonb_build_object('last_tick_at', now()) where key = 'order_flow';

  n := private.expire_courier_offers();

  -- Shops that did not accept in time → operations team (once per part).
  for r in select sp.id, sp.order_id, s.name from public.order_shop_parts sp join public.partner_shops s on s.id = sp.shop_id
            where sp.status = 'preparing' and sp.accepted_at is null and sp.accept_due_at <= now() and sp.overdue_alerted_at is null
            order by sp.accept_due_at limit 50 for update of sp skip locked loop
    update public.order_shop_parts set overdue_alerted_at = now() where id = r.id;
    perform private.enqueue_notification('ops_shop_overdue', 'ops_shop_overdue:' || r.id,
      private.ops_order_details(r.order_id, jsonb_build_object('late_shop', r.name,
        'hours', least(72, greatest(1, coalesce((private.setting('order_flow') ->> 'shop_accept_hours')::integer, 6))))));
    n := n + 1;
  end loop;

  -- Nobody answered earlier: ring again when someone new is on duty there.
  for r in select o.id from public.orders o
            where o.courier_search_failed_at is not null and o.courier_id is null and o.payment_status = 'verified'
              and o.status in ('confirmed', 'processing') and o.courier_search_failed_at > now() - interval '2 days'
              and not exists (select 1 from public.courier_offers f where f.order_id = o.id and f.status = 'ringing')
            order by o.courier_search_failed_at limit 20 loop
    if private.offer_next_courier(r.id) is not null then n := n + 1; end if;
  end loop;
  return n;
end;
$$;
revoke all on function public.order_flow_tick() from public, anon;
grant execute on function public.order_flow_tick() to authenticated, service_role;

-- ---------------------------------------------------------------- admin settings
create or replace function public.admin_set_order_flow(p_ring_minutes integer, p_accept_hours integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_permission('orders.manage');
  if p_ring_minutes is null or p_ring_minutes not between 1 and 30 or p_accept_hours is null or p_accept_hours not between 1 and 72 then
    perform private.app_error('invalid_request');
  end if;
  update public.website_settings set value = value || jsonb_build_object('ring_seconds', p_ring_minutes * 60) where key = 'courier';
  update public.website_settings set value = value || jsonb_build_object('shop_accept_hours', p_accept_hours) where key = 'order_flow';
  perform private.audit('order_flow_set', 'website_settings', 'order_flow', null, null,
    jsonb_build_object('ring_minutes', p_ring_minutes, 'shop_accept_hours', p_accept_hours));
end;
$$;
revoke all on function public.admin_set_order_flow(integer, integer) from public, anon;
grant execute on function public.admin_set_order_flow(integer, integer) to authenticated;

create or replace function public.order_flow_settings()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('ring_minutes', private.ring_seconds() / 60,
    'shop_accept_hours', least(72, greatest(1, coalesce((private.setting('order_flow') ->> 'shop_accept_hours')::integer, 6))))
$$;
revoke all on function public.order_flow_settings() from public, anon;
grant execute on function public.order_flow_settings() to authenticated;

-- Test message to the operations group.
create or replace function public.admin_operations_test()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_permission('settings.manage');
  perform private.enqueue_notification('operations_test', 'operations_test:' || gen_random_uuid(),
    jsonb_build_object('by_user_id', private.member_of((select auth.uid()))));
end;
$$;
revoke all on function public.admin_operations_test() from public, anon;
grant execute on function public.admin_operations_test() to authenticated;

-- ---------------------------------------------------------------- customer cancellation message carries the reason
create or replace function private.email_order_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event text;
  v_note text;
begin
  if new.user_id is null then return new; end if;
  if tg_op = 'INSERT' then return new; end if;
  if new.status is not distinct from old.status then return new; end if;
  if new.status = 'cancelled' and old.status = 'payment_rejected' then return new; end if;
  if new.status in ('expired', 'cancelled') and new.payment_status not in ('verified', 'refunded') then return new; end if;
  v_event := case new.status
    when 'confirmed' then 'order_confirmed'
    when 'payment_rejected' then 'order_payment_rejected'
    when 'ready_for_pickup' then 'order_ready_for_pickup'
    when 'out_for_delivery' then 'order_out_for_delivery'
    when 'completed' then 'order_completed'
    when 'cancelled' then 'order_cancelled'
  end;
  if v_event is null then return new; end if;
  if v_event = 'order_payment_rejected' then
    select s.review_note into v_note from public.payment_submissions s
     where s.order_id = new.id and s.status = 'rejected' order by s.reviewed_at desc limit 1;
  elsif v_event = 'order_cancelled' then
    -- Only a shop's reason is shown to the customer (staff notes may be internal).
    v_note := nullif(current_setting('app.status_note', true), '');
    if v_note not like 'Cancelled by the shop%' then v_note := null; end if;
  end if;
  perform private.enqueue_customer_email(
    'customer_' || v_event,
    'email:' || v_event || ':' || new.id || ':' || (select count(*) from public.order_status_history h where h.order_id = new.id),
    new.user_id,
    jsonb_strip_nulls(jsonb_build_object(
      'order_id', new.id, 'order_number', new.order_number, 'total_etb', new.total_etb,
      'fulfillment', new.fulfillment_method, 'locale', new.locale, 'note', left(v_note, 300))));
  return new;
end;
$$;

-- ---------------------------------------------------------------- permission sets
insert into public.role_permissions (role_id, permission_key)
select r.id, k from public.admin_roles r, unnest(array['orders.view_all', 'orders.manage', 'orders.update_fulfillment']) k
 where r.key = 'engineering'
on conflict do nothing;
insert into public.admin_roles (key, name, description, audience)
select 'operations', 'Operations', 'Sees every order and its progress (shops, couriers); cannot change orders.', 'staff'
 where not exists (select 1 from public.admin_roles where key = 'operations');
insert into public.role_permissions (role_id, permission_key)
select r.id, 'orders.view_all' from public.admin_roles r where r.key = 'operations'
on conflict do nothing;

-- Staff going on duty get the waiting orders that need the office. Shop-only orders (the shops prepare them) are
-- skipped instead of stopping the loop, so they no longer block the office orders behind them.
create or replace function private.assign_waiting_work()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  n integer := 0;
begin
  for r in select id from public.orders where assigned_to is null and payment_status = 'verified' and status in ('confirmed', 'processing')
            order by coalesce(payment_verified_at, created_at) limit 200 loop
    continue when not private.order_has_own_items(r.id);
    exit when private.auto_assign_order_staff(r.id) is null;
    n := n + 1;
  end loop;
  return n + private.assign_waiting_tickets();
end;
$$;
revoke all on function private.assign_waiting_work() from public, anon, authenticated;
