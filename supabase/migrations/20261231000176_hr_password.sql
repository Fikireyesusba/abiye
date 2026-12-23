-- =============================================================================
-- 0176 HR PORTAL: ITS OWN PASSWORD AND ITS OWN SESSIONS
--   * The HR portal (hr.abiye.site) signs in with the same email but a separate
--     HR password (private.hr_passwords, bcrypt). Each person sets it in the
--     admin portal (My account → HR portal password), confirmed with their admin
--     password; it must differ from the admin password.
--   * A session opened with the HR password is recorded in private.hr_sessions.
--     Such a session has only the hr.manage permission (has_permission, can_view,
--     my_admin_context) and no role (current_role_key), so the HR password never
--     opens the admin portal.
--   * "One device per account" now works per kind of session: signing in to the
--     HR portal ends only other HR sessions, and signing in anywhere else ends
--     every other session except HR ones (end_my_other_sessions).
-- =============================================================================

create table if not exists private.hr_passwords (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  password_hash text not null,
  updated_at timestamptz not null default now()
);
alter table private.hr_passwords enable row level security;
revoke all on private.hr_passwords from public, anon, authenticated;

create table if not exists private.hr_sessions (
  session_id uuid primary key references auth.sessions(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists hr_sessions_profile_idx on private.hr_sessions (profile_id);
alter table private.hr_sessions enable row level security;
revoke all on private.hr_sessions from public, anon, authenticated;

-- Was this request's session opened with the HR password?
create or replace function private.session_is_hr()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from private.hr_sessions h where h.session_id = nullif(auth.jwt() ->> 'session_id', '')::uuid)
$$;
revoke all on function private.session_is_hr() from public, anon;
grant execute on function private.session_is_hr() to authenticated, service_role;

-- Permissions: an HR session has hr.manage only (if the person has it at all).
create or replace function private.has_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.mfa_verified() and (p_permission = 'hr.manage' or not private.session_is_hr()) and exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.is_active
      and (exists (select 1 from public.role_permissions rp where rp.role_id = p.role_id and rp.permission_key = p_permission and rp.access = 'edit')
        or exists (select 1 from public.profile_permissions pp where pp.profile_id = p.id and pp.permission_key = p_permission and pp.access = 'edit'))
  )
$$;

create or replace function private.can_view(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.mfa_verified() and (p_permission = 'hr.manage' or not private.session_is_hr()) and exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.is_active
      and (exists (select 1 from public.role_permissions rp where rp.role_id = p.role_id and rp.permission_key = p_permission)
        or exists (select 1 from public.profile_permissions pp where pp.profile_id = p.id and pp.permission_key = p_permission))
  )
$$;

-- No role in an HR session (role checks such as Super Admin or Manager do not apply there).
create or replace function private.current_role_key()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select r.key
  from public.profiles p
  join public.admin_roles r on r.id = p.role_id
  where p.id = (select auth.uid()) and p.is_active and private.mfa_verified() and not private.session_is_hr()
$$;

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
    'hr_password_at', (select h.updated_at from private.hr_passwords h where h.profile_id = p.id)
  ) end
  from (select private.session_is_hr() as hr) s
  left join public.profiles p on p.id = (select auth.uid()) and p.is_active and private.mfa_verified()
  left join public.admin_roles r on r.id = p.role_id
$$;

-- "One device per account", per kind of session (replaces Supabase sign-out "others" after a sign-in).
create or replace function public.end_my_other_sessions()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_sid uuid := nullif(auth.jwt() ->> 'session_id', '')::uuid;
  v_hr boolean;
  v_n integer;
begin
  if v_uid is null or v_sid is null or not private.session_alive() then return 0; end if;
  v_hr := exists (select 1 from private.hr_sessions h where h.session_id = v_sid);
  delete from auth.sessions s
   where s.user_id = v_uid and s.id <> v_sid
     and exists (select 1 from private.hr_sessions h where h.session_id = s.id) = v_hr;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke all on function public.end_my_other_sessions() from public, anon;
grant execute on function public.end_my_other_sessions() to authenticated;

-- HR sign-in, step 1 (server only, after rate limiting): email + HR password → the person, or null.
create or replace function public.hr_password_check(p_email text, p_password text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.id
    from auth.users u
    join public.profiles p on p.id = u.id and p.is_active
    join private.hr_passwords h on h.profile_id = p.id
   where lower(u.email) = lower(trim(p_email)) and length(coalesce(p_password, '')) between 1 and 200
     and h.password_hash = extensions.crypt(p_password, h.password_hash)
   limit 1
$$;
revoke all on function public.hr_password_check(text, text) from public, anon, authenticated;
grant execute on function public.hr_password_check(text, text) to service_role;

-- HR sign-in, step 2 (server only): the session just opened for that person is an HR session.
create or replace function public.hr_mark_session(p_session uuid, p_user uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from auth.sessions s where s.id = p_session and s.user_id = p_user) then return false; end if;
  insert into private.hr_sessions (session_id, profile_id) values (p_session, p_user) on conflict (session_id) do nothing;
  return true;
end;
$$;
revoke all on function public.hr_mark_session(uuid, uuid) from public, anon, authenticated;
grant execute on function public.hr_mark_session(uuid, uuid) to service_role;

-- Set / change my HR password (admin portal, not from an HR session). Ends my HR sessions.
create or replace function public.set_hr_password(p_current text, p_new text)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_admin_hash text;
  v_at timestamptz := now();
begin
  if v_uid is null or not private.is_admin() or private.session_is_hr() or not private.can_view('hr.manage') then
    perform private.app_error('forbidden', 'hr_password');
  end if;
  if private.screen_locked() then perform private.app_error('screen_locked', null); end if;
  if p_new is null or length(p_new) < 12 or length(p_new) > 200 or p_new !~ '[a-z]' or p_new !~ '[A-Z]' or p_new !~ '[0-9]' then
    perform private.app_error('invalid_request', 'weak_password');
  end if;
  select u.encrypted_password into v_admin_hash from auth.users u where u.id = v_uid;
  if coalesce(v_admin_hash, '') = '' or p_current is null or length(p_current) > 200
     or v_admin_hash <> extensions.crypt(p_current, v_admin_hash) then
    perform private.app_error('invalid_request', 'current_password');
  end if;
  if v_admin_hash = extensions.crypt(p_new, v_admin_hash) then
    perform private.app_error('invalid_request', 'same_as_admin');
  end if;
  insert into private.hr_passwords (profile_id, password_hash, updated_at)
  values (v_uid, extensions.crypt(p_new, extensions.gen_salt('bf', 10)), v_at)
  on conflict (profile_id) do update set password_hash = excluded.password_hash, updated_at = excluded.updated_at;
  -- Whoever was signed in with the old HR password is signed out.
  delete from auth.sessions s where s.user_id = v_uid and s.id in (select h.session_id from private.hr_sessions h where h.profile_id = v_uid);
  perform private.audit('hr_password_set', 'profile', v_uid::text, null, null, '{}'::jsonb);
  return v_at;
end;
$$;
revoke all on function public.set_hr_password(text, text) from public, anon;
grant execute on function public.set_hr_password(text, text) to authenticated;

-- Super Admin: remove someone's HR password (they can no longer sign in to the HR portal until they set a new one).
create or replace function public.admin_clear_hr_password(p_profile uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(private.current_role_key(), '') <> 'super_admin' then perform private.app_error('forbidden', 'super_admin'); end if;
  if private.screen_locked() then perform private.app_error('screen_locked', null); end if;
  delete from private.hr_passwords h where h.profile_id = p_profile;
  delete from auth.sessions s where s.user_id = p_profile and s.id in (select h.session_id from private.hr_sessions h where h.profile_id = p_profile);
  perform private.audit('hr_password_cleared', 'profile', p_profile::text, null, null, '{}'::jsonb);
end;
$$;
revoke all on function public.admin_clear_hr_password(uuid) from public, anon;
grant execute on function public.admin_clear_hr_password(uuid) to authenticated;

-- Super Admin: who has an HR password (never the password itself).
create or replace function public.admin_hr_password_list()
returns table (profile_id uuid, full_name text, updated_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if coalesce(private.current_role_key(), '') <> 'super_admin' then perform private.app_error('forbidden', 'super_admin'); end if;
  return query select h.profile_id, p.full_name, h.updated_at
    from private.hr_passwords h join public.profiles p on p.id = h.profile_id order by p.full_name;
end;
$$;
revoke all on function public.admin_hr_password_list() from public, anon;
grant execute on function public.admin_hr_password_list() to authenticated;

-- An HR session still reads the staff profiles behind employees (sign-in account, access on / off).
drop policy if exists profiles_hr_read on public.profiles;
create policy profiles_hr_read on public.profiles for select to authenticated
  using ((select private.can_view('hr.manage')));
