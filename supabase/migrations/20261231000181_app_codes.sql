-- 0181: 6-digit codes by EMAIL or SMS for the apps; no authenticator app for couriers and shop users; order emails stop.
--
--   * sms_codes now holds codes for both channels: channel 'sms' (phone) or 'email' (email). Email codes always work
--     (they go out through Resend); SMS codes only once an SMS company is connected and switched on (as before).
--     New purpose 'device': a courier / shop user signs in on a phone that is not remembered yet.
--   * code_issue(): the same limits as SMS codes (3 per address per 10 minutes, 6 per day, 10 per network per hour);
--     the daily SMS cap applies to SMS only.
--   * code_account_for(): the account a reset / sign-in code is for — customers (by email or phone) and couriers /
--     shop users (by email or phone). Office staff keep their own sign-in (authenticator + admin rules).
--   * Couriers and shop users: password, then a code on a new phone (remembered 30 days) instead of the authenticator.
--     app_verified_sessions marks the session as verified; private.mfa_verified() accepts it for those two roles only.
--     Their old authenticator apps are removed. Fingerprint / face sign-in stays.
--   * app_reset_done(): after a reset code the password was changed by the server — every session ends, the lock opens.
--   (Orders, payments, deliveries and top-ups already reach customers by push only: the 0089 email filter.)
-- Re-runnable.

-- ---- codes: email or SMS
alter table public.sms_codes add column if not exists channel text not null default 'sms';
alter table public.sms_codes add column if not exists email text;
alter table public.sms_codes alter column phone drop not null;
alter table public.sms_codes drop constraint if exists sms_codes_phone_check;
alter table public.sms_codes drop constraint if exists sms_codes_channel_check;
alter table public.sms_codes add constraint sms_codes_channel_check check (
  (channel = 'sms' and phone ~ '^\+251[79][0-9]{8}$' and email is null)
  or (channel = 'email' and email ~ '^[^@\s]{1,64}@[^@\s]{1,189}$' and email = lower(email)));
alter table public.sms_codes drop constraint if exists sms_codes_purpose_check;
alter table public.sms_codes add constraint sms_codes_purpose_check check (purpose in ('signin', 'signup', 'reset', 'device'));
create index if not exists sms_codes_email_idx on public.sms_codes (email, created_at desc) where email is not null;

-- ---- a new code (server only; it sends the email / SMS right after). Returns the code's id.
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
begin
  if p_channel not in ('sms', 'email') then perform private.app_error('invalid_request'); end if;
  select * into v_set from public.sms_settings where id;
  if p_channel = 'sms' and not (v_set.enabled and v_set.provider <> 'none') then perform private.app_error('sms_off'); end if;
  -- Serialize per address so two requests at once cannot pass the limits together.
  perform pg_advisory_xact_lock(hashtext('code:' || coalesce(v_target, '')));
  if (select count(*) from public.sms_codes where coalesce(phone, email) = v_target and created_at > now() - interval '10 minutes') >= 3
     or (select count(*) from public.sms_codes where coalesce(phone, email) = v_target and created_at > now() - interval '24 hours') >= 6
     or (p_ip_hash is not null and (select count(*) from public.sms_codes where ip_hash = p_ip_hash and created_at > now() - interval '1 hour') >= 10) then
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

-- The SMS-only entry point stays (same behaviour).
create or replace function public.sms_code_issue(p_phone text, p_purpose text, p_user_id uuid, p_secret_hash text, p_code_hash text, p_ip_hash text)
returns uuid
language sql
security definer
set search_path = ''
as $$
  select public.code_issue('sms', p_phone, p_purpose, p_user_id, p_secret_hash, p_code_hash, p_ip_hash)
$$;
revoke all on function public.sms_code_issue(text, text, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.sms_code_issue(text, text, uuid, text, text, text) to service_role;

create or replace function public.sms_code_get(p_id uuid, p_secret_hash text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('phone', phone, 'email', email, 'channel', channel, 'purpose', purpose, 'user_id', user_id,
                            'created_at', created_at, 'expires_at', expires_at, 'verified', verified_at is not null,
                            'verified_at', verified_at, 'attempts', attempts)
    from public.sms_codes where id = p_id and secret_hash = p_secret_hash
$$;
revoke all on function public.sms_code_get(uuid, text) from public, anon, authenticated;
grant execute on function public.sms_code_get(uuid, text) to service_role;

-- ok | wrong (tries_left) | expired | locked | invalid. A number is "verified" only by an SMS code.
create or replace function public.sms_code_check(p_id uuid, p_secret_hash text, p_code_hash text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.sms_codes;
  v_set public.sms_settings;
begin
  select * into v from public.sms_codes where id = p_id and secret_hash = p_secret_hash for update;
  if not found or v.verified_at is not null then return jsonb_build_object('status', 'invalid'); end if;
  if v.attempts >= 5 then return jsonb_build_object('status', 'locked'); end if;
  if v.expires_at <= now() then return jsonb_build_object('status', 'expired'); end if;
  if v.code_hash <> p_code_hash then
    update public.sms_codes set attempts = attempts + 1 where id = v.id;
    if v.attempts + 1 >= 5 then return jsonb_build_object('status', 'locked'); end if;
    return jsonb_build_object('status', 'wrong', 'tries_left', 5 - (v.attempts + 1));
  end if;
  update public.sms_codes set verified_at = now() where id = v.id;
  if v.user_id is not null and v.channel = 'sms' then
    update public.customer_accounts set phone_verified_at = coalesce(phone_verified_at, now()) where id = v.user_id;
    select * into v_set from public.sms_settings where id;
    -- Optional: a verified number replaces the staff check for new phone accounts.
    if v_set.auto_approve and v.purpose = 'signup' then
      update public.customer_accounts set approval_status = 'approved', approved_at = now()
       where id = v.user_id and approval_status = 'pending';
      if found then
        perform private.audit('account_approved', 'customer_account', v.user_id::text, null, null,
          jsonb_build_object('by', 'phone verified by SMS code'));
      end if;
    end if;
  end if;
  return jsonb_build_object('status', 'ok', 'user_id', v.user_id, 'phone', v.phone, 'email', v.email,
                            'channel', v.channel, 'purpose', v.purpose);
end;
$$;
revoke all on function public.sms_code_check(uuid, text, text) from public, anon, authenticated;
grant execute on function public.sms_code_check(uuid, text, text) to service_role;

-- A reset code entered within the last 15 minutes, for this account (server only: lets the server set the password).
create or replace function public.code_reset_ok(p_id uuid, p_secret_hash text, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.sms_codes
                  where id = p_id and secret_hash = p_secret_hash and user_id = p_user_id and purpose = 'reset'
                    and verified_at > now() - interval '15 minutes')
$$;
revoke all on function public.code_reset_ok(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.code_reset_ok(uuid, text, uuid) to service_role;

-- ---- which account a code is for (server only). kind: customer | app (courier / shop user). Null = no such account.
create or replace function public.code_account_for(p_email text, p_phone text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with u as (
    select au.id, lower(au.email) as login, au.email_confirmed_at
      from auth.users au
     where (p_email is not null and lower(au.email) = lower(trim(p_email)))
        or (p_phone is not null and au.id in (
              select c.id from public.customer_accounts c where c.phone = p_phone
              union all
              select p.id from public.profiles p join public.admin_roles r on r.id = p.role_id
               where p.phone = p_phone and r.key in ('courier', 'partner')))
  )
  select jsonb_build_object(
           'user_id', u.id,
           'kind', case when r.key in ('courier', 'partner') then 'app' else 'customer' end,
           'login', u.login,
           -- A real mailbox (phone accounts sign in with a made-up address that receives nothing).
           'email', case when u.login like '%.invalid' then null else u.login end,
           'phone', coalesce(p.phone, c.phone),
           'confirmed', u.email_confirmed_at is not null,
           'active', coalesce(p.is_active, c.deactivated_at is null))
    from u
    left join public.profiles p on p.id = u.id
    left join public.admin_roles r on r.id = p.role_id
    left join public.customer_accounts c on c.id = u.id
   where (p.id is null and c.id is not null) or r.key in ('courier', 'partner')
   limit 1
$$;
revoke all on function public.code_account_for(text, text) from public, anon, authenticated;
grant execute on function public.code_account_for(text, text) to service_role;

-- ---- couriers and shop users: a code instead of the authenticator
create table if not exists private.app_verified_sessions (
  session_id  uuid primary key,
  user_id     uuid not null references auth.users(id) on delete cascade,
  how         text not null check (how in ('code', 'device')),
  verified_at timestamptz not null default now()
);
create index if not exists app_verified_sessions_user_idx on private.app_verified_sessions (user_id);
alter table private.app_verified_sessions enable row level security;
revoke all on private.app_verified_sessions from anon, authenticated;

create or replace function public.app_session_verify(p_user_id uuid, p_session_id uuid, p_how text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.profiles p join public.admin_roles r on r.id = p.role_id
                  where p.id = p_user_id and p.is_active and r.key in ('courier', 'partner')) then
    return false;
  end if;
  if not exists (select 1 from auth.sessions s where s.id = p_session_id and s.user_id = p_user_id) then return false; end if;
  insert into private.app_verified_sessions (session_id, user_id, how) values (p_session_id, p_user_id, p_how)
  on conflict (session_id) do nothing;
  delete from private.app_verified_sessions v where v.user_id = p_user_id
     and not exists (select 1 from auth.sessions s where s.id = v.session_id);
  return true;
end;
$$;
revoke all on function public.app_session_verify(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.app_session_verify(uuid, uuid, text) to service_role;

-- The second step: the authenticator (aal2), or — couriers and shop users only — a code / remembered phone.
create or replace function private.mfa_verified()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.session_alive() and (
    coalesce((select auth.jwt() ->> 'aal'), 'aal1') = 'aal2'
    or exists (
      select 1 from private.app_verified_sessions v
        join public.profiles p on p.id = v.user_id
        join public.admin_roles r on r.id = p.role_id
       where v.session_id = nullif(auth.jwt() ->> 'session_id', '')::uuid
         and v.user_id = (select auth.uid())
         and r.key in ('courier', 'partner')))
$$;
grant execute on function private.mfa_verified() to authenticated, service_role;

-- After a reset code the server set a new password: sign out everywhere, open a lock.
create or replace function public.app_reset_done(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := (select lower(email) from auth.users where id = p_user_id);
begin
  if v_email is null then return; end if;
  delete from auth.sessions where user_id = p_user_id;
  delete from private.app_verified_sessions where user_id = p_user_id;
  if exists (select 1 from public.login_lockouts where email = v_email and locked_at is not null) then
    perform private.audit('account_unlocked', 'account', p_user_id::text, null, null,
      jsonb_build_object('user_id', private.member_of(p_user_id), 'how', 'reset_code'));
  end if;
  delete from public.login_lockouts where email = v_email;
  perform private.audit('password_reset_by_code', 'account', p_user_id::text, null, null, '{}'::jsonb);
end;
$$;
revoke all on function public.app_reset_done(uuid) from public, anon, authenticated;
grant execute on function public.app_reset_done(uuid) to service_role;

-- Couriers and shop users no longer use an authenticator app: remove theirs (fingerprint / face keys stay).
delete from auth.mfa_factors f
 where f.factor_type = 'totp'
   and f.user_id in (select p.id from public.profiles p join public.admin_roles r on r.id = p.role_id where r.key in ('courier', 'partner'));
