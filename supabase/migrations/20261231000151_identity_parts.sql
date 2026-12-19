-- 0151: Selfie and ID document are verified separately.
--   * The person sends the live selfie and the ID document (Fayda or passport) as two separate checks, each reviewed on
--     its own (approve / reject with a reason). If only one is rejected, only that one is sent again.
--   * Verified (orders, courier duty, Business app) = both approved. An approved selfie still becomes the profile photo.
--   * Checks already sent (0150, selfie + document together) are split into the two parts with the same status.
-- Re-runnable.

-- ------------------------------------------------------------ split the checks into parts
do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'identity_checks' and column_name = 'part') then
    alter table public.identity_checks add column part text;
    alter table public.identity_checks alter column selfie_path drop not null;
    alter table public.identity_checks alter column doc_type drop not null;
    alter table public.identity_checks alter column doc_number drop not null;
    alter table public.identity_checks alter column doc_front_path drop not null;
    -- Each 0150 check becomes a document check (same row) plus a selfie check (new row) with the same decision.
    create temp table identity_checks_0151 on commit drop as select * from public.identity_checks where part is null;
    update public.identity_checks set part = 'document', selfie_path = null where part is null;
    insert into public.identity_checks (user_id, status, part, selfie_path, submitted_at, reviewed_at, reviewed_by, review_note)
    select user_id, status, 'selfie', selfie_path, submitted_at, reviewed_at, reviewed_by, review_note from identity_checks_0151;
    alter table public.identity_checks alter column part set not null;
  end if;
end;
$$;
alter table public.identity_checks drop constraint if exists identity_checks_part_check;
alter table public.identity_checks add constraint identity_checks_part_check check (
  (part = 'selfie' and selfie_path is not null and doc_type is null and doc_number is null and doc_front_path is null and doc_back_path is null and doc_expiry is null)
  or (part = 'document' and selfie_path is null and doc_type is not null and doc_number is not null and doc_front_path is not null));
drop index if exists public.identity_checks_one_pending;
create unique index if not exists identity_checks_one_pending_part on public.identity_checks (user_id, part) where status = 'pending';

-- Each part approved separately; identity_verified_at = both approved (what the blocks check).
alter table public.customer_accounts add column if not exists selfie_verified_at timestamptz;
alter table public.customer_accounts add column if not exists document_verified_at timestamptz;
update public.customer_accounts set selfie_verified_at = identity_verified_at, document_verified_at = identity_verified_at
 where identity_verified_at is not null and selfie_verified_at is null and document_verified_at is null;

-- One part's state: approved | pending | rejected | none.
create or replace function private.identity_part(p_user uuid, p_part text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when (select case when p_part = 'selfie' then a.selfie_verified_at else a.document_verified_at end
            from public.customer_accounts a where a.id = p_user) is not null then 'approved'
    else coalesce((select case when c.status = 'approved' then 'none' else c.status end from public.identity_checks c
                    where c.user_id = p_user and c.part = p_part order by c.submitted_at desc limit 1), 'none')
  end
$$;
revoke all on function private.identity_part(uuid, text) from public, anon, authenticated;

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
  v_on boolean := coalesce((private.setting('identity_verification') ->> 'enabled')::boolean, true);
  v_s text;
  v_d text;
  v_last timestamptz;
begin
  if v_uid is null then perform private.app_error('login_required'); end if;
  select * into a from public.customer_accounts where id = v_uid;
  v_s := private.identity_part(v_uid, 'selfie');
  v_d := private.identity_part(v_uid, 'document');
  select max(submitted_at) into v_last from public.identity_checks where user_id = v_uid;
  return json_build_object(
    'enabled', v_on,
    'app_user', private.is_app_user(v_uid),
    -- verified (both approved) / rejected (a part to send again) / pending (nothing to do but wait) / none
    'status', case when a.identity_verified_at is not null then 'verified'
                   when 'rejected' in (v_s, v_d) then 'rejected'
                   when v_s in ('pending', 'approved') and v_d in ('pending', 'approved') then 'pending' else 'none' end,
    'selfie_status', v_s,
    'document_status', v_d,
    'selfie_note', case when v_s = 'rejected' then (select c.review_note from public.identity_checks c where c.user_id = v_uid and c.part = 'selfie' order by c.submitted_at desc limit 1) end,
    'document_note', case when v_d = 'rejected' then (select c.review_note from public.identity_checks c where c.user_id = v_uid and c.part = 'document' order by c.submitted_at desc limit 1) end,
    'required', v_on and private.is_app_user(v_uid) and a.identity_verified_at is null,
    'blocked', not private.identity_ok(v_uid),
    'due_at', a.identity_due_at,
    'verified_at', a.identity_verified_at,
    'submitted_at', v_last,
    'review_note', null,
    'photo_path', a.photo_path);
end;
$$;

-- Send the live selfie (the server stored it after content and virus checks; the path is in the person's folder).
create or replace function public.submit_identity_selfie(p_selfie_path text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_id uuid;
begin
  if v_uid is null then perform private.app_error('login_required'); end if;
  if not private.is_app_user(v_uid) or not exists (select 1 from public.customer_accounts where id = v_uid) then perform private.app_error('forbidden'); end if;
  if private.identity_part(v_uid, 'selfie') = 'approved' then perform private.app_error('identity_verified'); end if;
  if private.identity_part(v_uid, 'selfie') = 'pending' then perform private.app_error('identity_pending'); end if;
  if split_part(coalesce(p_selfie_path, ''), '/', 1) <> v_uid::text then perform private.app_error('invalid_request'); end if;
  insert into public.identity_checks (user_id, part, selfie_path) values (v_uid, 'selfie', p_selfie_path) returning id into v_id;
  perform private.audit('identity_submitted', 'identity_check', v_id::text, null, null,
                        jsonb_build_object('user_id', private.member_of(v_uid), 'part', 'selfie'));
  return v_id;
end;
$$;

-- Send the ID document.
create or replace function public.submit_identity_document(p_doc_type text, p_doc_number text, p_front_path text,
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
  if private.identity_part(v_uid, 'document') = 'approved' then perform private.app_error('identity_verified'); end if;
  if private.identity_part(v_uid, 'document') = 'pending' then perform private.app_error('identity_pending'); end if;
  if p_doc_type not in ('fayda', 'passport') or v_num !~ '^[A-Z0-9][A-Z0-9 -]{3,29}$'
     or (p_doc_expiry is not null and p_doc_expiry <= current_date)
     or split_part(coalesce(p_front_path, ''), '/', 1) <> v_uid::text
     or (p_back_path is not null and split_part(p_back_path, '/', 1) <> v_uid::text) then
    perform private.app_error('invalid_request');
  end if;
  insert into public.identity_checks (user_id, part, doc_type, doc_number, doc_expiry, doc_front_path, doc_back_path)
  values (v_uid, 'document', p_doc_type, v_num, p_doc_expiry, p_front_path, p_back_path)
  returning id into v_id;
  perform private.audit('identity_submitted', 'identity_check', v_id::text, null, null,
                        jsonb_build_object('user_id', private.member_of(v_uid), 'part', 'document', 'doc_type', p_doc_type));
  return v_id;
end;
$$;

-- 0150 version (both at once), kept so an older app version still works: sends both parts. Returns the document check.
create or replace function public.submit_identity_check(p_doc_type text, p_doc_number text, p_selfie_path text, p_front_path text,
                                                        p_back_path text default null, p_doc_expiry date default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.submit_identity_selfie(p_selfie_path);
  return public.submit_identity_document(p_doc_type, p_doc_number, p_front_path, p_back_path, p_doc_expiry);
end;
$$;

-- ------------------------------------------------------------ admin
-- tab: pending | approved | rejected | missing (not verified and a part not sent / rejected, with the deadline)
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
             private.identity_part(a.id, 'selfie') as selfie_status, private.identity_part(a.id, 'document') as document_status,
             (select c.status from public.identity_checks c where c.user_id = a.id order by c.submitted_at desc limit 1) as last_status
        from public.customer_accounts a left join public.profiles p on p.id = a.id left join public.admin_roles r on r.id = p.role_id
       where a.identity_verified_at is null and (r.key is null or r.key in ('courier', 'partner'))
         and a.deactivated_at is null and p.removed_at is null
         and (private.identity_part(a.id, 'selfie') in ('none', 'rejected') or private.identity_part(a.id, 'document') in ('none', 'rejected'))
         and (v_q is null or a.member_id = v_q or coalesce(p.full_name, a.full_name) ilike '%' || v_q || '%' or coalesce(a.phone, p.phone) ilike '%' || v_q || '%')
       order by a.identity_due_at, a.created_at limit v_lim) x;
  else
    select json_agg(x) into v_rows from (
      select c.id, c.user_id, c.part, a.member_id, coalesce(p.full_name, a.full_name) as full_name, coalesce(a.phone, p.phone) as phone,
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
                     and p.removed_at is null
                     and (private.identity_part(a.id, 'selfie') in ('none', 'rejected') or private.identity_part(a.id, 'document') in ('none', 'rejected'))),
      'overdue', (select count(*) from public.customer_accounts a left join public.profiles p on p.id = a.id left join public.admin_roles r on r.id = p.role_id
                   where a.identity_verified_at is null and a.identity_due_at <= now() and (r.key is null or r.key in ('courier', 'partner'))
                     and a.deactivated_at is null and p.removed_at is null)),
    'enabled', coalesce((private.setting('identity_verification') ->> 'enabled')::boolean, true));
end;
$$;

-- One check. compare_path: the other part to compare with (a document check shows the person's latest selfie, and the other way round).
create or replace function public.admin_identity_check(p_id uuid)
returns json
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  c public.identity_checks;
  v_cmp text;
begin
  perform private.require_view('identity.verify');
  select * into c from public.identity_checks where id = p_id;
  if c.id is null then perform private.app_error('not_found'); end if;
  if c.part = 'document' then
    select o.selfie_path into v_cmp from public.identity_checks o where o.user_id = c.user_id and o.part = 'selfie' and o.status <> 'rejected'
     order by (o.status = 'approved') desc, o.submitted_at desc limit 1;
  else
    select o.doc_front_path into v_cmp from public.identity_checks o where o.user_id = c.user_id and o.part = 'document' and o.status <> 'rejected'
     order by (o.status = 'approved') desc, o.submitted_at desc limit 1;
  end if;
  return (
    select json_build_object(
      'id', c.id, 'user_id', c.user_id, 'part', c.part, 'status', c.status, 'doc_type', c.doc_type, 'doc_number', c.doc_number, 'doc_expiry', c.doc_expiry,
      'selfie_path', c.selfie_path, 'doc_front_path', c.doc_front_path, 'doc_back_path', c.doc_back_path, 'compare_path', v_cmp,
      'submitted_at', c.submitted_at, 'reviewed_at', c.reviewed_at, 'reviewed_by', private.member_of(c.reviewed_by), 'review_note', c.review_note,
      'member_id', a.member_id, 'full_name', coalesce(p.full_name, a.full_name), 'phone', coalesce(a.phone, p.phone), 'email', u.email,
      'date_of_birth', coalesce(a.date_of_birth, p.date_of_birth), 'sex', coalesce(a.sex, p.sex),
      'kind', case when r.key = 'courier' then 'courier' when r.key = 'partner' then 'shop_user' else 'customer' end,
      'photo_path', a.photo_path, 'verified_at', a.identity_verified_at, 'due_at', a.identity_due_at, 'joined', a.created_at,
      'selfie_status', private.identity_part(c.user_id, 'selfie'), 'document_status', private.identity_part(c.user_id, 'document'),
      'previous', (select count(*) from public.identity_checks o where o.user_id = c.user_id and o.part = c.part and o.id <> c.id))
      from public.customer_accounts a left join public.profiles p on p.id = a.id left join public.admin_roles r on r.id = p.role_id
      left join auth.users u on u.id = a.id
     where a.id = c.user_id);
end;
$$;

-- Approve or reject one part. Approving a selfie needs the copy in profile-photos (it becomes the profile photo).
-- Both parts approved → verified.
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
    if c.part = 'selfie' then
      if p_photo_path is null or p_photo_path !~ ('^' || c.user_id::text || '/[0-9a-f-]{36}\.jpg$') then perform private.app_error('invalid_request', 'photo'); end if;
      update public.customer_accounts set selfie_verified_at = now(), photo_path = p_photo_path where id = c.user_id;
    else
      update public.customer_accounts set document_verified_at = now() where id = c.user_id;
    end if;
    update public.identity_checks set status = 'approved', reviewed_at = now(), reviewed_by = (select auth.uid()), review_note = v_note where id = c.id;
    update public.customer_accounts set identity_verified_at = now()
     where id = c.user_id and identity_verified_at is null and selfie_verified_at is not null and document_verified_at is not null;
  else
    if v_note is null or char_length(v_note) < 3 then perform private.app_error('invalid_request', 'reason'); end if;
    update public.identity_checks set status = 'rejected', reviewed_at = now(), reviewed_by = (select auth.uid()), review_note = left(v_note, 500) where id = c.id;
  end if;
  perform private.audit(case when p_approve then 'identity_approved' else 'identity_rejected' end, 'identity_check', c.id::text, null, null,
                        jsonb_build_object('user_id', private.member_of(c.user_id), 'part', c.part, 'note', v_note));
end;
$$;

-- Ask again: the selfie, the document or both (p_part), with 0–30 days. The old photo stays until a new selfie is approved.
drop function if exists public.admin_require_identity_again(uuid, integer, text);
create or replace function public.admin_require_identity_again(p_user uuid, p_days integer default 7, p_reason text default null, p_part text default 'both')
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_permission('identity.verify');
  if coalesce(p_days, -1) not between 0 and 30 or char_length(btrim(coalesce(p_reason, ''))) < 3
     or coalesce(p_part, '') not in ('both', 'selfie', 'document') then perform private.app_error('invalid_request'); end if;
  if not private.is_app_user(p_user) then perform private.app_error('forbidden'); end if;
  update public.customer_accounts
     set identity_verified_at = null, identity_due_at = now() + make_interval(days => p_days),
         selfie_verified_at = case when p_part in ('both', 'selfie') then null else selfie_verified_at end,
         document_verified_at = case when p_part in ('both', 'document') then null else document_verified_at end
   where id = p_user;
  if not found then perform private.app_error('not_found'); end if;
  perform private.audit('identity_asked_again', 'profile', p_user::text, null, null,
                        jsonb_build_object('user_id', private.member_of(p_user), 'days', p_days, 'part', p_part, 'reason', btrim(p_reason)));
end;
$$;

-- One person's identity state for their account page.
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
    'selfie_status', private.identity_part(p_user, 'selfie'), 'document_status', private.identity_part(p_user, 'document'),
    'last_check', case when c.id is not null then json_build_object('id', c.id, 'part', c.part, 'status', c.status, 'submitted_at', c.submitted_at, 'review_note', c.review_note) end);
end;
$$;

revoke all on function public.submit_identity_selfie(text) from public, anon;
revoke all on function public.submit_identity_document(text, text, text, text, date) from public, anon;
revoke all on function public.admin_require_identity_again(uuid, integer, text, text) from public, anon;
grant execute on function public.submit_identity_selfie(text) to authenticated;
grant execute on function public.submit_identity_document(text, text, text, text, date) to authenticated;
grant execute on function public.admin_require_identity_again(uuid, integer, text, text) to authenticated;
