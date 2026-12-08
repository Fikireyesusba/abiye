-- =============================================================================
-- 0092 MANAGERS, INTERNAL-REQUEST TEMPLATES, DELIVERY TELEGRAM GROUP, COURIER TRIP PAY
--   * Every staff member can have a manager (someone with the Manager or Super Admin permission set).
--   * Internal requests: "for whom" (a team member); ACCESS requests only by the person's manager (or a Super Admin),
--     for one of their team members — the permission goes to that person on approval. Templates with labels
--     (fields), managed by Engineering.
--   * Delivery steps go to a new delivery Telegram group (until its bot is set, they go to the orders group).
--   * Courier trip pay: orders picked up together (time window, same city) — the first pays the full city price,
--     each extra order a % of it (with a minimum). Rules set by the Super Admin; customers' delivery fees unchanged.
-- =============================================================================

-- ------------------------------------------------------------ managers
alter table public.profiles add column if not exists manager_id uuid references public.profiles(id) on delete set null;
create index if not exists profiles_manager_idx on public.profiles (manager_id);

create or replace function private.can_be_manager(p_profile uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.profiles p join public.admin_roles r on r.id = p.role_id
                  where p.id = p_profile and p.is_active and p.removed_at is null and r.key in ('manager', 'super_admin'))
$$;
revoke all on function private.can_be_manager(uuid) from public;

create or replace function private.check_staff_manager()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.manager_id is not null and (tg_op = 'INSERT' or new.manager_id is distinct from old.manager_id) then
    if new.manager_id = new.id or not private.can_be_manager(new.manager_id) then perform private.app_error('invalid_manager'); end if;
  end if;
  return new;
end;
$$;
revoke all on function private.check_staff_manager() from public;
drop trigger if exists profiles_check_manager on public.profiles;
create trigger profiles_check_manager before insert or update of manager_id on public.profiles
  for each row execute function private.check_staff_manager();

create or replace function public.admin_set_staff_manager(p_user_id uuid, p_manager_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before uuid;
begin
  perform private.require_permission('staff.manage');
  select manager_id into v_before from public.profiles where id = p_user_id and removed_at is null for update;
  if not found then perform private.app_error('user_not_found'); end if;
  update public.profiles set manager_id = p_manager_id where id = p_user_id;
  perform private.audit('staff_manager_set', 'profile', p_user_id::text,
    jsonb_build_object('manager_user_id', private.member_of(v_before)),
    jsonb_build_object('manager_user_id', private.member_of(p_manager_id), 'user_id', private.member_of(p_user_id)));
end;
$$;
revoke all on function public.admin_set_staff_manager(uuid, uuid) from public, anon;
grant execute on function public.admin_set_staff_manager(uuid, uuid) to authenticated;

-- A manager's team members (for "request access for…").
create or replace function public.my_team_members()
returns table (id uuid, full_name text, user_id text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.full_name, private.member_of(p.id) from public.profiles p
   where p.removed_at is null and p.is_active
     and (p.manager_id = (select auth.uid())
          or (coalesce(private.current_role_key(), '') = 'super_admin' and p.id <> (select auth.uid())))
   order by p.full_name
$$;
revoke all on function public.my_team_members() from public, anon;
grant execute on function public.my_team_members() to authenticated;

-- Does this person (not the caller) hold a permission?
create or replace function private.profile_has_permission(p_profile uuid, p_perm text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.profiles p join public.role_permissions rp on rp.role_id = p.role_id
                  where p.id = p_profile and rp.permission_key = p_perm)
      or exists (select 1 from public.profile_permissions pp where pp.profile_id = p_profile and pp.permission_key = p_perm)
$$;
revoke all on function private.profile_has_permission(uuid, text) from public;

-- ------------------------------------------------------------ internal-request templates
create table public.internal_ticket_templates (
  id          bigint generated always as identity primary key,
  kind        text not null check (kind in ('engineering', 'access', 'approval')),
  name        text not null check (char_length(btrim(name)) between 2 and 80),
  category    text not null default 'other',
  labels      jsonb not null default '[]'::jsonb check (jsonb_typeof(labels) = 'array' and jsonb_array_length(labels) <= 12),
  body_hint   text check (char_length(body_hint) <= 1000),
  is_active   boolean not null default true,
  sort_order  integer not null default 100,
  updated_by  uuid references public.profiles(id) on delete set null,
  updated_at  timestamptz not null default now()
);
alter table public.internal_ticket_templates enable row level security;
revoke all on public.internal_ticket_templates from anon, authenticated;
grant select on public.internal_ticket_templates to authenticated;
create policy internal_ticket_templates_read on public.internal_ticket_templates for select to authenticated
  using ((select private.has_permission('internal_tickets.create')) or (select private.has_permission('internal_tickets.engineering')));

insert into public.internal_ticket_templates (kind, name, category, labels, body_hint, sort_order) values
  ('engineering', 'Something is broken', 'bug', '["Page or app", "Order / job number", "Device / browser", "When did it start?"]',
   'What happened, what you expected, and the steps to make it happen again.', 10),
  ('engineering', 'New idea / improvement', 'feature', '["Section", "Who needs it"]', 'What should change and why it helps.', 20),
  ('engineering', 'Device / hardware', 'device', '["Device", "Asset or serial number", "Location"]', 'What is wrong with the device.', 30),
  ('engineering', 'Account / sign-in problem', 'account', '["User ID", "Since when"]', 'What happens when you try to sign in.', 40),
  ('access', 'Access for a team member', 'permission', '["Reason", "Needed from (date)", "Until (date, optional)"]',
   'Which work needs this access.', 50),
  ('approval', 'Purchase', 'purchase', '["Item", "Amount (ETB)", "Supplier"]', 'Why it is needed.', 60),
  ('approval', 'Leave / time off', 'leave', '["From (date)", "To (date)", "Covered by"]', null, 70);

create or replace function public.admin_save_ticket_template(p jsonb)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id bigint := nullif(p ->> 'id', '')::bigint;
  v_kind text := p ->> 'kind';
  v_cat text := coalesce(nullif(p ->> 'category', ''), 'other');
  v_labels jsonb := coalesce(p -> 'labels', '[]'::jsonb);
begin
  perform private.require_permission('internal_tickets.engineering');
  if v_kind not in ('engineering', 'access', 'approval') or char_length(btrim(coalesce(p ->> 'name', ''))) not between 2 and 80
     or jsonb_typeof(v_labels) <> 'array' or jsonb_array_length(v_labels) > 12
     or exists (select 1 from jsonb_array_elements(v_labels) l where jsonb_typeof(l) <> 'string' or char_length(btrim(l #>> '{}')) not between 1 and 60)
     or char_length(coalesce(p ->> 'body_hint', '')) > 1000
     or (v_kind = 'engineering' and v_cat not in ('bug', 'feature', 'device', 'account', 'data', 'other'))
     or (v_kind = 'approval' and v_cat not in ('purchase', 'discount', 'refund', 'leave', 'expense', 'other')) then
    perform private.app_error('invalid_request');
  end if;
  if v_kind = 'access' then v_cat := 'permission'; end if;
  if v_id is null then
    insert into public.internal_ticket_templates (kind, name, category, labels, body_hint, is_active, updated_by, sort_order)
    values (v_kind, btrim(p ->> 'name'), v_cat, v_labels, nullif(btrim(coalesce(p ->> 'body_hint', '')), ''), coalesce((p ->> 'is_active')::boolean, true),
            (select auth.uid()), coalesce((select max(sort_order) from public.internal_ticket_templates), 0) + 10)
    returning id into v_id;
  else
    update public.internal_ticket_templates
       set kind = v_kind, name = btrim(p ->> 'name'), category = v_cat, labels = v_labels,
           body_hint = nullif(btrim(coalesce(p ->> 'body_hint', '')), ''), is_active = coalesce((p ->> 'is_active')::boolean, true),
           updated_by = (select auth.uid()), updated_at = now()
     where id = v_id;
    if not found then perform private.app_error('not_found'); end if;
  end if;
  perform private.audit('ticket_template_saved', 'internal_ticket_template', v_id::text, null, null, jsonb_build_object('name', btrim(p ->> 'name')));
  return v_id;
end;
$$;
revoke all on function public.admin_save_ticket_template(jsonb) from public, anon;
grant execute on function public.admin_save_ticket_template(jsonb) to authenticated;

-- ------------------------------------------------------------ internal requests: for whom, template, labels
alter table public.internal_tickets
  add column if not exists for_profile_id uuid references public.profiles(id) on delete set null,
  add column if not exists template_id bigint references public.internal_ticket_templates(id) on delete set null,
  add column if not exists fields jsonb not null default '{}'::jsonb;

-- The person a request is for can see it too.
create or replace function private.can_see_internal_ticket(p_ticket public.internal_tickets)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_admin() and (
    p_ticket.requester_id = (select auth.uid())
    or p_ticket.for_profile_id = (select auth.uid())
    or (p_ticket.kind = 'engineering' and private.has_permission('internal_tickets.engineering'))
    or coalesce(private.current_role_key(), '') = 'super_admin')
$$;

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
  insert into public.internal_tickets (kind, category, title, body, priority, status, requested_permission, requester_id, last_activity_by,
                                       for_profile_id, template_id, fields)
  values (v_kind, v_cat, btrim(p ->> 'title'), btrim(p ->> 'body'), coalesce(p ->> 'priority', 'normal'),
          case when v_kind = 'engineering' then 'open' else 'pending' end, v_perm, v_uid, v_uid,
          coalesce(v_for, v_uid), v_tpl, v_fields)
  returning * into t;
  perform private.audit('internal_ticket_created', 'internal_ticket', t.id::text, null, null,
    jsonb_build_object('number', t.number, 'kind', t.kind, 'category', t.category, 'priority', t.priority, 'permission', v_perm,
                       'for_user_id', private.member_of(t.for_profile_id)));
  perform private.internal_ticket_event(t, 'created', jsonb_build_object('for_user_id', private.member_of(t.for_profile_id)));
  return t.id;
end;
$$;

-- Approving an access request gives the permission to the person it is for.
create or replace function public.admin_decide_ticket(p_ticket uuid, p_approve boolean, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.internal_tickets;
  v_uid uuid := (select auth.uid());
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_to uuid;
begin
  if coalesce(private.current_role_key(), '') <> 'super_admin' or not private.mfa_verified() then perform private.app_error('forbidden'); end if;
  select * into t from public.internal_tickets where id = p_ticket for update;
  if not found or t.kind = 'engineering' then perform private.app_error('not_found'); end if;
  if t.status <> 'pending' then perform private.app_error('invalid_transition'); end if;
  if not p_approve and v_note is null then perform private.app_error('note_required'); end if;
  v_to := coalesce(t.for_profile_id, t.requester_id);
  if p_approve and t.kind = 'access' then
    if t.requested_permission is null then perform private.app_error('invalid_request'); end if;
    insert into public.profile_permissions (profile_id, permission_key) values (v_to, t.requested_permission) on conflict do nothing;
  end if;
  update public.internal_tickets
     set status = case when p_approve then 'approved' else 'rejected' end, decided_by = v_uid, decided_at = now(), decision_note = v_note,
         last_activity_at = clock_timestamp(), last_activity_by = v_uid
   where id = t.id returning * into t;
  insert into public.internal_ticket_messages (ticket_id, author_id, body, is_system)
  values (t.id, v_uid, case when p_approve then 'Approved' else 'Rejected' end
    || case when t.kind = 'access' and p_approve then ' — access to "' || t.requested_permission || '" given' else '' end || coalesce(' — ' || v_note, ''), true);
  perform private.audit(case when p_approve then 'internal_ticket_approved' else 'internal_ticket_rejected' end, 'internal_ticket', t.id::text, null, null,
    jsonb_build_object('number', t.number, 'kind', t.kind, 'permission', t.requested_permission, 'requester_user_id', private.member_of(t.requester_id),
                       'for_user_id', private.member_of(v_to), 'note', v_note));
  perform private.internal_ticket_event(t, case when p_approve then 'approved' else 'rejected' end,
    jsonb_build_object('note', v_note, 'for_user_id', private.member_of(v_to)));
end;
$$;

-- Names on tickets: also the person a request is for.
create or replace function public.internal_ticket_people()
returns table (id uuid, full_name text, user_id text, engineer boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with eng as (
    select p.id from public.profiles p
     where p.is_active and p.removed_at is null
       and (exists (select 1 from public.role_permissions rp where rp.role_id = p.role_id and rp.permission_key = 'internal_tickets.engineering')
            or exists (select 1 from public.profile_permissions pp where pp.profile_id = p.id and pp.permission_key = 'internal_tickets.engineering'))
  ), seen as (
    select unnest(array[t.requester_id, t.assignee_id, t.decided_by, t.for_profile_id]) as id from public.internal_tickets t where private.can_see_internal_ticket(t)
    union
    select m.author_id from public.internal_ticket_messages m join public.internal_tickets t on t.id = m.ticket_id where private.can_see_internal_ticket(t)
    union
    select e.id from eng e where private.has_permission('internal_tickets.engineering')
  )
  select p.id, p.full_name, private.member_of(p.id), p.id in (select e.id from eng e)
    from public.profiles p
   where private.has_permission('internal_tickets.create') and p.id in (select s.id from seen s where s.id is not null)
   order by p.full_name
$$;

-- ------------------------------------------------------------ delivery Telegram group
create or replace function private.telegram_group(p_event text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_event in ('security_event', 'security_alert', 'admin_action', 'security_test', 'promotion_alert', 'account_pending', 'delivery_pin_alert', 'document_expiry', 'internal_ticket') then 'security'
    when p_event in ('low_stock', 'out_of_stock', 'stock_test') then 'stock'
    when p_event in ('receipt_record', 'receipts_test', 'excel_export') then 'receipts'
    when p_event in ('printing_document', 'printing_test') then 'printing'
    when p_event in ('delivery_update', 'delivery_test') then 'delivery'
    when p_event in ('support_ticket', 'support_reply', 'support_rating', 'support_test') then 'support'
    else 'orders'
  end
$$;

create or replace function public.admin_queue_group_test(p_group text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_permission('settings.manage');
  if p_group not in ('receipts', 'printing', 'support', 'delivery') then perform private.app_error('invalid_request'); end if;
  perform private.enqueue_notification(p_group || '_test', p_group || '_test:' || gen_random_uuid(),
    jsonb_build_object('requested_by', private.actor_name(auth.uid()), 'requested_at', now()));
end;
$$;

-- ------------------------------------------------------------ courier trip pay
alter table public.courier_earnings
  add column if not exists full_amount_etb numeric(12,2),
  add column if not exists trip_note text check (char_length(trip_note) <= 300);

insert into public.website_settings (key, value, is_public) values ('courier', '{}'::jsonb, false) on conflict (key) do nothing;
update public.website_settings
   set value = value || jsonb_build_object('trip', coalesce(value -> 'trip',
         '{"enabled": false, "window_minutes": 30, "same_city": true, "extra_pct": 50, "min_extra_etb": 0}'::jsonb))
 where key = 'courier';

-- Before a delivery earning is stored: an order picked up in the same trip as an order already delivered pays the
-- extra-stop rate. The customer's delivery fee is never changed.
create or replace function private.apply_trip_pay()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  s jsonb := coalesce(private.setting('courier') -> 'trip', '{}'::jsonb);
  o public.orders;
  v_first text;
  v_amount numeric;
begin
  if coalesce(new.kind, 'delivery') <> 'delivery' or new.order_id is null or not coalesce((s ->> 'enabled')::boolean, false) then return new; end if;
  select * into o from public.orders where id = new.order_id;
  if o.picked_up_at is null then return new; end if;
  select o2.order_number into v_first
    from public.courier_earnings e join public.orders o2 on o2.id = e.order_id
   where e.courier_id = new.courier_id and coalesce(e.kind, 'delivery') = 'delivery' and e.order_id <> o.id
     and o2.picked_up_at is not null
     and abs(extract(epoch from o2.picked_up_at - o.picked_up_at)) <= greatest(1, coalesce((s ->> 'window_minutes')::int, 30)) * 60
     and (not coalesce((s ->> 'same_city')::boolean, true) or o2.delivery_zone_id is not distinct from o.delivery_zone_id)
   order by o2.picked_up_at limit 1;
  if v_first is null then return new; end if;   -- first order of the trip: full city price
  v_amount := round(new.amount_etb * least(greatest(coalesce((s ->> 'extra_pct')::numeric, 50), 0), 100) / 100, 2);
  v_amount := least(new.amount_etb, greatest(v_amount, coalesce((s ->> 'min_extra_etb')::numeric, 0)));
  new.full_amount_etb := new.amount_etb;
  new.amount_etb := v_amount;
  new.trip_note := left('Same trip as ' || v_first || ': extra-stop rate ' || coalesce(s ->> 'extra_pct', '50') || '% of ' || new.full_amount_etb || ' ETB', 300);
  return new;
end;
$$;
revoke all on function private.apply_trip_pay() from public;
drop trigger if exists courier_earnings_trip_pay on public.courier_earnings;
create trigger courier_earnings_trip_pay before insert on public.courier_earnings
  for each row execute function private.apply_trip_pay();

create or replace function public.admin_set_trip_pay(p jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v jsonb;
begin
  if coalesce(private.current_role_key(), '') <> 'super_admin' then perform private.app_error('forbidden'); end if;
  v := jsonb_build_object(
    'enabled', coalesce((p ->> 'enabled')::boolean, false),
    'window_minutes', (p ->> 'window_minutes')::int,
    'same_city', coalesce((p ->> 'same_city')::boolean, true),
    'extra_pct', (p ->> 'extra_pct')::numeric,
    'min_extra_etb', coalesce((p ->> 'min_extra_etb')::numeric, 0));
  if (v ->> 'window_minutes')::int not between 5 and 240 or (v ->> 'extra_pct')::numeric not between 0 and 100
     or (v ->> 'min_extra_etb')::numeric not between 0 and 100000 then
    perform private.app_error('invalid_request');
  end if;
  update public.website_settings set value = value || jsonb_build_object('trip', v) where key = 'courier';
  perform private.audit('courier_trip_pay_set', 'website_settings', 'courier', null, v);
end;
$$;
revoke all on function public.admin_set_trip_pay(jsonb) from public, anon;
grant execute on function public.admin_set_trip_pay(jsonb) to authenticated;
