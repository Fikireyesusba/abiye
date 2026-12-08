-- =============================================================================
-- 0093 ON / OFF DUTY FOR EVERY EMPLOYEE + AUTOMATIC ASSIGNMENT
--   * Every admin-portal employee has an On duty / Off duty switch (signing out turns it off).
--   * A paid order is given automatically to an on-duty employee who processes orders (orders.update_fulfillment);
--     a new support ticket to an on-duty employee who answers tickets (support.manage). Managers, Super Admins,
--     couriers and partner-shop staff are never auto-assigned.
--   * Fair rotation: the person with the fewest open items gets the next one; on a tie, whoever got one longest ago.
--   * Nobody on duty: the item waits unassigned; when someone goes on duty the waiting items are shared out.
-- =============================================================================

alter table public.profiles
  add column if not exists on_duty boolean not null default false,
  add column if not exists on_duty_since timestamptz,
  add column if not exists last_auto_assigned_at timestamptz;

-- The on-duty employee who should get the next order ('order') or ticket ('ticket'), or null.
create or replace function private.pick_on_duty_staff(p_kind text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.id
    from public.profiles p join public.admin_roles r on r.id = p.role_id
   where p.on_duty and p.is_active and p.removed_at is null
     and r.key not in ('manager', 'super_admin', 'courier', 'partner')
     and private.profile_has_permission(p.id, case when p_kind = 'order' then 'orders.update_fulfillment' else 'support.manage' end)
   order by case when p_kind = 'order'
              then (select count(*) from public.orders o where o.assigned_to = p.id and o.status in ('confirmed', 'processing'))
              else (select count(*) from public.support_tickets t where t.assigned_to = p.id and t.status in ('open', 'in_progress', 'waiting_customer')) end,
            coalesce(p.last_auto_assigned_at, 'epoch'::timestamptz), p.id
   limit 1
$$;
revoke all on function private.pick_on_duty_staff(text) from public;

create or replace function private.auto_assign_order_staff(p_order_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_staff uuid;
  v public.orders;
begin
  select * into v from public.orders where id = p_order_id for update;
  if not found or v.assigned_to is not null or v.payment_status <> 'verified' or v.status not in ('confirmed', 'processing') then return null; end if;
  v_staff := private.pick_on_duty_staff('order');
  if v_staff is null then return null; end if;   -- nobody on duty: waits until someone is
  update public.orders set assigned_to = v_staff where id = v.id;
  update public.profiles set last_auto_assigned_at = clock_timestamp() where id = v_staff;
  perform private.audit('order_auto_assigned', 'order', v.id::text, null, null,
    jsonb_build_object('order_number', v.order_number, 'staff_user_id', private.member_of(v_staff)));
  return v_staff;
end;
$$;
revoke all on function private.auto_assign_order_staff(uuid) from public;

create or replace function private.auto_assign_ticket_staff(p_ticket_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_staff uuid;
  t public.support_tickets;
begin
  select * into t from public.support_tickets where id = p_ticket_id for update;
  if not found or t.assigned_to is not null or t.status not in ('open', 'in_progress') then return null; end if;
  v_staff := private.pick_on_duty_staff('ticket');
  if v_staff is null then return null; end if;
  update public.support_tickets set assigned_to = v_staff where id = t.id;
  update public.profiles set last_auto_assigned_at = clock_timestamp() where id = v_staff;
  perform private.audit('ticket_auto_assigned', 'support_ticket', t.id::text, null, null,
    jsonb_build_object('ticket_number', t.ticket_number, 'staff_user_id', private.member_of(v_staff)));
  return v_staff;
end;
$$;
revoke all on function private.auto_assign_ticket_staff(uuid) from public;

-- Waiting items (oldest first) are shared out among the people on duty.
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
    exit when private.auto_assign_order_staff(r.id) is null;
    n := n + 1;
  end loop;
  for r in select id from public.support_tickets where assigned_to is null and status in ('open', 'in_progress')
            order by created_at limit 200 loop
    exit when private.auto_assign_ticket_staff(r.id) is null;
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke all on function private.assign_waiting_work() from public;

create or replace function private.order_paid_assign_staff()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.payment_status = 'verified' and old.payment_status is distinct from 'verified' and new.assigned_to is null then
    perform private.auto_assign_order_staff(new.id);
  end if;
  return null;
end;
$$;
revoke all on function private.order_paid_assign_staff() from public;
drop trigger if exists orders_auto_assign_staff on public.orders;
create trigger orders_auto_assign_staff after update of payment_status on public.orders
  for each row execute function private.order_paid_assign_staff();

create or replace function private.ticket_new_assign_staff()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.assigned_to is null then perform private.auto_assign_ticket_staff(new.id); end if;
  return null;
end;
$$;
revoke all on function private.ticket_new_assign_staff() from public;
drop trigger if exists support_tickets_auto_assign_staff on public.support_tickets;
create trigger support_tickets_auto_assign_staff after insert on public.support_tickets
  for each row execute function private.ticket_new_assign_staff();

-- Any employee: go on / off duty (their own). Going on duty picks up waiting work.
create or replace function public.staff_set_duty(p_on boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_was boolean;
  v_n integer := 0;
begin
  select on_duty into v_was from public.profiles where id = v_uid and is_active and removed_at is null for update;
  if not found then perform private.app_error('forbidden'); end if;
  update public.profiles set on_duty = coalesce(p_on, false), on_duty_since = case when p_on then coalesce(case when v_was then on_duty_since end, now()) end
   where id = v_uid;
  if coalesce(p_on, false) and not v_was then
    perform private.audit('staff_duty_on', 'profile', v_uid::text, null, null, jsonb_build_object('user_id', private.member_of(v_uid)));
    v_n := private.assign_waiting_work();
  elsif not coalesce(p_on, false) and v_was then
    perform private.audit('staff_duty_off', 'profile', v_uid::text, null, null, jsonb_build_object('user_id', private.member_of(v_uid)));
  end if;
  return jsonb_build_object('on_duty', coalesce(p_on, false), 'assigned', v_n);
end;
$$;
revoke all on function public.staff_set_duty(boolean) from public, anon;
grant execute on function public.staff_set_duty(boolean) to authenticated;

-- A deactivated or deleted employee is off duty.
create or replace function private.profile_off_duty_when_inactive()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (not new.is_active or new.removed_at is not null) and new.on_duty then new.on_duty := false; new.on_duty_since := null; end if;
  return new;
end;
$$;
revoke all on function private.profile_off_duty_when_inactive() from public;
drop trigger if exists profiles_off_duty_inactive on public.profiles;
create trigger profiles_off_duty_inactive before update on public.profiles
  for each row execute function private.profile_off_duty_when_inactive();
