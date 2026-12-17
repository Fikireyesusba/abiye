-- 0138: SMS code verification for phone accounts (customer app) — PREPARED, SWITCHED OFF.
-- Until the Super Admin switches it on (Admin → SMS verification, only possible once an SMS provider is connected and its
-- keys are in Vercel) everything works as today: phone + password, staff approve new phone accounts.
--
--   * sms_settings (one row): on/off, provider, test mode (+ tester phones), when to ask for a code at sign-in
--     ('every' sign-in or only on a 'new_device'), code at sign-up, approve automatically once the number is verified,
--     and a daily limit of SMS (protects against SMS fraud costs).
--   * sms_codes: one row per code sent. Only HASHES are stored: the code is hashed together with a random secret that only
--     lives in the customer's browser cookie, so a copy of the database is useless. 5 minutes, 5 tries, then a new code.
--     Limits: 3 codes per number per 10 minutes, 6 per day, 10 per network per hour, and the daily limit for all.
--   * customer_trusted_devices: "remember this device for 30 days" (only a hash of the device token).
--   * customer_accounts.phone_verified_at: set the first time a code sent to the number is entered.
-- All tables: RLS on, nothing for anon/authenticated; the website server (service role) uses the functions below.
-- Re-runnable.

-- ---- settings (one row, off)
create table if not exists public.sms_settings (
  id            boolean primary key default true check (id),
  enabled       boolean not null default false,
  provider      text not null default 'none' check (provider in ('none', 'afromessage', 'geezsms', 'twilio')),
  test_mode     boolean not null default true,
  test_phones   text[] not null default '{}' check (cardinality(test_phones) <= 20),
  signin_mode   text not null default 'new_device' check (signin_mode in ('every', 'new_device')),
  on_signup     boolean not null default true,
  auto_approve  boolean not null default false,
  daily_limit   integer not null default 500 check (daily_limit between 10 and 100000),
  updated_at    timestamptz not null default now(),
  updated_by    uuid references auth.users(id) on delete set null,
  constraint sms_provider_when_on check (not enabled or provider <> 'none')
);
insert into public.sms_settings (id) values (true) on conflict (id) do nothing;
alter table public.sms_settings enable row level security;
revoke all on public.sms_settings from anon, authenticated;
grant select on public.sms_settings to authenticated;
drop policy if exists sms_settings_read on public.sms_settings;
create policy sms_settings_read on public.sms_settings for select to authenticated
  using ((select private.has_permission('settings.manage')));

-- ---- codes (hashes only)
create table if not exists public.sms_codes (
  id            uuid primary key default gen_random_uuid(),
  phone         text not null check (phone ~ '^\+251[79][0-9]{8}$'),
  purpose       text not null check (purpose in ('signin', 'signup', 'reset')),
  user_id       uuid references auth.users(id) on delete cascade,
  secret_hash   text not null check (secret_hash ~ '^[0-9a-f]{64}$'),
  code_hash     text not null check (code_hash ~ '^[0-9a-f]{64}$'),
  attempts      smallint not null default 0 check (attempts between 0 and 10),
  ip_hash       text check (ip_hash is null or char_length(ip_hash) <= 64),
  created_at    timestamptz not null default now(),
  expires_at    timestamptz not null,
  verified_at   timestamptz
);
create index if not exists sms_codes_phone_idx on public.sms_codes (phone, created_at desc);
create index if not exists sms_codes_ip_idx on public.sms_codes (ip_hash, created_at desc);
create index if not exists sms_codes_day_idx on public.sms_codes (created_at);
alter table public.sms_codes enable row level security;
revoke all on public.sms_codes from anon, authenticated;

-- ---- trusted devices ("remember this device")
create table if not exists public.customer_trusted_devices (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  token_hash    text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_at    timestamptz not null default now(),
  expires_at    timestamptz not null,
  last_used_at  timestamptz
);
create index if not exists customer_trusted_devices_user_idx on public.customer_trusted_devices (user_id, created_at desc);
alter table public.customer_trusted_devices enable row level security;
revoke all on public.customer_trusted_devices from anon, authenticated;

alter table public.customer_accounts add column if not exists phone_verified_at timestamptz;

-- ---- is a code needed for this number? (on, a provider, and in test mode only the tester numbers)
create or replace function public.sms_required_for(p_phone text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'required', s.enabled and s.provider <> 'none' and (not s.test_mode or p_phone = any (s.test_phones)),
    'provider', s.provider, 'test_mode', s.test_mode, 'signin_mode', s.signin_mode, 'on_signup', s.on_signup)
    from public.sms_settings s where s.id
$$;
revoke all on function public.sms_required_for(text) from public, anon, authenticated;
grant execute on function public.sms_required_for(text) to service_role;

-- ---- a new code (server only; it sends the SMS right after). Returns the code's id.
create or replace function public.sms_code_issue(p_phone text, p_purpose text, p_user_id uuid, p_secret_hash text, p_code_hash text, p_ip_hash text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_set public.sms_settings;
  v_id  uuid;
begin
  select * into v_set from public.sms_settings where id;
  if not (v_set.enabled and v_set.provider <> 'none') then perform private.app_error('sms_off'); end if;
  -- Serialize per number so two requests at once cannot pass the limits together.
  perform pg_advisory_xact_lock(hashtext('sms:' || coalesce(p_phone, '')));
  if (select count(*) from public.sms_codes where phone = p_phone and created_at > now() - interval '10 minutes') >= 3
     or (select count(*) from public.sms_codes where phone = p_phone and created_at > now() - interval '24 hours') >= 6
     or (p_ip_hash is not null and (select count(*) from public.sms_codes where ip_hash = p_ip_hash and created_at > now() - interval '1 hour') >= 10) then
    perform private.app_error('rate_limited');
  end if;
  if (select count(*) from public.sms_codes where created_at > now() - interval '24 hours') >= v_set.daily_limit then
    perform private.app_error('sms_daily_limit');
  end if;
  -- Older unused codes for this number and purpose stop working.
  update public.sms_codes set expires_at = least(expires_at, now())
   where phone = p_phone and purpose = p_purpose and verified_at is null and expires_at > now();
  insert into public.sms_codes (phone, purpose, user_id, secret_hash, code_hash, ip_hash, expires_at)
  values (p_phone, p_purpose, p_user_id, p_secret_hash, p_code_hash, p_ip_hash, now() + interval '5 minutes')
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.sms_code_issue(text, text, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.sms_code_issue(text, text, uuid, text, text, text) to service_role;

-- ---- the code waiting in this browser (server only): number, purpose, account, when sent
create or replace function public.sms_code_get(p_id uuid, p_secret_hash text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('phone', phone, 'purpose', purpose, 'user_id', user_id, 'created_at', created_at,
                            'expires_at', expires_at, 'verified', verified_at is not null, 'attempts', attempts)
    from public.sms_codes where id = p_id and secret_hash = p_secret_hash
$$;
revoke all on function public.sms_code_get(uuid, text) from public, anon, authenticated;
grant execute on function public.sms_code_get(uuid, text) to service_role;

-- ---- check a code (server only). Returns a status, never raises, so a wrong try is counted.
--   ok | wrong (tries_left) | expired | locked | invalid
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
  if v.user_id is not null then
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
  return jsonb_build_object('status', 'ok', 'user_id', v.user_id, 'phone', v.phone, 'purpose', v.purpose);
end;
$$;
revoke all on function public.sms_code_check(uuid, text, text) from public, anon, authenticated;
grant execute on function public.sms_code_check(uuid, text, text) to service_role;

-- ---- remember this device for 30 days (server only); at most 5 per account
create or replace function public.sms_trust_device(p_user_id uuid, p_token_hash text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.customer_trusted_devices (user_id, token_hash, expires_at)
  values (p_user_id, p_token_hash, now() + interval '30 days')
  on conflict (token_hash) do update set expires_at = excluded.expires_at, last_used_at = now();
  delete from public.customer_trusted_devices
   where user_id = p_user_id and (expires_at < now() or id not in (
     select id from public.customer_trusted_devices where user_id = p_user_id order by created_at desc limit 5));
end;
$$;
revoke all on function public.sms_trust_device(uuid, text) from public, anon, authenticated;
grant execute on function public.sms_trust_device(uuid, text) to service_role;

create or replace function public.sms_device_trusted(p_user_id uuid, p_token_hash text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.customer_trusted_devices set last_used_at = now()
   where user_id = p_user_id and token_hash = p_token_hash and expires_at > now();
  return found;
end;
$$;
revoke all on function public.sms_device_trusted(uuid, text) from public, anon, authenticated;
grant execute on function public.sms_device_trusted(uuid, text) to service_role;

-- ---- Super Admin: the settings
create or replace function public.admin_set_sms_settings(
  p_enabled boolean, p_provider text, p_test_mode boolean, p_test_phones text[], p_signin_mode text,
  p_on_signup boolean, p_auto_approve boolean, p_daily_limit integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old public.sms_settings;
  v_phones text[];
begin
  if private.current_role_key() is distinct from 'super_admin' then perform private.app_error('forbidden'); end if;
  select coalesce(array_agg(distinct p order by p), '{}') into v_phones
    from (select btrim(x) as p from unnest(coalesce(p_test_phones, '{}')) x) t where p <> '';
  if p_provider is null or p_provider not in ('none', 'afromessage', 'geezsms', 'twilio')
     or p_signin_mode is null or p_signin_mode not in ('every', 'new_device')
     or p_daily_limit is null or p_daily_limit not between 10 and 100000
     or cardinality(v_phones) > 20
     or exists (select 1 from unnest(v_phones) p where p !~ '^\+251[79][0-9]{8}$')
     or (coalesce(p_enabled, false) and p_provider = 'none') then
    perform private.app_error('invalid_request');
  end if;
  select * into v_old from public.sms_settings where id for update;
  update public.sms_settings
     set enabled = coalesce(p_enabled, false), provider = p_provider, test_mode = coalesce(p_test_mode, true),
         test_phones = v_phones, signin_mode = p_signin_mode, on_signup = coalesce(p_on_signup, true),
         auto_approve = coalesce(p_auto_approve, false), daily_limit = p_daily_limit,
         updated_at = now(), updated_by = (select auth.uid())
   where id;
  perform private.audit('sms_settings', 'sms_settings', 'main',
    jsonb_build_object('enabled', v_old.enabled, 'provider', v_old.provider, 'test_mode', v_old.test_mode, 'signin_mode', v_old.signin_mode,
                       'on_signup', v_old.on_signup, 'auto_approve', v_old.auto_approve, 'daily_limit', v_old.daily_limit, 'testers', cardinality(v_old.test_phones)),
    jsonb_build_object('enabled', coalesce(p_enabled, false), 'provider', p_provider, 'test_mode', coalesce(p_test_mode, true), 'signin_mode', p_signin_mode,
                       'on_signup', coalesce(p_on_signup, true), 'auto_approve', coalesce(p_auto_approve, false), 'daily_limit', p_daily_limit, 'testers', cardinality(v_phones)));
end;
$$;
revoke all on function public.admin_set_sms_settings(boolean, text, boolean, text[], text, boolean, boolean, integer) from public, anon;
grant execute on function public.admin_set_sms_settings(boolean, text, boolean, text[], text, boolean, boolean, integer) to authenticated;

-- ---- Super Admin: numbers for the last 24 hours (no phone numbers, no codes)
create or replace function public.admin_sms_stats()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if private.current_role_key() is distinct from 'super_admin' then perform private.app_error('forbidden'); end if;
  return (select jsonb_build_object(
    'sent', count(*),
    'verified', count(*) filter (where verified_at is not null),
    'locked', count(*) filter (where attempts >= 5),
    'signin', count(*) filter (where purpose = 'signin'),
    'signup', count(*) filter (where purpose = 'signup'),
    'reset', count(*) filter (where purpose = 'reset'))
    from public.sms_codes where created_at > now() - interval '24 hours');
end;
$$;
revoke all on function public.admin_sms_stats() from public, anon;
grant execute on function public.admin_sms_stats() to authenticated;

-- Old codes are removed after 30 days (no need to keep them); called by the nightly storage-maintenance job (server only).
create or replace function public.sms_cleanup()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare v integer;
begin
  delete from public.sms_codes where created_at < now() - interval '30 days';
  get diagnostics v = row_count;
  delete from public.customer_trusted_devices where expires_at < now() - interval '1 day';
  return v;
end;
$$;
revoke all on function public.sms_cleanup() from public, anon, authenticated;
grant execute on function public.sms_cleanup() to service_role;

-- Account approvals: which waiting accounts proved their phone number with an SMS code.
create or replace function public.admin_phone_verified(p_ids uuid[])
returns setof uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_permission('customers.approve');
  return query select c.id from public.customer_accounts c
    where c.id = any((coalesce(p_ids, '{}'::uuid[]))[1:500]) and c.phone_verified_at is not null;
end;
$$;
revoke all on function public.admin_phone_verified(uuid[]) from public, anon;
grant execute on function public.admin_phone_verified(uuid[]) to authenticated;
