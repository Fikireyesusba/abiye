-- =============================================================================
-- 0094 DUTY BOARD + COURIER PHONE ALERTS
--   * Permission staff.duty_manage ("See and change the on / off duty status of staff and couriers") — given by hand
--     only (Staff → Personal permissions, or an access request); the Super Admin has it. Holders see the Duty board
--     and can switch any employee or courier on / off duty.
--   * Couriers can turn on phone alerts (the same Web Push as customers): every new delivery and every
--     "ready for pickup" is also sent as a high-priority phone notification, even when the app is closed.
-- =============================================================================

insert into public.admin_permissions (key, description)
values ('staff.duty_manage', 'See and change the on / off duty status of staff and couriers')
on conflict (key) do nothing;
insert into public.role_permissions (role_id, permission_key)
select id, 'staff.duty_manage' from public.admin_roles where key = 'super_admin' on conflict do nothing;

-- Everyone's duty status (employees in the admin portal and couriers).
create or replace function public.admin_duty_board()
returns table (id uuid, full_name text, user_id text, role_key text, role_name text, team text, is_courier boolean,
               on_duty boolean, on_duty_since timestamptz, open_orders integer, open_tickets integer, cities text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_permission('staff.duty_manage');
  return query
    select p.id, p.full_name, private.member_of(p.id), r.key, r.name, t.name, r.key = 'courier',
           case when r.key = 'courier' then coalesce(cp.on_duty, false) else p.on_duty end,
           case when r.key = 'courier' then cp.on_duty_since else p.on_duty_since end,
           case when r.key = 'courier'
             then (select count(*) from public.orders o where o.courier_id = p.id and o.status in ('confirmed', 'processing', 'out_for_delivery'))::int
             else (select count(*) from public.orders o where o.assigned_to = p.id and o.status in ('confirmed', 'processing'))::int end,
           (select count(*) from public.support_tickets s where s.assigned_to = p.id and s.status in ('open', 'in_progress', 'waiting_customer'))::int,
           case when r.key = 'courier' then (select string_agg(z.name_en, ', ' order by z.name_en) from public.delivery_zones z where z.id = any(cp.available_zone_ids)) end
      from public.profiles p
      join public.admin_roles r on r.id = p.role_id
      left join public.staff_teams t on t.id = p.team_id
      left join public.courier_profiles cp on cp.profile_id = p.id
     where p.is_active and p.removed_at is null and r.key <> 'partner'
     order by (r.key = 'courier'), t.name nulls last, p.full_name;
end;
$$;
revoke all on function public.admin_duty_board() from public, anon;
grant execute on function public.admin_duty_board() to authenticated;

-- Switch someone else on / off duty (staff: waiting work is shared out when they go on duty).
create or replace function public.admin_set_duty(p_user_id uuid, p_on boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text;
  v_n integer := 0;
begin
  perform private.require_permission('staff.duty_manage');
  select r.key into v_role from public.profiles p join public.admin_roles r on r.id = p.role_id
   where p.id = p_user_id and p.is_active and p.removed_at is null;
  if v_role is null then perform private.app_error('user_not_found'); end if;
  if v_role = 'partner' then perform private.app_error('invalid_request'); end if;
  if v_role = 'courier' then
    insert into public.courier_profiles (profile_id) values (p_user_id) on conflict do nothing;
    update public.courier_profiles set on_duty = coalesce(p_on, false),
           on_duty_since = case when p_on then coalesce(case when on_duty then on_duty_since end, now()) end
     where profile_id = p_user_id;
  else
    update public.profiles set on_duty = coalesce(p_on, false),
           on_duty_since = case when p_on then coalesce(case when on_duty then on_duty_since end, now()) end
     where id = p_user_id;
    if coalesce(p_on, false) then v_n := private.assign_waiting_work(); end if;
  end if;
  perform private.audit(case when p_on then 'duty_on_by_manager' else 'duty_off_by_manager' end, 'profile', p_user_id::text, null, null,
    jsonb_build_object('user_id', private.member_of(p_user_id), 'courier', v_role = 'courier'));
  return jsonb_build_object('on_duty', coalesce(p_on, false), 'assigned', v_n);
end;
$$;
revoke all on function public.admin_set_duty(uuid, boolean) from public, anon;
grant execute on function public.admin_set_duty(uuid, boolean) to authenticated;

-- Couriers (and partner-shop staff) can save their phone for alerts, like customers.
create or replace function public.claim_push_device(p_endpoint text, p_p256dh text, p_auth text, p_locale text default 'en')
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (private.is_active_customer()
          or exists (select 1 from public.profiles p join public.admin_roles r on r.id = p.role_id
                      where p.id = (select auth.uid()) and p.is_active and p.removed_at is null and r.key in ('courier', 'partner'))) then
    perform private.app_error('login_required');
  end if;
  delete from public.push_subscriptions where endpoint = p_endpoint;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, locale)
  values ((select auth.uid()), p_endpoint, p_p256dh, p_auth, case when p_locale = 'am' then 'am' else 'en' end);
end;
$$;

-- A delivery for the courier (new, or ready for pickup) → phone notification on every device they turned on.
create or replace function private.courier_push_alert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.kind = 'assigned' and exists (select 1 from public.push_subscriptions s where s.user_id = new.courier_id) then
    insert into public.notifications_outbox (channel, event_type, dedupe_key, payload, recipient_user_id, max_attempts)
    values ('push', 'courier_alert', 'push:courier:' || new.id,
            jsonb_build_object('title', new.title, 'body', coalesce(new.body, ''), 'order_id', new.order_id, 'notification_id', new.id),
            new.courier_id, 4)
    on conflict (dedupe_key) do nothing;
  end if;
  return null;
end;
$$;
revoke all on function private.courier_push_alert() from public;
drop trigger if exists courier_notifications_push on public.courier_notifications;
create trigger courier_notifications_push after insert on public.courier_notifications
  for each row execute function private.courier_push_alert();
