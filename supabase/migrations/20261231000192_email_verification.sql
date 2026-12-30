-- 0192: every account verifies an email address once (existing accounts too — nothing is carried over).
--   * email_verifications: the address the person proved they own (6-digit code or an email link), per account.
--     Email accounts: must be their sign-in email (a changed sign-in email must be verified again).
--     Phone accounts: their contact email (one account per address).
--   * Codes for this have the purpose 'verify'.
--   * email_verification_status(): what the signed-in person still has to do (the apps show the check until done).
--   * email_mark_verified(): service role only, called by the website after a right code or a followed email link.
-- Re-runnable.

alter table public.sms_codes drop constraint if exists sms_codes_purpose_check;
alter table public.sms_codes add constraint sms_codes_purpose_check
  check (purpose = any (array['signin', 'signup', 'reset', 'device', 'staff', 'verify']));

create table if not exists public.email_verifications (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  email       text not null check (email ~ '^[^@\s]{1,64}@[^@\s]{1,189}$' and email = lower(email)),
  verified_at timestamptz not null default now()
);
create unique index if not exists email_verifications_email_key on public.email_verifications (email);

alter table public.email_verifications enable row level security;
revoke all on public.email_verifications from anon, authenticated;
grant select on public.email_verifications to authenticated;
grant all on public.email_verifications to service_role;
drop policy if exists email_verifications_own on public.email_verifications;
create policy email_verifications_own on public.email_verifications for select to authenticated
  using (user_id = (select auth.uid()) or private.has_permission('customers.view'));

-- True when this account has verified the right address.
create or replace function private.email_verified(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.email_verifications v join auth.users u on u.id = v.user_id
     where v.user_id = p_user_id
       and (private.is_phone_login(u.email) or v.email = lower(u.email))
  )
$$;
revoke all on function private.email_verified(uuid) from public;

-- What the signed-in person still has to do: {verified, email (shown, null for phone accounts without one), phone_account}.
create or replace function public.email_verification_status()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when u.id is null then null else jsonb_build_object(
    'verified', private.email_verified(u.id),
    'phone_account', private.is_phone_login(u.email),
    'email', case when private.is_phone_login(u.email) then (select v.email from public.email_verifications v where v.user_id = u.id)
                  else lower(u.email) end
  ) end
  from (select (select auth.uid()) as uid) me left join auth.users u on u.id = me.uid
$$;
revoke all on function public.email_verification_status() from public, anon;
grant execute on function public.email_verification_status() to authenticated;

-- Is this address free for this account's contact email? (another account signs in with it or has verified it = taken)
create or replace function public.email_contact_free(p_user_id uuid, p_email text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (select 1 from auth.users u where lower(u.email) = lower(btrim(p_email)) and u.id <> p_user_id)
     and not exists (select 1 from public.email_verifications v where v.email = lower(btrim(p_email)) and v.user_id <> p_user_id)
$$;
revoke all on function public.email_contact_free(uuid, text) from public, anon, authenticated;
grant execute on function public.email_contact_free(uuid, text) to service_role;

-- After a right code to p_email or a followed email link: record it. Email accounts: only their sign-in email counts
-- (anything else returns false). Phone accounts: their contact email, refused when another account uses it.
create or replace function public.email_mark_verified(p_user_id uuid, p_email text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_login text;
  v_email text := lower(btrim(coalesce(p_email, '')));
begin
  select lower(email) into v_login from auth.users where id = p_user_id;
  if v_login is null or v_email !~ '^[^@\s]{1,64}@[^@\s]{1,189}$' or private.is_phone_login(v_email) then return false; end if;
  if not private.is_phone_login(v_login) and v_email <> v_login then return false; end if;
  if not public.email_contact_free(p_user_id, v_email) then perform private.app_error('email_taken'); end if;
  insert into public.email_verifications (user_id, email, verified_at) values (p_user_id, v_email, now())
  on conflict (user_id) do update set email = excluded.email, verified_at = excluded.verified_at;
  return true;
end;
$$;
revoke all on function public.email_mark_verified(uuid, text) from public, anon, authenticated;
grant execute on function public.email_mark_verified(uuid, text) to service_role;

-- CHECK: should return true
-- select to_regclass('public.email_verifications') is not null and exists (select 1 from pg_proc where proname = 'email_mark_verified');
