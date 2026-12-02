-- =============================================================================
-- 0087 ONE ACCOUNT PER EMAIL AND PER PHONE
--   * Sign-up is refused when the email or the phone already belongs to an account — active, waiting for approval or
--     deactivated (checked by the website with signup_identity_check, server only, after its rate limit).
--   * A phone number belongs to one customer account only: enforced for sign-up, profile, checkout, printing and
--     admin edits (error phone_taken). Phones stay +251 9… / +251 7… (existing check constraints).
--   * Sign-up now stores the phone (+251) given in the form.
-- =============================================================================

-- Another customer account already uses this phone?
create or replace function private.phone_in_use(p_phone text, p_except uuid default null)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_phone is not null and exists (
    select 1 from public.customer_accounts c where c.phone = p_phone and c.id is distinct from p_except)
$$;
revoke all on function private.phone_in_use(text, uuid) from public;

create or replace function private.customer_phone_unique()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.phone is not null and (tg_op = 'INSERT' or new.phone is distinct from old.phone) and private.phone_in_use(new.phone, new.id) then
    perform private.app_error('phone_taken');
  end if;
  return new;
end;
$$;
revoke all on function private.customer_phone_unique() from public;
drop trigger if exists customer_accounts_phone_unique on public.customer_accounts;
create trigger customer_accounts_phone_unique before insert or update of phone on public.customer_accounts
  for each row execute function private.customer_phone_unique();

-- Also a unique index when the data allows it (two old accounts with the same phone are left as they are).
do $$
begin
  if not exists (select phone from public.customer_accounts where phone is not null group by phone having count(*) > 1) then
    create unique index if not exists customer_accounts_phone_key on public.customer_accounts (phone) where phone is not null;
  else
    raise notice 'Some customer accounts share a phone number: no unique index (the trigger still refuses new duplicates).';
  end if;
end;
$$;

-- Sign-up check (website server only, after validation and its rate limit): 'ok' | 'email_taken' | 'phone_taken'.
create or replace function public.signup_identity_check(p_email text, p_phone text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when exists (select 1 from auth.users u where lower(u.email) = lower(btrim(p_email))) then 'email_taken'
    when private.phone_in_use(p_phone) then 'phone_taken'
    else 'ok' end
$$;
revoke all on function public.signup_identity_check(text, text) from public, anon, authenticated;
grant execute on function public.signup_identity_check(text, text) to service_role;

-- Signed-in customer: is this phone free (not used by another account)? For checkout / printing / profile.
create or replace function public.my_phone_available(p_phone text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null and not private.phone_in_use(p_phone, (select auth.uid()))
$$;
revoke all on function public.my_phone_available(text) from public, anon;
grant execute on function public.my_phone_available(text) to authenticated;

-- New account: also keep the phone from the sign-up form (when valid and free).
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_dob date;
  v_phone text := nullif(new.raw_user_meta_data ->> 'phone', '');
begin
  begin
    v_dob := nullif(new.raw_user_meta_data ->> 'date_of_birth', '')::date;
    if v_dob not between date '1900-01-01' and (current_date - interval '10 years')::date then v_dob := null; end if;
  exception when others then v_dob := null;
  end;
  if v_phone !~ '^\+251[79][0-9]{8}$' or private.phone_in_use(v_phone) then v_phone := null; end if;
  insert into public.customer_accounts (id, full_name, accepted_terms_at, date_of_birth, sex, phone)
  values (
    new.id,
    left(nullif(btrim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), ''), 120),
    case when (new.raw_user_meta_data ->> 'accepted_terms') = 'true' then now() end,
    v_dob,
    case when new.raw_user_meta_data ->> 'sex' in ('female', 'male') then new.raw_user_meta_data ->> 'sex' end,
    v_phone)
  on conflict (id) do nothing;
  return new;
end;
$$;
