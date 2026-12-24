-- 0188: everyone confirms the terms AND the privacy policy, and the database keeps the record.
--
--   * public.privacy_acceptances: who accepted the privacy policy, when, how ('signup' or 'app') and which text
--     (sha256 of the privacy policy, English + Amharic, as it was at that moment).
--   * Shop sign-up (two ticked boxes): record_signup_consent() (server only) records the privacy policy and the
--     current customer terms version at once, so the new customer is not asked again on their first visit.
--   * Apps (shop site, Courier, Business): the must-accept screen also shows the privacy policy for anyone who has
--     never accepted it; accept_privacy() records it. A later change to the privacy text does not ask again
--     (the terms keep their own versions).
--   * admin_privacy_accepted(): how many people accepted it (Super Admin, Admin → Terms & Agreement).
-- Re-runnable.

create table if not exists public.privacy_acceptances (
  user_id uuid not null references auth.users(id) on delete cascade,
  policy_hash text not null check (policy_hash ~ '^[0-9a-f]{64}$'),
  source text not null check (source in ('signup', 'app')),
  accepted_at timestamptz not null default now(),
  primary key (user_id, policy_hash)
);
alter table public.privacy_acceptances enable row level security;
revoke all on public.privacy_acceptances from anon, authenticated;
grant select on public.privacy_acceptances to authenticated;
grant all on public.privacy_acceptances to service_role;
drop policy if exists privacy_acceptances_own on public.privacy_acceptances;
create policy privacy_acceptances_own on public.privacy_acceptances for select to authenticated
  using (user_id = (select auth.uid()));

-- The privacy policy as published now (both languages).
create or replace function private.privacy_policy_hash()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select encode(sha256(convert_to(coalesce((select s.value -> 'privacy' from public.website_settings s where s.key = 'legal'), 'null'::jsonb)::text, 'UTF8')), 'hex')
$$;
revoke all on function private.privacy_policy_hash() from public, anon, authenticated;

-- The signed-in person accepts the privacy policy (from the must-accept screen).
create or replace function public.accept_privacy()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then perform private.app_error('login_required'); end if;
  insert into public.privacy_acceptances (user_id, policy_hash, source)
  values ((select auth.uid()), private.privacy_policy_hash(), 'app')
  on conflict do nothing;
end;
$$;
revoke all on function public.accept_privacy() from public, anon;
grant execute on function public.accept_privacy() to authenticated, service_role;

-- Shop sign-up (server only, right after the account is created with both boxes ticked).
create or replace function public.record_signup_consent(p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_version integer;
begin
  if not exists (select 1 from auth.users where id = p_user) then perform private.app_error('user_not_found'); end if;
  insert into public.privacy_acceptances (user_id, policy_hash, source)
  values (p_user, private.privacy_policy_hash(), 'signup')
  on conflict do nothing;
  select max(version) into v_version from public.app_terms where app = 'customer';
  if v_version is not null then
    insert into public.terms_acceptances (user_id, app, version) values (p_user, 'customer', v_version) on conflict do nothing;
  end if;
end;
$$;
revoke all on function public.record_signup_consent(uuid) from public, anon, authenticated;
grant execute on function public.record_signup_consent(uuid) to service_role;

-- How many people accepted the privacy policy (Super Admin).
create or replace function public.admin_privacy_accepted()
returns bigint
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if coalesce(private.current_role_key(), '') <> 'super_admin' then perform private.app_error('forbidden'); end if;
  return (select count(distinct user_id) from public.privacy_acceptances);
end;
$$;
revoke all on function public.admin_privacy_accepted() from public, anon;
grant execute on function public.admin_privacy_accepted() to authenticated, service_role;

-- CHECK: should return true
-- select exists (select 1 from pg_tables where schemaname = 'public' and tablename = 'privacy_acceptances' and rowsecurity)
--    and exists (select 1 from pg_proc where proname = 'record_signup_consent')
--    and exists (select 1 from pg_proc where proname = 'accept_privacy');
