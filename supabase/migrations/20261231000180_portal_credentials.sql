-- =============================================================================
-- 0180 PORTAL SIGN-INS (HR portal and Service portal)
--   * Each portal has its own password per person (same email). People can no longer set it themselves:
--     a Super Admin, or Engineering with "Portal sign-ins" (portal_access.manage), sets it (a new random
--     password shown once), unlocks it or removes it — Admin portal → System → Portal sign-ins.
--   * 3 wrong passwords within 10 minutes lock that portal sign-in. Even the right password is refused until
--     it is unlocked or reset. The lock opens a REQ- ticket for the technical team automatically.
--   * The service portal now signs in with its own password too (a "service" session), so signing in there
--     does not end the admin portal session, and the admin password does not open the service portal.
--   * Existing HR passwords keep working (copied over).
-- =============================================================================

create table if not exists private.portal_passwords (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  portal text not null check (portal in ('hr', 'service')),
  password_hash text not null,
  set_by uuid references public.profiles(id) on delete set null,
  set_at timestamptz not null default now(),
  locked_at timestamptz,
  locked_ticket text,
  last_sign_in_at timestamptz,
  primary key (profile_id, portal)
);
alter table private.portal_passwords enable row level security;
revoke all on private.portal_passwords from public, anon, authenticated;

create table if not exists private.portal_login_failures (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  portal text not null,
  at timestamptz not null default now()
);
create index if not exists portal_login_failures_idx on private.portal_login_failures (profile_id, portal, at desc);
alter table private.portal_login_failures enable row level security;
revoke all on private.portal_login_failures from public, anon, authenticated;

-- HR passwords set before 0180 keep working.
insert into private.portal_passwords (profile_id, portal, password_hash, set_at)
select h.profile_id, 'hr', h.password_hash, h.updated_at from private.hr_passwords h
on conflict (profile_id, portal) do nothing;

insert into public.admin_permissions (key, description, audience)
values ('portal_access.manage', 'Portal sign-ins: set, reset, unlock and remove HR portal and Service portal passwords', 'staff')
on conflict (key) do nothing;
insert into public.role_permissions (role_id, permission_key, access)
select r.id, 'portal_access.manage', 'edit' from public.admin_roles r where r.key in ('super_admin', 'engineering')
on conflict do nothing;

-- Service portal sessions: like HR sessions, recorded at sign-in.
create or replace function private.session_is_service()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from private.portal_sessions ps where ps.session_id = nullif(auth.jwt() ->> 'session_id', '')::uuid and ps.portal = 'service')
$$;
revoke all on function private.session_is_service() from public, anon;
grant execute on function private.session_is_service() to authenticated, service_role;

-- Sign-in step 1 (server only, after rate limiting): email + portal password.
-- {ok, user_id} | {ok:false} | {ok:false, locked:true, ticket}. 3 wrong passwords in 10 minutes lock it.
create or replace function public.portal_password_check(p_email text, p_password text, p_portal text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
  v_name text;
  c private.portal_passwords;
  v_fails integer;
  v_ticket text;
  v_label text := case p_portal when 'hr' then 'HR portal' else 'Service portal' end;
begin
  if p_portal not in ('hr', 'service') then return jsonb_build_object('ok', false); end if;
  select p.id, p.full_name into v_uid, v_name from auth.users u join public.profiles p on p.id = u.id and p.is_active
   where lower(u.email) = lower(trim(p_email)) limit 1;
  if v_uid is null then return jsonb_build_object('ok', false); end if;
  select * into c from private.portal_passwords where profile_id = v_uid and portal = p_portal for update;
  if c.profile_id is null then return jsonb_build_object('ok', false); end if;
  if c.locked_at is not null then return jsonb_build_object('ok', false, 'locked', true, 'ticket', c.locked_ticket); end if;
  if length(coalesce(p_password, '')) between 1 and 200 and c.password_hash = extensions.crypt(p_password, c.password_hash) then
    delete from private.portal_login_failures where profile_id = v_uid and portal = p_portal;
    update private.portal_passwords set last_sign_in_at = now() where profile_id = v_uid and portal = p_portal;
    return jsonb_build_object('ok', true, 'user_id', v_uid);
  end if;
  insert into private.portal_login_failures (profile_id, portal) values (v_uid, p_portal);
  select count(*) into v_fails from private.portal_login_failures
   where profile_id = v_uid and portal = p_portal and at > now() - interval '10 minutes';
  if v_fails < 3 then return jsonb_build_object('ok', false); end if;
  -- Locked: a request for the technical team, in the person's name.
  insert into public.internal_tickets (kind, category, title, body, priority, status, requester_id, last_activity_by, record_type)
  values ('engineering', 'account', left(format('Unlock %s sign-in: %s', v_label, coalesce(v_name, 'staff member')), 120),
          format('The %s sign-in of %s was locked after 3 wrong passwords within 10 minutes (%s).%sCheck with the person, then reset or unlock it in Admin portal → System → Portal sign-ins.',
                 v_label, coalesce(v_name, 'this person'), to_char(now() at time zone 'Europe/Warsaw', 'DD.MM.YYYY HH24:MI'), E'\n\n'),
          'high', 'open', v_uid, v_uid, 'request')
  returning number into v_ticket;
  update private.portal_passwords set locked_at = now(), locked_ticket = v_ticket where profile_id = v_uid and portal = p_portal;
  delete from auth.sessions s where s.user_id = v_uid and private.session_kind(s.id) = p_portal;
  perform private.audit('portal_locked', 'profile', v_uid::text, null, null, jsonb_build_object('portal', p_portal, 'ticket', v_ticket));
  return jsonb_build_object('ok', false, 'locked', true, 'ticket', v_ticket, 'just_locked', true);
end;
$$;
revoke all on function public.portal_password_check(text, text, text) from public, anon, authenticated;
grant execute on function public.portal_password_check(text, text, text) to service_role;

-- Mark a just-opened session as an HR or service session (server only).
create or replace function public.portal_mark_session(p_session uuid, p_user uuid, p_portal text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_portal not in ('hr', 'service') or not exists (select 1 from auth.sessions s where s.id = p_session and s.user_id = p_user) then return false; end if;
  if p_portal = 'hr' then
    insert into private.hr_sessions (session_id, profile_id) values (p_session, p_user) on conflict (session_id) do nothing;
  else
    insert into private.portal_sessions (session_id, profile_id, portal) values (p_session, p_user, 'service') on conflict (session_id) do nothing;
  end if;
  return true;
end;
$$;
revoke all on function public.portal_mark_session(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.portal_mark_session(uuid, uuid, text) to service_role;

-- Old ways in are closed: nobody sets their own portal password, and the plain HR check is gone.
drop function if exists public.set_hr_password(text, text);
drop function if exists public.hr_password_check(text, text);
drop function if exists public.admin_clear_hr_password(uuid);
drop function if exists public.admin_hr_password_list();

-- ---- Managing portal sign-ins (Admin portal → System → Portal sign-ins) -------------------------------------
create or replace function private.require_portal_manager()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.has_permission('portal_access.manage') then perform private.app_error('forbidden'); end if;
  if private.screen_locked() then perform private.app_error('screen_locked', null); end if;
end;
$$;
revoke all on function private.require_portal_manager() from public, anon;

-- Everyone on staff (not couriers or shop users), with their HR and Service portal sign-ins.
create or replace function public.portal_access_list()
returns table (profile_id uuid, full_name text, email text, role_name text, is_employee boolean, may_hr boolean, may_service boolean,
               hr_set_at timestamptz, hr_locked_at timestamptz, hr_ticket text, hr_last timestamptz,
               service_set_at timestamptz, service_locked_at timestamptz, service_ticket text, service_last timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.can_view('portal_access.manage') then perform private.app_error('forbidden'); end if;
  return query
  with perms as (
    select p.id, array(select rp.permission_key from public.role_permissions rp where rp.role_id = p.role_id
                       union select pp.permission_key from public.profile_permissions pp where pp.profile_id = p.id) as keys
      from public.profiles p)
  select p.id, p.full_name, u.email::text, r.name,
         exists (select 1 from public.employees e where e.profile_id = p.id and e.status <> 'terminated'),
         'hr.manage' = any(k.keys) or exists (select 1 from public.employees e where e.profile_id = p.id and e.status <> 'terminated'),
         k.keys && array['internal_tickets.create', 'internal_tickets.engineering', 'support.view', 'queue.level_one', 'queue.level_two', 'queue.level_three', 'queue.hr', 'queue.finance', 'queue.manage', 'changes.approve'],
         h.set_at, h.locked_at, h.locked_ticket, h.last_sign_in_at,
         s.set_at, s.locked_at, s.locked_ticket, s.last_sign_in_at
    from public.profiles p
    join public.admin_roles r on r.id = p.role_id and r.key not in ('courier', 'partner')
    join auth.users u on u.id = p.id
    join perms k on k.id = p.id
    left join private.portal_passwords h on h.profile_id = p.id and h.portal = 'hr'
    left join private.portal_passwords s on s.profile_id = p.id and s.portal = 'service'
   where p.is_active
   order by (h.locked_at is not null or s.locked_at is not null) desc, p.full_name;
end;
$$;
revoke all on function public.portal_access_list() from public, anon;
grant execute on function public.portal_access_list() to authenticated;

-- A new random password (returned once, to be given to the person). Unlocks and ends that person's sessions there.
create or replace function public.portal_set_password(p_profile uuid, p_portal text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pw text;
  v_role text;
begin
  perform private.require_portal_manager();
  if p_portal not in ('hr', 'service') then perform private.app_error('invalid_request', 'portal'); end if;
  if p_profile = (select auth.uid()) and coalesce(private.current_role_key(), '') <> 'super_admin' then
    perform private.app_error('forbidden', 'own password');
  end if;
  select r.key into v_role from public.profiles p join public.admin_roles r on r.id = p.role_id where p.id = p_profile and p.is_active;
  if v_role is null or v_role in ('courier', 'partner') then perform private.app_error('not_found'); end if;
  -- 4 groups of 4 (letters and digits, no look-alikes), e.g. "Kq7m-Xa3P-9tRw-H2e4".
  select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789', 1 + (get_byte(b, i) % 55), 1)
                    || case when i in (3, 7, 11) then '-' else '' end, '' order by i)
    into v_pw from (select extensions.gen_random_bytes(16) as b) x, generate_series(0, 15) i;
  v_pw := v_pw || 'a7';  -- always a lower-case letter and a digit as well
  insert into private.portal_passwords (profile_id, portal, password_hash, set_by, set_at, locked_at, locked_ticket)
  values (p_profile, p_portal, extensions.crypt(v_pw, extensions.gen_salt('bf', 10)), (select auth.uid()), now(), null, null)
  on conflict (profile_id, portal) do update set password_hash = excluded.password_hash, set_by = excluded.set_by, set_at = excluded.set_at,
    locked_at = null, locked_ticket = null;
  delete from private.portal_login_failures where profile_id = p_profile and portal = p_portal;
  delete from auth.sessions s where s.user_id = p_profile and private.session_kind(s.id) = p_portal;
  perform private.audit('portal_password_set', 'profile', p_profile::text, null, null, jsonb_build_object('portal', p_portal));
  return v_pw;
end;
$$;
revoke all on function public.portal_set_password(uuid, text) from public, anon;
grant execute on function public.portal_set_password(uuid, text) to authenticated;

-- Unlock (the same password works again).
create or replace function public.portal_unlock(p_profile uuid, p_portal text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_portal_manager();
  update private.portal_passwords set locked_at = null, locked_ticket = null where profile_id = p_profile and portal = p_portal and locked_at is not null;
  if not found then perform private.app_error('not_found'); end if;
  delete from private.portal_login_failures where profile_id = p_profile and portal = p_portal;
  perform private.audit('portal_unlocked', 'profile', p_profile::text, null, null, jsonb_build_object('portal', p_portal));
end;
$$;
revoke all on function public.portal_unlock(uuid, text) from public, anon;
grant execute on function public.portal_unlock(uuid, text) to authenticated;

-- Remove the sign-in (and sign the person out of that portal).
create or replace function public.portal_remove(p_profile uuid, p_portal text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_portal_manager();
  delete from private.portal_passwords where profile_id = p_profile and portal = p_portal;
  if not found then perform private.app_error('not_found'); end if;
  delete from private.portal_login_failures where profile_id = p_profile and portal = p_portal;
  delete from auth.sessions s where s.user_id = p_profile and private.session_kind(s.id) = p_portal;
  perform private.audit('portal_password_removed', 'profile', p_profile::text, null, null, jsonb_build_object('portal', p_portal));
end;
$$;
revoke all on function public.portal_remove(uuid, text) from public, anon;
grant execute on function public.portal_remove(uuid, text) to authenticated;

-- The admin context says which portal this session belongs to.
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
      where not s.hr or x.k = 'hr.manage'
    ), '[]'::jsonb),
    'edit_permissions', coalesce((
      select jsonb_agg(k order by k) from (
        select rp.permission_key as k from public.role_permissions rp where rp.role_id = p.role_id and rp.access = 'edit'
        union
        select pp.permission_key from public.profile_permissions pp where pp.profile_id = p.id and pp.access = 'edit') x
      where not s.hr or x.k = 'hr.manage'
    ), '[]'::jsonb),
    'locked', private.screen_locked(),
    'has_lock_pin', exists (select 1 from private.staff_lock_pins l where l.profile_id = p.id),
    'hr_session', s.hr,
    'service_session', private.session_is_service()
  ) end
  from (select private.session_is_hr() as hr) s
  left join public.profiles p on p.id = (select auth.uid()) and p.is_active and private.mfa_verified()
  left join public.admin_roles r on r.id = p.role_id
$$;
