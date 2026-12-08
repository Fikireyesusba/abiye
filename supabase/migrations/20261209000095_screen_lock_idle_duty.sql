-- Admin portal: screen lock with a PIN, and off duty after 3 hours without activity.
--
-- * Staff set a 4–6 digit PIN (My account) and can lock the portal when they step away.
--   The lock belongs to the current sign-in (session): a new sign-in starts unlocked.
--   Locking does NOT change on / off duty. While locked, every admin function is refused.
--   5 wrong PINs in a row → off duty and signed out.
-- * The portal reports activity every few minutes (staff_heartbeat). Anyone on duty with no
--   activity for 3 hours (closed browser, locked screen, timed out) is set off duty and
--   receives no new work.

-- PIN hashing (bcrypt). Already installed on Supabase; this is a no-op there.
create extension if not exists pgcrypto with schema extensions;

alter table public.profiles
  add column if not exists last_active_at timestamptz,
  add column if not exists screen_locked_session uuid;

-- PINs live in the private schema (never reachable through the API).
create table if not exists private.staff_lock_pins (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  pin_hash text not null,
  failed_attempts integer not null default 0,
  updated_at timestamptz not null default now()
);
alter table private.staff_lock_pins enable row level security;
revoke all on private.staff_lock_pins from public, anon, authenticated;

-- Is the signed-in staff member's current sign-in locked?
create or replace function private.screen_locked()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select p.screen_locked_session is not null
       and p.screen_locked_session = nullif(auth.jwt() ->> 'session_id', '')::uuid
      from public.profiles p where p.id = (select auth.uid())), false)
$$;
revoke all on function private.screen_locked() from public;
grant execute on function private.screen_locked() to authenticated, service_role;

-- Every admin function checks this: nothing can be done while the screen is locked.
create or replace function private.require_permission(p_permission text)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.has_permission(p_permission) then
    perform private.app_error('forbidden', p_permission);
  end if;
  if private.screen_locked() then
    perform private.app_error('screen_locked');
  end if;
end;
$$;
grant execute on function private.require_permission(text) to authenticated, service_role;

-- The app's admin context also says whether the screen is locked and whether a PIN is set.
create or replace function public.my_admin_context()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when p.id is null then null else jsonb_build_object(
    'user_id', p.id,
    'full_name', p.full_name,
    'role', r.key,
    'role_name', r.name,
    'permissions', coalesce((
      select jsonb_agg(k order by k) from (
        select rp.permission_key as k from public.role_permissions rp where rp.role_id = p.role_id
        union
        select pp.permission_key from public.profile_permissions pp where pp.profile_id = p.id) x
    ), '[]'::jsonb),
    'locked', private.screen_locked(),
    'has_lock_pin', exists (select 1 from private.staff_lock_pins l where l.profile_id = p.id)
  ) end
  from (select 1) d
  left join public.profiles p on p.id = (select auth.uid()) and p.is_active and private.mfa_verified()
  left join public.admin_roles r on r.id = p.role_id
$$;

-- On duty for longer than 3 hours without any activity → off duty (audited).
create or replace function private.expire_idle_duty()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v record;
  v_n integer := 0;
begin
  for v in
    update public.profiles set on_duty = false, on_duty_since = null
     where on_duty and greatest(last_active_at, on_duty_since) < now() - interval '3 hours'
    returning id
  loop
    perform private.audit('duty_off_idle', 'profile', v.id::text, null, null, jsonb_build_object('user_id', private.member_of(v.id)));
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;
revoke all on function private.expire_idle_duty() from public;

-- Work only goes to staff who were active in the last 3 hours (unknown = just went on duty).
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
     and coalesce(greatest(p.last_active_at, p.on_duty_since), now()) >= now() - interval '3 hours'
     and r.key not in ('manager', 'super_admin', 'courier', 'partner')
     and private.profile_has_permission(p.id, case when p_kind = 'order' then 'orders.update_fulfillment' else 'support.manage' end)
   order by case when p_kind = 'order'
              then (select count(*) from public.orders o where o.assigned_to = p.id and o.status in ('confirmed', 'processing'))
              else (select count(*) from public.support_tickets t where t.assigned_to = p.id and t.status in ('open', 'in_progress', 'waiting_customer')) end,
            coalesce(p.last_auto_assigned_at, 'epoch'::timestamptz), p.id
   limit 1
$$;
revoke all on function private.pick_on_duty_staff(text) from public;

-- The admin portal reports activity (at most every few minutes). Not while locked.
create or replace function public.staff_heartbeat()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then return; end if;
  if not private.screen_locked() then
    update public.profiles set last_active_at = now()
     where id = (select auth.uid()) and is_active and removed_at is null;
  end if;
  perform private.expire_idle_duty();
end;
$$;
revoke all on function public.staff_heartbeat() from public, anon;
grant execute on function public.staff_heartbeat() to authenticated;

-- Set or change the screen-lock PIN (4–6 digits, not 0000 / 1234-style).
create or replace function public.staff_set_lock_pin(p_pin text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if not exists (select 1 from public.profiles where id = v_uid and is_active and removed_at is null) then
    perform private.app_error('forbidden');
  end if;
  if private.screen_locked() then perform private.app_error('screen_locked'); end if;
  if p_pin is null or p_pin !~ '^[0-9]{4,6}$'
     or p_pin ~ '^(.)\1+$'
     or position(p_pin in '0123456789') > 0 or position(p_pin in '9876543210') > 0 then
    perform private.app_error('weak_pin');
  end if;
  insert into private.staff_lock_pins (profile_id, pin_hash, failed_attempts, updated_at)
  values (v_uid, extensions.crypt(p_pin, extensions.gen_salt('bf', 8)), 0, now())
  on conflict (profile_id) do update set pin_hash = excluded.pin_hash, failed_attempts = 0, updated_at = now();
  perform private.audit('screen_pin_set', 'profile', v_uid::text, null, null, jsonb_build_object('user_id', private.member_of(v_uid)));
end;
$$;
revoke all on function public.staff_set_lock_pin(text) from public, anon;
grant execute on function public.staff_set_lock_pin(text) to authenticated;

-- Lock this sign-in. On / off duty is not changed.
create or replace function public.staff_lock_screen()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_session uuid := nullif(auth.jwt() ->> 'session_id', '')::uuid;
begin
  if v_session is null or not exists (select 1 from public.profiles where id = v_uid and is_active and removed_at is null) then
    perform private.app_error('forbidden');
  end if;
  if not exists (select 1 from private.staff_lock_pins where profile_id = v_uid) then
    perform private.app_error('pin_not_set');
  end if;
  update public.profiles set screen_locked_session = v_session where id = v_uid;
  update private.staff_lock_pins set failed_attempts = 0 where profile_id = v_uid;
  perform private.audit('screen_locked', 'profile', v_uid::text, null, null, jsonb_build_object('user_id', private.member_of(v_uid)));
end;
$$;
revoke all on function public.staff_lock_screen() from public, anon;
grant execute on function public.staff_lock_screen() to authenticated;

-- Unlock with the PIN. 5 wrong PINs in a row: off duty, and the app signs the person out.
create or replace function public.staff_unlock_screen(p_pin text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_pin private.staff_lock_pins;
  v_was boolean;
begin
  if v_uid is null then perform private.app_error('forbidden'); end if;
  if not private.screen_locked() then return jsonb_build_object('ok', true); end if;
  select * into v_pin from private.staff_lock_pins where profile_id = v_uid for update;
  if found and p_pin ~ '^[0-9]{4,6}$' and v_pin.pin_hash = extensions.crypt(p_pin, v_pin.pin_hash) then
    update private.staff_lock_pins set failed_attempts = 0 where profile_id = v_uid;
    update public.profiles set screen_locked_session = null, last_active_at = now() where id = v_uid;
    perform private.audit('screen_unlocked', 'profile', v_uid::text, null, null, jsonb_build_object('user_id', private.member_of(v_uid)));
    return jsonb_build_object('ok', true);
  end if;
  update private.staff_lock_pins set failed_attempts = failed_attempts + 1 where profile_id = v_uid
  returning * into v_pin;
  if coalesce(v_pin.failed_attempts, 5) >= 5 then
    update private.staff_lock_pins set failed_attempts = 0 where profile_id = v_uid;
    select on_duty into v_was from public.profiles where id = v_uid;
    update public.profiles set screen_locked_session = null, on_duty = false, on_duty_since = null where id = v_uid;
    perform private.audit('screen_unlock_failed', 'profile', v_uid::text, null, null,
      jsonb_build_object('user_id', private.member_of(v_uid), 'went_off_duty', coalesce(v_was, false)));
    return jsonb_build_object('ok', false, 'signed_out', true);
  end if;
  return jsonb_build_object('ok', false, 'attempts_left', 5 - v_pin.failed_attempts);
end;
$$;
revoke all on function public.staff_unlock_screen(text) from public, anon;
grant execute on function public.staff_unlock_screen(text) to authenticated;

-- Staff page: sign-in emails of staff accounts only (server, after the permission check).
-- (Listing every sign-in account missed staff once there were more than 1000 accounts.)
create or replace function public.staff_account_emails()
returns table (id uuid, email text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, u.email::text from public.profiles p join auth.users u on u.id = p.id
$$;
revoke all on function public.staff_account_emails() from public, anon, authenticated;
grant execute on function public.staff_account_emails() to service_role;
