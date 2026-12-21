-- 0163: Working hours — a status for staff on duty (Available, Break, Meeting, Lunch), a log of every period, a
-- report (Admin → Duty board → Working hours, Excel for the Super Admin) — and no security-group alert for duty.
--
--   * Going on / off duty, changing status, the automatic idle check and the "last active" clock no longer count as
--     an admin action (they reached the Telegram security group as "Admin action" because they change profiles).
--     Duty changes keep their own activity entries (staff_duty_on / staff_duty_off / work_status_set).
--   * profiles.work_status ('available' | 'break' | 'meeting' | 'lunch'; empty when off duty) + work_status_since.
--     Only "Available" staff are given new orders / tickets automatically.
--   * public.staff_work_log: one row per period (on duty = 'on_duty', or break / meeting / lunch); written only by a
--     trigger on profiles, so it cannot be edited. Staff read their own rows; staff.duty_manage reads everyone's.
--   * staff_set_work_status(status): own status (choosing one while off duty starts the duty).
--   * staff_work_report(from, to, user, status): the periods in a date range (days in the site's time zone, Europe/Warsaw).

-- 1) Duty is not an admin action
create or replace function private.audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id text;
  v_old jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_new jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
begin
  if tg_op = 'UPDATE' then
    -- Nothing changed (only the update time), or only a timer's own "last run" clock: not an admin action.
    if (v_new - 'updated_at' - 'updated_by') = (v_old - 'updated_at' - 'updated_by') then return new; end if;
    if tg_table_name = 'website_settings'
       and jsonb_set(v_new - 'updated_at' - 'updated_by', '{value}', (v_new -> 'value') - 'last_scan_at' - 'last_tick_at')
         = jsonb_set(v_old - 'updated_at' - 'updated_by', '{value}', (v_old -> 'value') - 'last_scan_at' - 'last_tick_at') then
      return new;
    end if;
    -- 0099 / 0163: only the "last active" clock, the duty switch or the work status of a staff member moved
    -- (recorded separately as staff_duty_on / staff_duty_off / work_status_set and in staff_work_log).
    if tg_table_name = 'profiles'
       and (v_new - array['updated_at', 'updated_by', 'last_active_at', 'on_duty', 'on_duty_since', 'last_auto_assigned_at', 'work_status', 'work_status_since'])
         = (v_old - array['updated_at', 'updated_by', 'last_active_at', 'on_duty', 'on_duty_since', 'last_auto_assigned_at', 'work_status', 'work_status_since']) then
      return new;
    end if;
  end if;
  v_id := coalesce(coalesce(v_new, v_old) ->> 'id', coalesce(v_new, v_old) ->> 'key');
  perform private.audit(lower(tg_op), tg_table_name, v_id, v_old, v_new);
  return coalesce(new, old);
end;
$$;

-- 2) Status
alter table public.profiles add column if not exists work_status text
  check (work_status in ('available', 'break', 'meeting', 'lunch'));
alter table public.profiles add column if not exists work_status_since timestamptz;

-- On duty → a status (Available by default); off duty → none.
create or replace function private.profile_work_status_defaults()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not coalesce(new.on_duty, false) then
    new.work_status := null;
    new.work_status_since := null;
  elsif new.work_status is null then
    new.work_status := 'available';
  end if;
  if new.work_status is distinct from old.work_status or (new.on_duty and not coalesce(old.on_duty, false)) then
    new.work_status_since := case when new.work_status is null then null else now() end;
  end if;
  return new;
end;
$$;
revoke all on function private.profile_work_status_defaults() from public, anon, authenticated;
drop trigger if exists profiles_work_status_defaults on public.profiles;
create trigger profiles_work_status_defaults before update of on_duty, work_status on public.profiles
  for each row execute function private.profile_work_status_defaults();

-- 3) Log
create table if not exists public.staff_work_log (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  status text not null check (status in ('on_duty', 'break', 'meeting', 'lunch')),
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  set_by text not null default 'self' check (set_by in ('self', 'manager', 'system')),
  check (ended_at is null or ended_at >= started_at)
);
create index if not exists staff_work_log_profile_started on public.staff_work_log (profile_id, started_at desc);
create index if not exists staff_work_log_started on public.staff_work_log (started_at);
create unique index if not exists staff_work_log_one_open on public.staff_work_log (profile_id) where ended_at is null;
alter table public.staff_work_log enable row level security;
revoke all on public.staff_work_log from anon, authenticated;
grant select on public.staff_work_log to authenticated;
drop policy if exists staff_work_log_read on public.staff_work_log;
create policy staff_work_log_read on public.staff_work_log for select to authenticated
  using (profile_id = (select auth.uid()) or (select private.has_permission('staff.duty_manage')));

create or replace function private.profile_work_log()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old text := case when old.on_duty then case when coalesce(old.work_status, 'available') = 'available' then 'on_duty' else old.work_status end end;
  v_new text := case when new.on_duty then case when coalesce(new.work_status, 'available') = 'available' then 'on_duty' else new.work_status end end;
  v_uid uuid := (select auth.uid());
begin
  if v_old is not distinct from v_new then return null; end if;
  update public.staff_work_log set ended_at = now() where profile_id = new.id and ended_at is null;
  if v_new is not null then
    insert into public.staff_work_log (profile_id, status, set_by)
    values (new.id, v_new, case when v_uid = new.id then 'self' when v_uid is null then 'system' else 'manager' end);
  end if;
  return null;
end;
$$;
revoke all on function private.profile_work_log() from public, anon, authenticated;
drop trigger if exists profiles_work_log on public.profiles;
create trigger profiles_work_log after update of on_duty, work_status on public.profiles
  for each row execute function private.profile_work_log();

-- Staff already on duty: start their log now (from when they went on duty).
update public.profiles set work_status = 'available', work_status_since = coalesce(on_duty_since, now())
 where on_duty and work_status is null;
insert into public.staff_work_log (profile_id, status, started_at, set_by)
select p.id, 'on_duty', coalesce(p.on_duty_since, now()), 'system'
  from public.profiles p
 where p.on_duty and not exists (select 1 from public.staff_work_log l where l.profile_id = p.id and l.ended_at is null);

-- 4) Only "Available" staff are given new work automatically.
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
     and coalesce(p.work_status, 'available') = 'available'
     and coalesce(greatest(p.last_active_at, p.on_duty_since), now()) >= now() - interval '3 hours'
     and r.key not in ('manager', 'super_admin', 'courier', 'partner')
     and private.profile_has_permission(p.id, case when p_kind = 'order' then 'orders.update_fulfillment' else 'support.manage' end)
   order by case when p_kind = 'order'
              then (select count(*) from public.orders o where o.assigned_to = p.id and o.status in ('confirmed', 'processing'))
              else (select count(*) from public.support_tickets t where t.assigned_to = p.id and t.status in ('open', 'in_progress', 'waiting_customer')) end,
            coalesce(p.last_auto_assigned_at, 'epoch'::timestamptz), p.id
   limit 1
$$;

-- 5) Own status
create or replace function public.staff_set_work_status(p_status text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_before text;
  v_on boolean;
  v_n integer := 0;
  v_since timestamptz;
begin
  if p_status is null or p_status not in ('available', 'break', 'meeting', 'lunch') then perform private.app_error('invalid_request'); end if;
  select on_duty, work_status into v_on, v_before from public.profiles
   where id = v_uid and is_active and removed_at is null and role_id is not null;
  if not found then perform private.app_error('forbidden'); end if;
  -- Off duty: duty and status change in one step (one period in the log, e.g. straight into a meeting).
  update public.profiles set work_status = p_status, on_duty = true, on_duty_since = case when v_on then on_duty_since else now() end
   where id = v_uid returning work_status_since into v_since;
  if not v_on then
    perform private.audit('staff_duty_on', 'profile', v_uid::text, null, null, jsonb_build_object('user_id', private.member_of(v_uid)));
    if p_status = 'available' then v_n := private.assign_waiting_work(); end if;
  end if;
  if p_status is distinct from coalesce(v_before, 'available') or not v_on then
    perform private.audit('work_status_set', 'profile', v_uid::text, null, null,
      jsonb_build_object('user_id', private.member_of(v_uid), 'status', p_status));
  end if;
  -- Back to work: pick up anything that waited meanwhile.
  if p_status = 'available' and v_on and v_before is distinct from 'available' then v_n := v_n + private.assign_waiting_work(); end if;
  return jsonb_build_object('status', p_status, 'since', v_since, 'assigned', v_n);
end;
$$;
revoke all on function public.staff_set_work_status(text) from public, anon;
grant execute on function public.staff_set_work_status(text) to authenticated;

-- 6) Report: periods that overlap the chosen days (site time zone). Someone else's (or everyone's) needs staff.duty_manage.
create or replace function public.staff_work_report(p_from date, p_to date, p_user uuid default null, p_status text default null)
returns table (
  log_id bigint, profile_id uuid, user_id text, full_name text, role_name text, team text, status text,
  started_at timestamptz, ended_at timestamptz, minutes numeric, day date, set_by text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then perform private.app_error('forbidden'); end if;
  if p_user is distinct from (select auth.uid()) then perform private.require_permission('staff.duty_manage'); end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then perform private.app_error('invalid_request'); end if;
  if p_status is not null and p_status not in ('on_duty', 'break', 'meeting', 'lunch') then perform private.app_error('invalid_request'); end if;
  return query
    select l.id, p.id, private.member_of(p.id), p.full_name, r.name, t.name, l.status, l.started_at, l.ended_at,
           round((extract(epoch from (coalesce(l.ended_at, now()) - l.started_at)) / 60)::numeric, 1),
           (l.started_at at time zone 'Europe/Warsaw')::date, l.set_by
      from public.staff_work_log l
      join public.profiles p on p.id = l.profile_id
      left join public.admin_roles r on r.id = p.role_id
      left join public.staff_teams t on t.id = p.team_id
     where (p_user is null or l.profile_id = p_user)
       and (p_status is null or l.status = p_status)
       and l.started_at < ((p_to + 1)::timestamp at time zone 'Europe/Warsaw')
       and coalesce(l.ended_at, now()) >= (p_from::timestamp at time zone 'Europe/Warsaw')
     order by p.full_name, l.started_at
     limit 20000;
end;
$$;
revoke all on function public.staff_work_report(date, date, uuid, text) from public, anon;
grant execute on function public.staff_work_report(date, date, uuid, text) to authenticated;

-- 7) Excel download of working hours (Super Admin, like every Excel file).
create or replace function public.admin_log_export(p_kind text, p_metadata jsonb DEFAULT '{}'::jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  -- Excel downloads are for the Super Admin only.
  if coalesce(private.current_role_key(), '') <> 'super_admin' or not private.mfa_verified() then perform private.app_error('forbidden'); end if;
  if p_kind = 'orders' then perform private.require_permission('orders.view_all');
  elsif p_kind = 'activity' then perform private.require_permission('audit.view');
  elsif p_kind = 'payments' then perform private.require_permission('payments.view');
  elsif p_kind = 'sales' then perform private.require_permission('analytics.view');
  elsif p_kind = 'all' then perform private.require_permission('data.manage');
  elsif p_kind = 'notifications' then perform private.require_permission('settings.manage');
  elsif p_kind = 'users' then perform private.require_permission('security.manage');
  elsif p_kind = 'support' then perform private.require_permission('support.view');
  elsif p_kind = 'customers' then perform private.require_permission('customers.view');
  elsif p_kind = 'products' then perform private.require_permission('products.view');
  elsif p_kind = 'wallet' then perform private.require_permission('wallet.manage');
  elsif p_kind = 'kpi' then perform private.require_permission('kpi.view');
  elsif p_kind = 'promotions' then perform private.require_permission('promotions.manage');
  elsif p_kind = 'courier_orders' then perform private.require_permission('couriers.manage');
  elsif p_kind = 'partner_orders' then perform private.require_permission('partners.manage');
  elsif p_kind = 'refunds' then perform private.require_permission('refunds.manage');
  elsif p_kind = 'finance_payouts' then perform private.require_permission('finance.payouts');
  -- 0163: working hours (Duty board → Working hours).
  elsif p_kind = 'work_hours' then perform private.require_permission('staff.duty_manage');
  -- 0149: feature exports and one account / shop (each checks its own permission when the file is built).
  elsif p_kind = any (array['stalled_checkouts', 'order_feedback', 'staff', 'couriers', 'shops', 'shop_users', 'account_approvals', 'payouts_due', 'expiring_documents', 'categories', 'inventory', 'promotion_codes', 'ads', 'reviews', 'product_approvals', 'applications', 'vehicles', 'online_payments', 'permissions', 'internal_requests', 'knowledge_base', 'fiki_conversations', 'security_events', 'blocked_emails', 'terms_acceptances', 'delivery_zones', 'bank_accounts', 'account']) then null;
  else perform private.app_error('invalid_request');
  end if;
  if p_metadata is null or jsonb_typeof(p_metadata) <> 'object' or length(p_metadata::text) > 2000 then
    perform private.app_error('invalid_request');
  end if;
  perform private.audit('export_' || p_kind, 'export', null, null, null, p_metadata);
end;
$function$;
