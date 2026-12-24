-- 0186: office staff sign in with three steps: work email + password, a 6-digit code sent to the work email, then the
-- authenticator code. Same for the admin portal, the HR portal and the Service portal.
--
--   * sms_codes gets purpose 'staff' (email only). code_issue(): staff codes allow 10 per address per 10 minutes and
--     40 a day, with no per-network limit (a whole office shares one network); other codes keep their limits.
--   * private.staff_code_sessions: sessions that entered a right emailed code. staff_code_verify() (server only) marks one.
--   * private.mfa_verified(): for office staff an authenticator (aal2) session only counts once its emailed code was
--     entered too. Couriers / shop users (0181) and everyone else: unchanged.
--   * my_staff_status() also says 'email_code' (this session entered its emailed code).
-- Re-runnable.

-- ---- codes: purpose 'staff' (always by email)
alter table public.sms_codes drop constraint if exists sms_codes_purpose_check;
alter table public.sms_codes add constraint sms_codes_purpose_check check (purpose in ('signin', 'signup', 'reset', 'device', 'staff'));
alter table public.sms_codes drop constraint if exists sms_codes_staff_email_check;
alter table public.sms_codes add constraint sms_codes_staff_email_check check (purpose <> 'staff' or channel = 'email');

create or replace function public.code_issue(p_channel text, p_target text, p_purpose text, p_user_id uuid,
                                             p_secret_hash text, p_code_hash text, p_ip_hash text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_set public.sms_settings;
  v_id  uuid;
  v_target text := case when p_channel = 'email' then lower(trim(p_target)) else trim(p_target) end;
  v_staff boolean := p_purpose = 'staff';
  v_per10 integer := 3;
  v_perday integer := 6;
begin
  if v_staff then v_per10 := 10; v_perday := 40; end if;
  if p_channel not in ('sms', 'email') then perform private.app_error('invalid_request'); end if;
  if v_staff and p_channel <> 'email' then perform private.app_error('invalid_request'); end if;
  select * into v_set from public.sms_settings where id;
  if p_channel = 'sms' and not (v_set.enabled and v_set.provider <> 'none') then perform private.app_error('sms_off'); end if;
  -- Serialize per address so two requests at once cannot pass the limits together.
  perform pg_advisory_xact_lock(hashtext('code:' || coalesce(v_target, '')));
  if (select count(*) from public.sms_codes where coalesce(phone, email) = v_target and created_at > now() - interval '10 minutes'
         and (purpose = 'staff') = v_staff) >= v_per10
     or (select count(*) from public.sms_codes where coalesce(phone, email) = v_target and created_at > now() - interval '24 hours'
         and (purpose = 'staff') = v_staff) >= v_perday
     or (not v_staff and p_ip_hash is not null and (select count(*) from public.sms_codes
           where ip_hash = p_ip_hash and purpose <> 'staff' and created_at > now() - interval '1 hour') >= 10) then
    perform private.app_error('rate_limited');
  end if;
  if p_channel = 'sms' and (select count(*) from public.sms_codes where channel = 'sms' and created_at > now() - interval '24 hours') >= v_set.daily_limit then
    perform private.app_error('sms_daily_limit');
  end if;
  -- Older unused codes for this address and purpose stop working.
  update public.sms_codes set expires_at = least(expires_at, now())
   where coalesce(phone, email) = v_target and purpose = p_purpose and verified_at is null and expires_at > now();
  insert into public.sms_codes (channel, phone, email, purpose, user_id, secret_hash, code_hash, ip_hash, expires_at)
  values (p_channel, case when p_channel = 'sms' then v_target end, case when p_channel = 'email' then v_target end,
          p_purpose, p_user_id, p_secret_hash, p_code_hash, p_ip_hash,
          now() + case when p_channel = 'email' then interval '10 minutes' else interval '5 minutes' end)
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.code_issue(text, text, text, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.code_issue(text, text, text, uuid, text, text, text) to service_role;

-- ---- office staff: sessions that entered their emailed code
create table if not exists private.staff_code_sessions (
  session_id  uuid primary key,
  user_id     uuid not null references auth.users(id) on delete cascade,
  verified_at timestamptz not null default now()
);
create index if not exists staff_code_sessions_user_idx on private.staff_code_sessions (user_id);
alter table private.staff_code_sessions enable row level security;
revoke all on private.staff_code_sessions from public, anon, authenticated;

-- Active office staff (not couriers / shop users). No mfa check: used inside mfa_verified().
create or replace function private.office_staff_uid(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.profiles p join public.admin_roles r on r.id = p.role_id
                  where p.id = p_user and p.is_active and r.key not in ('courier', 'partner'))
$$;
revoke all on function private.office_staff_uid(uuid) from public, anon;
grant execute on function private.office_staff_uid(uuid) to authenticated, service_role;

-- This session entered its emailed code. (A token without a session id — never issued by Supabase sign-in, only by
-- tests — is treated like private.session_alive() treats it.)
create or replace function private.staff_code_ok()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case when nullif(auth.jwt() ->> 'session_id', '') is null then true
              else exists (select 1 from private.staff_code_sessions s
                            where s.session_id = (auth.jwt() ->> 'session_id')::uuid
                              and s.user_id = (select auth.uid())) end
$$;
revoke all on function private.staff_code_ok() from public, anon;
grant execute on function private.staff_code_ok() to authenticated, service_role;

-- Server only, after a right code for this person: mark the session (the session must exist and belong to them).
create or replace function public.staff_code_verify(p_user_id uuid, p_session_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.office_staff_uid(p_user_id) then return false; end if;
  if not exists (select 1 from auth.sessions s where s.id = p_session_id and s.user_id = p_user_id) then return false; end if;
  insert into private.staff_code_sessions (session_id, user_id) values (p_session_id, p_user_id)
  on conflict (session_id) do nothing;
  delete from private.staff_code_sessions v where v.user_id = p_user_id
     and not exists (select 1 from auth.sessions s where s.id = v.session_id);
  return true;
end;
$$;
revoke all on function public.staff_code_verify(uuid, uuid) from public, anon, authenticated;
grant execute on function public.staff_code_verify(uuid, uuid) to service_role;

-- The second step: office staff need the emailed code AND the authenticator; couriers / shop users a code or a
-- remembered phone (0181); anyone else the authenticator.
create or replace function private.mfa_verified()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.session_alive() and (
    (coalesce((select auth.jwt() ->> 'aal'), 'aal1') = 'aal2'
     and (private.staff_code_ok() or not private.office_staff_uid((select auth.uid()))))
    or exists (
      select 1 from private.app_verified_sessions v
        join public.profiles p on p.id = v.user_id
        join public.admin_roles r on r.id = p.role_id
       where v.session_id = nullif(auth.jwt() ->> 'session_id', '')::uuid
         and v.user_id = (select auth.uid())
         and r.key in ('courier', 'partner')))
$$;
grant execute on function private.mfa_verified() to authenticated, service_role;

create or replace function public.my_staff_status()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'staff', exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_active),
    'mfa_verified', private.mfa_verified(),
    'email_code', private.staff_code_ok(),
    'role', (select r.key from public.profiles p join public.admin_roles r on r.id = p.role_id
              where p.id = (select auth.uid()) and p.is_active))
$$;

-- CHECK: should return true
-- select exists (select 1 from pg_proc where proname = 'staff_code_verify')
--    and pg_get_functiondef('private.mfa_verified'::regproc) like '%staff_code_ok%'
--    and pg_get_constraintdef((select oid from pg_constraint where conname = 'sms_codes_purpose_check')) like '%staff%';
