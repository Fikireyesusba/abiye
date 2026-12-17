-- 0142: (1) every permission can be given as View or Edit; (2) Engineering tickets record who called (customer, courier
-- or shop), their account, phone and order — Operations open them when someone phones in with a technical issue.

-- =========================================================== 1. View / Edit
-- 'edit' = what a permission always meant (see and change); 'view' = see only. Existing grants stay 'edit'.
alter table public.role_permissions add column if not exists access text not null default 'edit';
alter table public.profile_permissions add column if not exists access text not null default 'edit';
alter table public.role_permissions drop constraint if exists role_permissions_access_check;
alter table public.role_permissions add constraint role_permissions_access_check check (access in ('view', 'edit'));
alter table public.profile_permissions drop constraint if exists profile_permissions_access_check;
alter table public.profile_permissions add constraint profile_permissions_access_check check (access in ('view', 'edit'));

-- Permissions that only show things (dashboard.view, orders.view_all, …): View and Edit are the same, stored as 'edit'.
create or replace function private.permission_is_read_only(p_key text)
returns boolean
language sql
immutable
set search_path = ''
as $$ select coalesce(p_key, '') ~ '\.view(_|$)' $$;

-- has_permission / require_permission = Edit (every change in the database checks these, as before).
create or replace function private.has_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.mfa_verified() and exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.is_active
      and (exists (select 1 from public.role_permissions rp where rp.role_id = p.role_id and rp.permission_key = p_permission and rp.access = 'edit')
        or exists (select 1 from public.profile_permissions pp where pp.profile_id = p.id and pp.permission_key = p_permission and pp.access = 'edit'))
  )
$$;

-- can_view / require_view = View or Edit (used by what only reads: lists, pages, read policies).
create or replace function private.can_view(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.mfa_verified() and exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.is_active
      and (exists (select 1 from public.role_permissions rp where rp.role_id = p.role_id and rp.permission_key = p_permission)
        or exists (select 1 from public.profile_permissions pp where pp.profile_id = p.id and pp.permission_key = p_permission))
  )
$$;
revoke all on function private.can_view(text) from public, anon;
grant execute on function private.can_view(text) to authenticated, service_role;

create or replace function private.require_view(p_permission text)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.can_view(p_permission) then
    perform private.app_error('forbidden', p_permission);
  end if;
  if private.screen_locked() then
    perform private.app_error('screen_locked');
  end if;
end;
$$;
revoke all on function private.require_view(text) from public, anon;
grant execute on function private.require_view(text) to authenticated, service_role;

create or replace function private.profile_has_permission(p_profile uuid, p_perm text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.profiles p join public.role_permissions rp on rp.role_id = p.role_id
                  where p.id = p_profile and rp.permission_key = p_perm and rp.access = 'edit')
      or exists (select 1 from public.profile_permissions pp where pp.profile_id = p_profile and pp.permission_key = p_perm and pp.access = 'edit')
$$;

-- The app's admin context: everything the person can open (permissions) and what they can change (edit_permissions).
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
    ), '[]'::jsonb),
    'edit_permissions', coalesce((
      select jsonb_agg(k order by k) from (
        select rp.permission_key as k from public.role_permissions rp where rp.role_id = p.role_id and rp.access = 'edit'
        union
        select pp.permission_key from public.profile_permissions pp where pp.profile_id = p.id and pp.access = 'edit') x
    ), '[]'::jsonb),
    'locked', private.screen_locked(),
    'has_lock_pin', exists (select 1 from private.staff_lock_pins l where l.profile_id = p.id)
  ) end
  from (select 1) d
  left join public.profiles p on p.id = (select auth.uid()) and p.is_active and private.mfa_verified()
  left join public.admin_roles r on r.id = p.role_id
$$;

-- Permission set with View / Edit: p_permissions = Edit, p_view = View only (a key in both is Edit).
create or replace function public.admin_save_role(p_role_id smallint, p_name text, p_description text, p_permissions text[], p_view text[])
returns smallint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id smallint := p_role_id;
  v_key text;
  v_edit text[];
  v_view text[];
  v_role public.admin_roles;
begin
  perform private.require_permission('staff.manage');
  if char_length(btrim(coalesce(p_name, ''))) not between 2 and 60 then perform private.app_error('invalid_name'); end if;
  if p_description is not null and char_length(p_description) > 300 then perform private.app_error('invalid_request', 'description'); end if;
  v_edit := private.check_permission_list(p_permissions);
  v_view := private.check_permission_list(p_view);
  -- Read-only permissions are always stored as Edit (View = Edit for them).
  v_edit := v_edit || coalesce((select array_agg(x) from unnest(v_view) x where private.permission_is_read_only(x) and x <> all(v_edit)), '{}');
  v_view := coalesce((select array_agg(x) from unnest(v_view) x where x <> all(v_edit)), '{}');
  perform pg_advisory_xact_lock(hashtext('staff_roles'));
  if v_id is null then
    v_key := left(trim(both '_' from regexp_replace(lower(btrim(p_name)), '[^a-z]+', '_', 'g')), 30);
    if char_length(v_key) < 2 then v_key := 'role'; end if;
    while exists (select 1 from public.admin_roles where key = v_key) loop
      v_key := left(v_key, 26) || '_' || floor(random() * 900 + 100)::int;
    end loop;
    insert into public.admin_roles (key, name, description) values (v_key, btrim(p_name), nullif(btrim(coalesce(p_description, '')), ''))
    returning id into v_id;
  else
    select * into v_role from public.admin_roles where id = v_id;
    if not found then perform private.app_error('not_found'); end if;
    if v_role.key = 'super_admin' then perform private.app_error('invalid_request', 'Super Admin always has every permission'); end if;
    update public.admin_roles set name = btrim(p_name), description = nullif(btrim(coalesce(p_description, '')), '') where id = v_id;
  end if;
  delete from public.role_permissions where role_id = v_id and permission_key <> all(v_edit || v_view);
  insert into public.role_permissions (role_id, permission_key, access)
  select v_id, x, 'edit' from unnest(v_edit) x union all select v_id, x, 'view' from unnest(v_view) x
  on conflict (role_id, permission_key) do update set access = excluded.access where public.role_permissions.access <> excluded.access;
  return v_id;
end;
$$;
revoke all on function public.admin_save_role(smallint, text, text, text[], text[]) from public, anon;
grant execute on function public.admin_save_role(smallint, text, text, text[], text[]) to authenticated;

-- The old form (before this update reaches the website): keeps the set's View-only grants.
create or replace function public.admin_save_role(p_role_id smallint, p_name text, p_description text, p_permissions text[])
returns smallint
language sql
security definer
set search_path = ''
as $$
  select public.admin_save_role(p_role_id, p_name, p_description, p_permissions,
    coalesce((select array_agg(rp.permission_key) from public.role_permissions rp
               where rp.role_id = p_role_id and rp.access = 'view' and rp.permission_key <> all(coalesce(p_permissions, '{}'))), '{}'))
$$;

-- A person's own extras with View / Edit.
create or replace function public.admin_set_member_permissions(p_user_id uuid, p_permissions text[], p_view text[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_edit text[];
  v_view text[];
begin
  perform private.require_permission('staff.manage');
  if p_user_id = (select auth.uid()) then perform private.app_error('cannot_modify_self'); end if;
  if not exists (select 1 from public.profiles where id = p_user_id and removed_at is null) then perform private.app_error('not_found'); end if;
  v_edit := private.check_permission_list(p_permissions);
  v_view := private.check_permission_list(p_view);
  v_edit := v_edit || coalesce((select array_agg(x) from unnest(v_view) x where private.permission_is_read_only(x) and x <> all(v_edit)), '{}');
  v_view := coalesce((select array_agg(x) from unnest(v_view) x where x <> all(v_edit)), '{}');
  delete from public.profile_permissions where profile_id = p_user_id and permission_key <> all(v_edit || v_view);
  insert into public.profile_permissions (profile_id, permission_key, access)
  select p_user_id, x, 'edit' from unnest(v_edit) x union all select p_user_id, x, 'view' from unnest(v_view) x
  on conflict (profile_id, permission_key) do update set access = excluded.access where public.profile_permissions.access <> excluded.access;
end;
$$;
revoke all on function public.admin_set_member_permissions(uuid, text[], text[]) from public, anon;
grant execute on function public.admin_set_member_permissions(uuid, text[], text[]) to authenticated;

create or replace function public.admin_set_member_permissions(p_user_id uuid, p_permissions text[])
returns void
language sql
security definer
set search_path = ''
as $$
  select public.admin_set_member_permissions(p_user_id, p_permissions,
    coalesce((select array_agg(pp.permission_key) from public.profile_permissions pp
               where pp.profile_id = p_user_id and pp.access = 'view' and pp.permission_key <> all(coalesce(p_permissions, '{}'))), '{}'))
$$;

-- Who has what: "view only" is shown.
create or replace function public.admin_permission_holders()
returns table(permission_key text, profile_id uuid, full_name text, member_id text, via text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_view('staff.manage');
  return query
    select rp.permission_key, p.id, p.full_name, private.member_of(p.id),
           'set: ' || r.name || case when rp.access = 'view' then ' · view only' else '' end
      from public.profiles p join public.admin_roles r on r.id = p.role_id join public.role_permissions rp on rp.role_id = p.role_id
     where p.is_active and p.removed_at is null
       and not (rp.access = 'view' and exists (select 1 from public.profile_permissions pp
                                               where pp.profile_id = p.id and pp.permission_key = rp.permission_key and pp.access = 'edit'))
    union all
    select pp.permission_key, p.id, p.full_name, private.member_of(p.id),
           'personal' || case when pp.access = 'view' then ' · view only' else '' end
      from public.profiles p join public.profile_permissions pp on pp.profile_id = p.id
     where p.is_active and p.removed_at is null
       and not exists (select 1 from public.role_permissions rp where rp.role_id = p.role_id and rp.permission_key = pp.permission_key
                         and (rp.access = 'edit' or pp.access = 'view'))
     order by 1, 3;
end;
$$;

-- An approved access request gives Edit (also when the person had View only).
do $$
declare v_def text;
begin
  select pg_get_functiondef(p.oid) into v_def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'admin_decide_ticket';
  if v_def is not null and v_def like '%values (v_to, t.requested_permission) on conflict do nothing%' then
    execute replace(v_def, 'values (v_to, t.requested_permission) on conflict do nothing',
                    'values (v_to, t.requested_permission) on conflict (profile_id, permission_key) do update set access = ''edit''');
  end if;
end $$;

-- Reading follows View: every read-only function (STABLE) and every read policy now asks can_view / require_view;
-- everything that changes data keeps has_permission / require_permission (Edit). Runs again safely.
-- Later migrations: use private.can_view / private.require_view for what only reads.
do $$
declare
  r record;
  v_def text;
  v_roles text;
begin
  for r in
    select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where p.prokind = 'f'
       and ((n.nspname = 'public' and p.provolatile in ('s', 'i')
             and p.proname not in ('my_admin_context', 'admin_agent_ticket_check', 'admin_is_staff_account', 'admin_app_user_guard'))
            or (n.nspname = 'private' and p.proname in ('can_see_internal_ticket', 'can_view_order', 'ticket_readable')))
       and (p.prosrc like '%private.has_permission(%' or p.prosrc like '%private.require_permission(%')
  loop
    v_def := pg_get_functiondef(r.oid);
    execute replace(replace(v_def, 'private.has_permission(', 'private.can_view('), 'private.require_permission(', 'private.require_view(');
  end loop;

  -- Read policies
  for r in
    select schemaname, tablename, policyname, qual from pg_policies
     where schemaname in ('public', 'storage') and cmd = 'SELECT' and qual like '%private.has_permission(%'
  loop
    execute format('alter policy %I on %I.%I using (%s)', r.policyname, r.schemaname, r.tablename,
                   replace(r.qual, 'private.has_permission(', 'private.can_view('));
  end loop;

  -- "All" policies (read and change): a separate read policy for View.
  for r in
    select schemaname, tablename, policyname, qual, roles from pg_policies
     where schemaname in ('public', 'storage') and cmd = 'ALL' and qual like '%private.has_permission(%'
  loop
    select string_agg(quote_ident(x), ', ') into v_roles from unnest(r.roles) x;
    execute format('drop policy if exists %I on %I.%I', left(r.policyname, 58) || '_view', r.schemaname, r.tablename);
    execute format('create policy %I on %I.%I for select to %s using (%s)', left(r.policyname, 58) || '_view', r.schemaname, r.tablename,
                   v_roles, replace(r.qual, 'private.has_permission(', 'private.can_view('));
  end loop;
end $$;

-- =========================================================== 2. Who called (Engineering tickets)
alter table public.internal_tickets add column if not exists caller_kind text;
alter table public.internal_tickets add column if not exists caller_profile_id uuid references auth.users(id) on delete set null;
alter table public.internal_tickets add column if not exists caller_phone text;
alter table public.internal_tickets add column if not exists caller_order_id uuid references public.orders(id) on delete set null;
alter table public.internal_tickets add column if not exists caller_shop_id uuid references public.partner_shops(id) on delete set null;
alter table public.internal_tickets drop constraint if exists internal_tickets_caller_check;
alter table public.internal_tickets add constraint internal_tickets_caller_check check (
  (caller_kind is null and caller_profile_id is null and caller_phone is null and caller_order_id is null and caller_shop_id is null)
  or (kind = 'engineering' and caller_kind in ('customer', 'courier', 'shop')
      and (caller_phone is null or caller_phone ~ '^\+251[79][0-9]{8}$')
      and (caller_profile_id is not null or caller_phone is not null or caller_order_id is not null)));

-- Any staff member (Operations): open an engineering ticket, an access request or an approval request.
-- Engineering tickets can say who phoned in: p.caller = {kind: customer|courier|shop, user_id: 6 digits, phone: +251…, order_number}.
create or replace function public.staff_create_ticket(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_kind text := p ->> 'kind';
  v_cat text := coalesce(p ->> 'category', 'other');
  v_perm text := nullif(p ->> 'permission', '');
  v_for uuid := nullif(p ->> 'for', '')::uuid;
  v_tpl bigint := nullif(p ->> 'template_id', '')::bigint;
  v_fields jsonb := coalesce(p -> 'fields', '{}'::jsonb);
  v_c jsonb := case when jsonb_typeof(p -> 'caller') = 'object' then p -> 'caller' end;
  v_ckind text := nullif(btrim(coalesce(v_c ->> 'kind', '')), '');
  v_cmember text := nullif(btrim(coalesce(v_c ->> 'user_id', '')), '');
  v_cphone text := nullif(btrim(coalesce(v_c ->> 'phone', '')), '');
  v_corder_no text := nullif(upper(regexp_replace(coalesce(v_c ->> 'order_number', ''), '\s', '', 'g')), '');
  v_cuser uuid;
  v_corder public.orders;
  v_cshop uuid;
  t public.internal_tickets;
begin
  perform private.require_permission('internal_tickets.create');
  if v_kind not in ('engineering', 'access', 'approval') or coalesce(p ->> 'priority', 'normal') not in ('low', 'normal', 'high', 'urgent')
     or char_length(btrim(coalesce(p ->> 'title', ''))) not between 3 and 120 or char_length(btrim(coalesce(p ->> 'body', ''))) not between 3 and 4000
     or (v_kind = 'engineering' and v_cat not in ('bug', 'feature', 'device', 'account', 'data', 'other'))
     or (v_kind = 'approval' and v_cat not in ('purchase', 'discount', 'refund', 'leave', 'expense', 'other'))
     or jsonb_typeof(v_fields) <> 'object'
     or (select count(*) from jsonb_object_keys(v_fields)) > 12
     or exists (select 1 from jsonb_each(v_fields) f where char_length(f.key) > 60 or jsonb_typeof(f.value) <> 'string' or char_length(f.value #>> '{}') > 500) then
    perform private.app_error('invalid_request');
  end if;
  if v_tpl is not null and not exists (select 1 from public.internal_ticket_templates where id = v_tpl and kind = v_kind and is_active) then
    perform private.app_error('invalid_request', 'template');
  end if;
  if v_for is not null and not exists (select 1 from public.profiles where id = v_for and removed_at is null) then
    perform private.app_error('user_not_found');
  end if;
  if v_kind = 'access' then
    v_cat := 'permission';
    -- Only the person's manager (or a Super Admin) asks for access, for a team member — never for themselves.
    if v_for is null or v_for = v_uid
       or not (exists (select 1 from public.profiles where id = v_for and manager_id = v_uid)
               or coalesce(private.current_role_key(), '') = 'super_admin') then
      perform private.app_error('not_their_manager');
    end if;
    if v_perm is null or not exists (select 1 from public.admin_permissions where key = v_perm) then perform private.app_error('invalid_request', 'permission'); end if;
    if private.profile_has_permission(v_for, v_perm) then perform private.app_error('invalid_request', 'already has it'); end if;
  else
    v_perm := null;
  end if;

  -- Who phoned in (engineering only).
  if v_ckind is not null then
    if v_kind <> 'engineering' or v_ckind not in ('customer', 'courier', 'shop') then perform private.app_error('invalid_request', 'caller'); end if;
    if v_cmember is not null then
      if v_cmember !~ '^[0-9]{6}$' then perform private.app_error('user_not_found'); end if;
      select id into v_cuser from public.customer_accounts where member_id = v_cmember;
      if v_cuser is null then perform private.app_error('user_not_found'); end if;
    end if;
    if v_cphone is not null and v_cphone !~ '^\+251[79][0-9]{8}$' then perform private.app_error('invalid_phone'); end if;
    if v_corder_no is not null then
      v_corder_no := regexp_replace(v_corder_no, '^ET-?', 'ET-');
      select * into v_corder from public.orders where order_number = v_corder_no;
      if not found then perform private.app_error('order_not_found'); end if;
    end if;
    if v_cmember is null and v_cphone is null and v_corder_no is null then perform private.app_error('invalid_request', 'caller'); end if;
    -- The account from the phone number or the order, when no User ID was given.
    if v_cuser is null and v_cphone is not null then
      v_cuser := case v_ckind
        when 'customer' then (select c.id from public.customer_accounts c where c.phone = v_cphone
                               and not exists (select 1 from public.profiles pr where pr.id = c.id) limit 1)
        else (select pr.id from public.profiles pr where pr.phone = v_cphone and pr.removed_at is null limit 1) end;
    end if;
    if v_cuser is null and v_ckind = 'customer' and v_corder.id is not null then v_cuser := v_corder.user_id; end if;
    -- The account must be of the kind chosen.
    if v_cuser is not null and not (case v_ckind
        when 'customer' then not exists (select 1 from public.profiles pr where pr.id = v_cuser)
        when 'courier' then exists (select 1 from public.profiles pr join public.admin_roles r on r.id = pr.role_id where pr.id = v_cuser and r.key = 'courier')
        else exists (select 1 from public.partner_staff s where s.profile_id = v_cuser) end) then
      perform private.app_error('invalid_request', 'caller kind');
    end if;
    if v_ckind = 'shop' and v_cuser is not null then
      v_cshop := (select s.shop_id from public.partner_staff s where s.profile_id = v_cuser order by s.is_owner desc limit 1);
    end if;
  end if;

  insert into public.internal_tickets (kind, category, title, body, priority, status, requested_permission, requester_id, last_activity_by,
                                       for_profile_id, template_id, fields,
                                       caller_kind, caller_profile_id, caller_phone, caller_order_id, caller_shop_id)
  values (v_kind, v_cat, btrim(p ->> 'title'), btrim(p ->> 'body'), coalesce(p ->> 'priority', 'normal'),
          case when v_kind = 'engineering' then 'open' else 'pending' end, v_perm, v_uid, v_uid,
          coalesce(v_for, v_uid), v_tpl, v_fields,
          v_ckind, v_cuser, case when v_ckind is not null then v_cphone end, v_corder.id, v_cshop)
  returning * into t;
  perform private.audit('internal_ticket_created', 'internal_ticket', t.id::text, null, null,
    jsonb_build_object('number', t.number, 'kind', t.kind, 'category', t.category, 'priority', t.priority, 'permission', v_perm,
                       'for_user_id', private.member_of(t.for_profile_id),
                       'caller', t.caller_kind, 'caller_user_id', private.member_of(t.caller_profile_id), 'order_number', v_corder.order_number));
  -- Telegram: who called by kind and User ID, and the order (no phone or name).
  perform private.internal_ticket_event(t, 'created', jsonb_strip_nulls(jsonb_build_object('for_user_id', private.member_of(t.for_profile_id),
    'caller', t.caller_kind, 'caller_user_id', private.member_of(t.caller_profile_id), 'order_number', v_corder.order_number,
    'shop', (select s.name from public.partner_shops s where s.id = t.caller_shop_id))));
  return t.id;
end;
$$;

-- The ticket page: who called (staff who can see the ticket).
create or replace function public.internal_ticket_caller(p_ticket uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  t public.internal_tickets;
begin
  select * into t from public.internal_tickets where id = p_ticket;
  if t.id is null or not private.can_see_internal_ticket(t) then perform private.app_error('not_found'); end if;
  if t.caller_kind is null then return null; end if;
  return jsonb_build_object(
    'kind', t.caller_kind,
    'user_id', private.member_of(t.caller_profile_id),
    'name', coalesce((select full_name from public.profiles where id = t.caller_profile_id),
                     (select full_name from public.customer_accounts where id = t.caller_profile_id)),
    'phone', coalesce(t.caller_phone, (select phone from public.profiles where id = t.caller_profile_id),
                      (select phone from public.customer_accounts where id = t.caller_profile_id)),
    'order_id', t.caller_order_id,
    'order_number', (select order_number from public.orders where id = t.caller_order_id),
    'shop', (select name from public.partner_shops where id = t.caller_shop_id));
end;
$$;
revoke all on function public.internal_ticket_caller(uuid) from public, anon;
grant execute on function public.internal_ticket_caller(uuid) to authenticated;
