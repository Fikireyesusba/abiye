-- 0150: Identity verification for app users (customers, couriers, shop users).
--   * Each app user takes a live selfie and attaches an ID document (Fayda or passport). The files go to a private
--     store only Abiye staff with the new permission identity.verify can open — the user cannot see them again.
--   * Admin → Users → Identity checks: compare the selfie with the document, then Approve (the selfie becomes the
--     account's profile photo) or Reject with a reason (the user sends a new one).
--   * Until approved: customers cannot place orders, couriers cannot go on duty or accept jobs, shop users cannot use
--     the Business app. People who already had an account get 14 days; new accounts must verify straight away.
--     Staff (admin site) are not asked. Switch: website setting identity_verification.enabled (Admin → Identity checks).
-- Re-runnable.

-- ------------------------------------------------------------ permission + setting
insert into public.admin_permissions (key, description) values
  ('identity.verify', 'Identity checks: see app users'' selfies and ID documents, approve or reject them')
on conflict (key) do nothing;
insert into public.role_permissions (role_id, permission_key)
select distinct rp.role_id, 'identity.verify' from public.role_permissions rp
 where rp.permission_key in ('customers.approve', 'app_users.manage')
on conflict do nothing;
insert into public.role_permissions (role_id, permission_key)
select r.id, 'identity.verify' from public.admin_roles r where r.key = 'super_admin'
on conflict do nothing;

insert into public.website_settings (key, value, is_public) values ('identity_verification', '{"enabled": true}', false)
on conflict (key) do nothing;

-- ------------------------------------------------------------ account columns
do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'customer_accounts' and column_name = 'identity_due_at') then
    alter table public.customer_accounts add column identity_due_at timestamptz;
    -- People who already have an account: 14 days. New accounts (default now()): straight away.
    update public.customer_accounts set identity_due_at = now() + interval '14 days' where identity_due_at is null;
    alter table public.customer_accounts alter column identity_due_at set default now();
    alter table public.customer_accounts alter column identity_due_at set not null;
  end if;
end;
$$;
alter table public.customer_accounts add column if not exists identity_verified_at timestamptz;
alter table public.customer_accounts add column if not exists photo_path text;
alter table public.customer_accounts drop constraint if exists customer_accounts_photo_path_check;
alter table public.customer_accounts add constraint customer_accounts_photo_path_check
  check (photo_path is null or photo_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$');

-- ------------------------------------------------------------ private file stores
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('identity-checks', 'identity-checks', false, 10485760, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('profile-photos', 'profile-photos', false, 5242880, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
-- Selfies and documents: only identity.verify can read (signed links); files are written by the server only.
drop policy if exists "identity checks: reviewers read" on storage.objects;
create policy "identity checks: reviewers read" on storage.objects for select to authenticated
  using (bucket_id = 'identity-checks' and (select private.has_permission('identity.verify')));
-- Profile photos (an approved selfie): the person, and staff who look after accounts.
drop policy if exists "profile photos: owner and staff read" on storage.objects;
create policy "profile photos: owner and staff read" on storage.objects for select to authenticated
  using (bucket_id = 'profile-photos' and (split_part(name, '/', 1) = (select auth.uid())::text
    or (select private.has_permission('identity.verify')) or (select private.has_permission('customers.view'))
    or (select private.has_permission('app_users.manage')) or (select private.has_permission('couriers.manage'))
    or (select private.has_permission('partners.manage')) or (select private.has_permission('staff.manage'))));

-- Virus scans of selfies and ID documents are listed with the other file scans (Admin → Security).
alter table public.upload_scans drop constraint if exists upload_scans_source_check;
alter table public.upload_scans add constraint upload_scans_source_check
  check (source in ('payment_receipt', 'topup_receipt', 'staff_document', 'identity_check'));

-- ------------------------------------------------------------ the checks
create table if not exists public.identity_checks (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users(id) on delete cascade,
  status         text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  doc_type       text not null check (doc_type in ('fayda', 'passport')),
  doc_number     text not null check (doc_number ~ '^[A-Za-z0-9][A-Za-z0-9 -]{3,29}$'),
  doc_expiry     date,
  selfie_path    text not null unique check (selfie_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$'),
  doc_front_path text not null unique check (doc_front_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp|pdf)$'),
  doc_back_path  text unique check (doc_back_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp|pdf)$'),
  submitted_at   timestamptz not null default now(),
  reviewed_at    timestamptz,
  reviewed_by    uuid references auth.users(id) on delete set null,
  review_note    text check (char_length(review_note) <= 500)
);
create unique index if not exists identity_checks_one_pending on public.identity_checks (user_id) where status = 'pending';
create index if not exists identity_checks_user_idx on public.identity_checks (user_id, submitted_at desc);
create index if not exists identity_checks_status_idx on public.identity_checks (status, submitted_at);
alter table public.identity_checks enable row level security;
revoke all on public.identity_checks from public, anon, authenticated;
grant select on public.identity_checks to authenticated;
drop policy if exists identity_checks_reviewers_read on public.identity_checks;
create policy identity_checks_reviewers_read on public.identity_checks for select to authenticated
  using ((select private.has_permission('identity.verify')));

-- An "app user": a customer, courier or shop user (not admin-site staff).
create or replace function private.is_app_user(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (select 1 from public.profiles p join public.admin_roles r on r.id = p.role_id
                      where p.id = p_user and r.key not in ('courier', 'partner'))
$$;

-- May this person use the app (order / work)? Verified, still inside their days, staff, or checks switched off.
create or replace function private.identity_ok(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((private.setting('identity_verification') ->> 'enabled')::boolean, true) is false
      or not private.is_app_user(p_user)
      or exists (select 1 from public.customer_accounts a where a.id = p_user
                   and (a.identity_verified_at is not null or a.identity_due_at > now()))
$$;
create or replace function private.require_identity(p_user uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.identity_ok(p_user) then perform private.app_error('identity_required'); end if;
end;
$$;
revoke all on function private.is_app_user(uuid), private.identity_ok(uuid), private.require_identity(uuid) from public, anon, authenticated;

-- ------------------------------------------------------------ the user's own state (never the files)
create or replace function public.my_identity()
returns json
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  a public.customer_accounts;
  c public.identity_checks;
  v_on boolean := coalesce((private.setting('identity_verification') ->> 'enabled')::boolean, true);
begin
  if v_uid is null then perform private.app_error('login_required'); end if;
  select * into a from public.customer_accounts where id = v_uid;
  select * into c from public.identity_checks where user_id = v_uid order by submitted_at desc limit 1;
  return json_build_object(
    'enabled', v_on,
    'app_user', private.is_app_user(v_uid),
    'status', case when a.identity_verified_at is not null then 'verified' when c.status = 'pending' then 'pending'
                   when c.status = 'rejected' then 'rejected' else 'none' end,
    'required', v_on and private.is_app_user(v_uid) and a.identity_verified_at is null,
    'blocked', not private.identity_ok(v_uid),
    'due_at', a.identity_due_at,
    'verified_at', a.identity_verified_at,
    'submitted_at', c.submitted_at,
    'review_note', case when c.status = 'rejected' then c.review_note end,
    'photo_path', a.photo_path);
end;
$$;

-- Send a check. The server stored the files first (after content and virus checks); paths are in the person's folder.
create or replace function public.submit_identity_check(p_doc_type text, p_doc_number text, p_selfie_path text, p_front_path text,
                                                        p_back_path text default null, p_doc_expiry date default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_id uuid;
  v_num text := upper(regexp_replace(btrim(coalesce(p_doc_number, '')), '\s+', ' ', 'g'));
begin
  if v_uid is null then perform private.app_error('login_required'); end if;
  if not private.is_app_user(v_uid) or not exists (select 1 from public.customer_accounts where id = v_uid) then perform private.app_error('forbidden'); end if;
  if exists (select 1 from public.customer_accounts where id = v_uid and identity_verified_at is not null) then perform private.app_error('identity_verified'); end if;
  if exists (select 1 from public.identity_checks where user_id = v_uid and status = 'pending') then perform private.app_error('identity_pending'); end if;
  if p_doc_type not in ('fayda', 'passport') or v_num !~ '^[A-Z0-9][A-Z0-9 -]{3,29}$'
     or (p_doc_expiry is not null and p_doc_expiry <= current_date)
     or split_part(coalesce(p_selfie_path, ''), '/', 1) <> v_uid::text or split_part(coalesce(p_front_path, ''), '/', 1) <> v_uid::text
     or (p_back_path is not null and split_part(p_back_path, '/', 1) <> v_uid::text) then
    perform private.app_error('invalid_request');
  end if;
  insert into public.identity_checks (user_id, doc_type, doc_number, doc_expiry, selfie_path, doc_front_path, doc_back_path)
  values (v_uid, p_doc_type, v_num, p_doc_expiry, p_selfie_path, p_front_path, p_back_path)
  returning id into v_id;
  perform private.audit('identity_submitted', 'identity_check', v_id::text, null, null,
                        jsonb_build_object('user_id', private.member_of(v_uid), 'doc_type', p_doc_type));
  return v_id;
end;
$$;

-- ------------------------------------------------------------ admin
-- tab: pending | approved | rejected | missing (app users not verified yet, with their deadline)
create or replace function public.admin_identity_checks(p_tab text default 'pending', p_search text default null, p_limit integer default 200)
returns json
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_q text := nullif(btrim(coalesce(p_search, '')), '');
  v_lim integer := least(greatest(coalesce(p_limit, 200), 1), 1000);
  v_rows json;
begin
  perform private.require_view('identity.verify');
  if p_tab not in ('pending', 'approved', 'rejected', 'missing') then perform private.app_error('invalid_request'); end if;
  if p_tab = 'missing' then
    select json_agg(x) into v_rows from (
      select a.id as user_id, a.member_id, coalesce(p.full_name, a.full_name) as full_name, coalesce(a.phone, p.phone) as phone,
             case when r.key = 'courier' then 'courier' when r.key = 'partner' then 'shop_user' else 'customer' end as kind,
             a.identity_due_at as due_at, a.identity_due_at <= now() as overdue,
             (select c.status from public.identity_checks c where c.user_id = a.id order by c.submitted_at desc limit 1) as last_status
        from public.customer_accounts a left join public.profiles p on p.id = a.id left join public.admin_roles r on r.id = p.role_id
       where a.identity_verified_at is null and (r.key is null or r.key in ('courier', 'partner'))
         and a.deactivated_at is null and coalesce(p.removed_at, null) is null
         and not exists (select 1 from public.identity_checks c where c.user_id = a.id and c.status = 'pending')
         and (v_q is null or a.member_id = v_q or coalesce(p.full_name, a.full_name) ilike '%' || v_q || '%' or coalesce(a.phone, p.phone) ilike '%' || v_q || '%')
       order by a.identity_due_at, a.created_at limit v_lim) x;
  else
    select json_agg(x) into v_rows from (
      select c.id, c.user_id, a.member_id, coalesce(p.full_name, a.full_name) as full_name, coalesce(a.phone, p.phone) as phone,
             case when r.key = 'courier' then 'courier' when r.key = 'partner' then 'shop_user' else 'customer' end as kind,
             c.doc_type, c.submitted_at, c.reviewed_at, private.member_of(c.reviewed_by) as reviewed_by, c.review_note,
             a.identity_due_at as due_at
        from public.identity_checks c join public.customer_accounts a on a.id = c.user_id
        left join public.profiles p on p.id = c.user_id left join public.admin_roles r on r.id = p.role_id
       where c.status = p_tab
         and (v_q is null or a.member_id = v_q or coalesce(p.full_name, a.full_name) ilike '%' || v_q || '%' or coalesce(a.phone, p.phone) ilike '%' || v_q || '%')
       order by case when p_tab = 'pending' then c.submitted_at end asc, c.reviewed_at desc nulls last limit v_lim) x;
  end if;
  return json_build_object(
    'rows', coalesce(v_rows, '[]'::json),
    'counts', json_build_object(
      'pending', (select count(*) from public.identity_checks where status = 'pending'),
      'missing', (select count(*) from public.customer_accounts a left join public.profiles p on p.id = a.id left join public.admin_roles r on r.id = p.role_id
                   where a.identity_verified_at is null and (r.key is null or r.key in ('courier', 'partner')) and a.deactivated_at is null
                     and p.removed_at is null and not exists (select 1 from public.identity_checks c where c.user_id = a.id and c.status = 'pending')),
      'overdue', (select count(*) from public.customer_accounts a left join public.profiles p on p.id = a.id left join public.admin_roles r on r.id = p.role_id
                   where a.identity_verified_at is null and a.identity_due_at <= now() and (r.key is null or r.key in ('courier', 'partner'))
                     and a.deactivated_at is null and p.removed_at is null)),
    'enabled', coalesce((private.setting('identity_verification') ->> 'enabled')::boolean, true));
end;
$$;

-- One check with everything a reviewer needs (file paths: the server makes short signed links).
create or replace function public.admin_identity_check(p_id uuid)
returns json
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  c public.identity_checks;
begin
  perform private.require_view('identity.verify');
  select * into c from public.identity_checks where id = p_id;
  if c.id is null then perform private.app_error('not_found'); end if;
  return (
    select json_build_object(
      'id', c.id, 'user_id', c.user_id, 'status', c.status, 'doc_type', c.doc_type, 'doc_number', c.doc_number, 'doc_expiry', c.doc_expiry,
      'selfie_path', c.selfie_path, 'doc_front_path', c.doc_front_path, 'doc_back_path', c.doc_back_path,
      'submitted_at', c.submitted_at, 'reviewed_at', c.reviewed_at, 'reviewed_by', private.member_of(c.reviewed_by), 'review_note', c.review_note,
      'member_id', a.member_id, 'full_name', coalesce(p.full_name, a.full_name), 'phone', coalesce(a.phone, p.phone), 'email', u.email,
      'date_of_birth', coalesce(a.date_of_birth, p.date_of_birth), 'sex', coalesce(a.sex, p.sex),
      'kind', case when r.key = 'courier' then 'courier' when r.key = 'partner' then 'shop_user' else 'customer' end,
      'photo_path', a.photo_path, 'verified_at', a.identity_verified_at, 'due_at', a.identity_due_at, 'joined', a.created_at,
      'previous', (select count(*) from public.identity_checks o where o.user_id = c.user_id and o.id <> c.id))
      from public.customer_accounts a left join public.profiles p on p.id = a.id left join public.admin_roles r on r.id = p.role_id
      left join auth.users u on u.id = a.id
     where a.id = c.user_id);
end;
$$;

-- Approve (the selfie, copied by the server to profile-photos, becomes the profile photo) or reject with a reason.
create or replace function public.admin_review_identity(p_id uuid, p_approve boolean, p_note text default null, p_photo_path text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.identity_checks;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  perform private.require_permission('identity.verify');
  select * into c from public.identity_checks where id = p_id for update;
  if c.id is null then perform private.app_error('not_found'); end if;
  if c.status <> 'pending' then perform private.app_error('invalid_request', 'already decided'); end if;
  if c.user_id = (select auth.uid()) then perform private.app_error('forbidden'); end if;
  if p_approve then
    if p_photo_path is null or p_photo_path !~ ('^' || c.user_id::text || '/[0-9a-f-]{36}\.jpg$') then perform private.app_error('invalid_request', 'photo'); end if;
    update public.identity_checks set status = 'approved', reviewed_at = now(), reviewed_by = (select auth.uid()), review_note = v_note where id = c.id;
    update public.customer_accounts set identity_verified_at = now(), photo_path = p_photo_path where id = c.user_id;
  else
    if v_note is null or char_length(v_note) < 3 then perform private.app_error('invalid_request', 'reason'); end if;
    update public.identity_checks set status = 'rejected', reviewed_at = now(), reviewed_by = (select auth.uid()), review_note = left(v_note, 500) where id = c.id;
  end if;
  perform private.audit(case when p_approve then 'identity_approved' else 'identity_rejected' end, 'identity_check', c.id::text, null, null,
                        jsonb_build_object('user_id', private.member_of(c.user_id), 'note', v_note));
end;
$$;

-- Ask a person to verify again (e.g. a new document), with 0–30 days to do it. The old photo stays until a new one is approved.
create or replace function public.admin_require_identity_again(p_user uuid, p_days integer default 7, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_permission('identity.verify');
  if coalesce(p_days, -1) not between 0 and 30 or char_length(btrim(coalesce(p_reason, ''))) < 3 then perform private.app_error('invalid_request'); end if;
  if not private.is_app_user(p_user) then perform private.app_error('forbidden'); end if;
  update public.customer_accounts set identity_verified_at = null, identity_due_at = now() + make_interval(days => p_days) where id = p_user;
  if not found then perform private.app_error('not_found'); end if;
  perform private.audit('identity_asked_again', 'profile', p_user::text, null, null,
                        jsonb_build_object('user_id', private.member_of(p_user), 'days', p_days, 'reason', btrim(p_reason)));
end;
$$;

-- One person's identity state for their account page (staff who can see that account).
create or replace function public.admin_identity_of(p_user uuid)
returns json
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  a public.customer_accounts;
  c public.identity_checks;
begin
  perform private.require_any_view(array['identity.verify', 'customers.view', 'app_users.manage', 'couriers.manage', 'partners.manage']);
  select * into a from public.customer_accounts where id = p_user;
  if a.id is null then perform private.app_error('not_found'); end if;
  select * into c from public.identity_checks where user_id = p_user order by submitted_at desc limit 1;
  return json_build_object(
    'app_user', private.is_app_user(p_user), 'verified_at', a.identity_verified_at, 'due_at', a.identity_due_at,
    'blocked', not private.identity_ok(p_user), 'photo_path', a.photo_path,
    'last_check', case when c.id is not null then json_build_object('id', c.id, 'status', c.status, 'submitted_at', c.submitted_at, 'review_note', c.review_note) end);
end;
$$;

-- Switch the requirement on or off (settings.manage).
create or replace function public.admin_set_identity_required(p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_permission('settings.manage');
  insert into public.website_settings (key, value, is_public, updated_by) values ('identity_verification', jsonb_build_object('enabled', coalesce(p_on, true)), false, (select auth.uid()))
  on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = excluded.updated_by;
  perform private.audit('identity_required_' || case when p_on then 'on' else 'off' end, 'setting', 'identity_verification');
end;
$$;

-- ------------------------------------------------------------ blocks until verified
-- Couriers: cannot go on duty (by themselves or put on duty by staff).
create or replace function private.courier_duty_needs_identity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.on_duty and (tg_op = 'INSERT' or not old.on_duty) then perform private.require_identity(new.profile_id); end if;
  return new;
end;
$$;
-- Named to run before the vehicle check (triggers run in name order).
drop trigger if exists courier_profiles_aa_identity on public.courier_profiles;
create trigger courier_profiles_aa_identity before insert or update of on_duty on public.courier_profiles
  for each row execute function private.courier_duty_needs_identity();

-- Customers: no orders until verified (create_order_for_user, as before plus the check).
CREATE OR REPLACE FUNCTION public.create_order_for_user(p_user_id uuid, p_input jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_existing public.orders;
  v_result jsonb;
begin
  perform private.assert_confirmed_user(p_user_id);
  -- 0150: a verified identity (or still inside the days given).
  perform private.require_identity(p_user_id);
  -- An idempotent replay must come from the same account.
  select * into v_existing from public.orders where idempotency_key = (p_input ->> 'idempotency_key')::uuid;
  if found and v_existing.user_id is distinct from p_user_id then
    perform private.app_error('idempotency_conflict');
  end if;
  -- Retry of a checkout that was already paid with the balance: same order, fresh access tokens, no second charge.
  if found and v_existing.payment_method = 'wallet' then
    update public.orders
       set access_token_hash = p_input ->> 'access_token_hash', tracking_code_hash = p_input ->> 'tracking_code_hash'
     where id = v_existing.id;
    return jsonb_build_object('order_id', v_existing.id, 'order_number', v_existing.order_number,
                              'total_etb', v_existing.total_etb, 'replayed', true, 'paid_with_wallet', true);
  end if;
  -- Unpaid orders past their 30 minutes give their items back first: the first to pay gets the item.
  perform public.expire_unpaid_orders();
  perform private.set_status_note(null);
  perform set_config('app.ordering_user_id', p_user_id::text, true);
  v_result := public.create_order(p_input);
  -- Clear immediately so nothing later in the same transaction inherits this user.
  perform set_config('app.ordering_user_id', '', true);
  delete from public.customer_carts where user_id = p_user_id;
  -- Pay with the account balance: all or nothing (an insufficient balance cancels the whole checkout).
  if p_input ->> 'payment_method' = 'wallet' then
    perform private.pay_order_from_wallet((v_result ->> 'order_id')::uuid, p_user_id);
    v_result := v_result || jsonb_build_object('paid_with_wallet', true);
  end if;
  return v_result;
end;
$function$;

-- Couriers: no new jobs until verified.
CREATE OR REPLACE FUNCTION public.courier_offer_accept(p_offer uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  f public.courier_offers;
  v public.orders;
begin
  perform private.require_permission('deliveries.own');
  perform private.require_identity((select auth.uid()));
  select * into f from public.courier_offers where id = p_offer and courier_id = (select auth.uid()) for update;
  if f.id is null then perform private.app_error('not_found'); end if;
  if f.status <> 'ringing' or f.expires_at <= now() then perform private.app_error('offer_expired'); end if;
  select * into v from public.orders where id = f.order_id for update;
  if v.courier_id is not null or v.status not in ('confirmed', 'processing') then
    update public.courier_offers set status = 'cancelled', answered_at = now() where id = f.id;
    perform private.app_error('offer_expired');
  end if;
  update public.courier_offers set status = 'accepted', answered_at = now() where id = f.id;
  perform private.assign_courier(v.id, f.courier_id);
  perform private.audit('delivery_offer_accepted', 'order', v.id::text, null, null, jsonb_build_object('order_number', v.order_number));
  return v.id;
end;
$function$;

-- Shop users: the Business app (every shop function goes through here) needs a verified identity.
CREATE OR REPLACE FUNCTION private.partner_shop_required()
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v uuid;
begin
  perform private.require_permission('partner.own');
  perform private.require_identity((select auth.uid()));
  v := private.my_partner_shop();
  if v is null then perform private.app_error('forbidden', 'no shop'); end if;
  return v;
end;
$function$;

revoke all on function public.my_identity() from public, anon;
revoke all on function public.submit_identity_check(text, text, text, text, text, date) from public, anon;
revoke all on function public.admin_identity_checks(text, text, integer) from public, anon;
revoke all on function public.admin_identity_check(uuid) from public, anon;
revoke all on function public.admin_review_identity(uuid, boolean, text, text) from public, anon;
revoke all on function public.admin_require_identity_again(uuid, integer, text) from public, anon;
revoke all on function public.admin_set_identity_required(boolean) from public, anon;
revoke all on function public.admin_identity_of(uuid) from public, anon;
grant execute on function public.my_identity() to authenticated;
grant execute on function public.submit_identity_check(text, text, text, text, text, date) to authenticated;
grant execute on function public.admin_identity_checks(text, text, integer) to authenticated;
grant execute on function public.admin_identity_check(uuid) to authenticated;
grant execute on function public.admin_review_identity(uuid, boolean, text, text) to authenticated;
grant execute on function public.admin_require_identity_again(uuid, integer, text) to authenticated;
grant execute on function public.admin_set_identity_required(boolean) to authenticated;
grant execute on function public.admin_identity_of(uuid) to authenticated;
