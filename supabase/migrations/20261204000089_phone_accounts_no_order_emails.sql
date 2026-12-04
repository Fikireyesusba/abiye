-- =============================================================================
-- 0089 PHONE ACCOUNTS (SMS LATER) + NO ORDER / PAYMENT EMAILS
--   * Customers can sign up and sign in with their +251 phone and a password. Until an SMS company is connected
--     the phone is not verified by code — the account stays "Under verification" until staff approve it.
--     Technically a phone account signs in with a hidden address <digits>@phone.abiye.invalid that never receives
--     email (created only by the website server with a one-time pass; the public sign-up cannot use it).
--   * Sign in with the phone also works for email accounts that have a phone (login_email_for_phone, server only).
--   * A phone given at an EMAIL sign-up is claimed only once that email is confirmed (nobody can block someone's
--     number with an unconfirmed sign-up).
--   * Customers no longer get emails about orders, payments, printing or top-ups (order page + phone notifications
--     instead). Account emails stay (confirm email, password reset, account approved, support replies,
--     back in stock, promo gifts). Phone accounts never get email.
--   * Staff can give a phone customer a temporary password (audit "temporary_password_set").
-- =============================================================================

create or replace function private.is_phone_login(p_email text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(lower(p_email) like '%@phone.abiye.invalid', false)
$$;
grant execute on function private.is_phone_login(text) to authenticated, service_role;

-- One-time pass for a phone sign-up: issued by the website server (service role) right before it creates the account.
create table private.phone_signup_passes (
  email      text primary key,
  expires_at timestamptz not null default now() + interval '2 minutes'
);
revoke all on private.phone_signup_passes from public, anon, authenticated;

create or replace function public.allow_phone_signup(p_email text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from private.phone_signup_passes where expires_at < now();
  insert into private.phone_signup_passes (email) values (lower(p_email))
  on conflict (email) do update set expires_at = now() + interval '2 minutes';
$$;
revoke all on function public.allow_phone_signup(text) from public, anon, authenticated;
grant execute on function public.allow_phone_signup(text) to service_role;

-- New accounts: Gmail only — except phone accounts made by the website server (with a one-time pass).
create or replace function private.refuse_other_email_domains()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.is_phone_login(new.email) then
    delete from private.phone_signup_passes where email = lower(new.email) and expires_at >= now();
    if not found then
      raise exception using errcode = 'P0001', message = 'email_domain_not_allowed';
    end if;
    return new;
  end if;
  if not private.signup_domain_allowed(new.email) then
    raise exception using errcode = 'P0001', message = 'email_domain_not_allowed';
  end if;
  return new;
end;
$$;

-- New account: the sign-up phone is stored now only when the login is already confirmed (phone accounts made by the
-- server, invitations); otherwise when the email gets confirmed (trigger below).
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
  if v_phone !~ '^\+251[79][0-9]{8}$' or private.phone_in_use(v_phone)
     or (new.email_confirmed_at is null and not private.is_phone_login(new.email)) then
    v_phone := null;
  end if;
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

create or replace function private.claim_signup_phone()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_phone text := nullif(new.raw_user_meta_data ->> 'phone', '');
begin
  if old.email_confirmed_at is null and new.email_confirmed_at is not null
     and v_phone ~ '^\+251[79][0-9]{8}$' and not private.phone_in_use(v_phone, new.id) then
    update public.customer_accounts set phone = v_phone where id = new.id and phone is null;
  end if;
  return null;
end;
$$;
revoke all on function private.claim_signup_phone() from public;
drop trigger if exists claim_signup_phone on auth.users;
create trigger claim_signup_phone after update of email_confirmed_at on auth.users
  for each row execute function private.claim_signup_phone();

-- Sign in with a phone: the login address of the customer account with that phone (website server only, after its
-- rate limit; staff logins are not returned).
create or replace function public.login_email_for_phone(p_phone text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select u.email::text from public.customer_accounts c join auth.users u on u.id = c.id
   where c.phone = p_phone and not exists (select 1 from public.profiles p where p.id = c.id)
   limit 1
$$;
revoke all on function public.login_email_for_phone(text) from public, anon, authenticated;
grant execute on function public.login_email_for_phone(text) to service_role;

-- Customer emails: no order / payment / printing / top-up emails; nothing to phone accounts. Phone notifications
-- (push) are not affected.
create or replace function private.customer_email_filter()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.channel = 'email' and (
       new.event_type like 'customer\_order\_%' or new.event_type like 'customer\_printing\_%' or new.event_type like 'customer\_topup\_%'
       or exists (select 1 from auth.users u where u.id = new.recipient_user_id and private.is_phone_login(u.email))) then
    return null;
  end if;
  return new;
end;
$$;
revoke all on function private.customer_email_filter() from public;
drop trigger if exists notifications_outbox_customer_email_filter on public.notifications_outbox;
create trigger notifications_outbox_customer_email_filter before insert on public.notifications_outbox
  for each row execute function private.customer_email_filter();

-- Staff: record a temporary password given to a customer (the website sets it with the Auth admin API afterwards).
create or replace function public.admin_temporary_password(p_user_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_permission('customers.manage');
  if not exists (select 1 from public.customer_accounts where id = p_user_id) then perform private.app_error('not_found'); end if;
  if exists (select 1 from public.profiles where id = p_user_id) then perform private.app_error('invalid_request', 'staff account'); end if;
  perform private.audit('temporary_password_set', 'customer_account', p_user_id::text, null, null,
    jsonb_build_object('user_id', private.member_of(p_user_id)));
  return private.member_of(p_user_id);
end;
$$;
revoke all on function public.admin_temporary_password(uuid) from public, anon;
grant execute on function public.admin_temporary_password(uuid) to authenticated;
