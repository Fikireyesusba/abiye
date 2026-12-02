-- =============================================================================
-- 0082 INTERNAL TICKETS (staff ↔ engineering, access and approval requests)
--   * Every staff member (admin portal) opens a ticket: ENGINEERING (bug, broken, feature idea, device / account,
--     data, other), ACCESS (to a section = a permission) or APPROVAL (purchase, discount, refund, leave, expense,
--     other). Priority low / normal / high / urgent. Text only. Replies in a thread.
--   * Engineering tickets are worked by the new built-in permission set "Engineering" (permission
--     internal_tickets.engineering) and the Super Admin: assign, in progress, waiting for the requester, resolved,
--     closed.
--   * Access and approval requests are approved / rejected (with a note) by the Super Admin. Approving an ACCESS
--     request gives the person that permission at once (Staff → person shows it; it can be removed there).
--   * Telegram (security & admin group): new ticket, decision. Activity log. Staff see only their own tickets.
-- =============================================================================

insert into public.admin_permissions (key, description) values
  ('internal_tickets.create', 'Open internal tickets (engineering, access, approval) and follow my own'),
  ('internal_tickets.engineering', 'Work the engineering ticket queue')
on conflict (key) do nothing;
insert into public.admin_roles (key, name, description, is_builtin)
values ('engineering', 'Engineering', 'Works internal engineering tickets (bugs, features, devices, accounts).', true)
on conflict (key) do nothing;
-- Everyone in the admin portal can open tickets (couriers and partner shops use their own apps).
insert into public.role_permissions (role_id, permission_key)
select r.id, 'internal_tickets.create' from public.admin_roles r where r.key not in ('courier', 'partner')
on conflict do nothing;
insert into public.role_permissions (role_id, permission_key)
select r.id, k from public.admin_roles r cross join (values ('internal_tickets.engineering')) x(k) where r.key in ('engineering', 'super_admin')
on conflict do nothing;
-- Engineering staff land on the dashboard after sign-in, like everyone else.
insert into public.role_permissions (role_id, permission_key)
select r.id, 'dashboard.view' from public.admin_roles r where r.key = 'engineering'
on conflict do nothing;
-- New permission sets made later get "open tickets" too.
create or replace function private.role_gets_ticket_permission()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.key not in ('courier', 'partner') then
    insert into public.role_permissions (role_id, permission_key) values (new.id, 'internal_tickets.create') on conflict do nothing;
  end if;
  return new;
end;
$$;
revoke all on function private.role_gets_ticket_permission() from public;
create trigger admin_roles_ticket_permission after insert on public.admin_roles
  for each row execute function private.role_gets_ticket_permission();

create sequence public.internal_ticket_number_seq start 1001;

create table public.internal_tickets (
  id                   uuid primary key default gen_random_uuid(),
  number               text not null unique default ('IT-' || nextval('public.internal_ticket_number_seq')),
  kind                 text not null check (kind in ('engineering', 'access', 'approval')),
  category             text not null check (category in ('bug', 'feature', 'device', 'account', 'data', 'permission',
                                                         'purchase', 'discount', 'refund', 'leave', 'expense', 'other')),
  title                text not null check (char_length(title) between 3 and 120),
  body                 text not null check (char_length(body) between 3 and 4000),
  priority             text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  status               text not null check (status in ('open', 'in_progress', 'waiting', 'resolved', 'closed', 'pending', 'approved', 'rejected')),
  requested_permission text references public.admin_permissions(key) on delete set null,
  requester_id         uuid not null references public.profiles(id) on delete cascade,
  assignee_id          uuid references public.profiles(id) on delete set null,
  decided_by           uuid references public.profiles(id) on delete set null,
  decided_at           timestamptz,
  decision_note        text check (char_length(decision_note) <= 1000),
  last_activity_at     timestamptz not null default now(),
  last_activity_by     uuid references public.profiles(id) on delete set null,
  requester_seen_at    timestamptz not null default now(),
  created_at           timestamptz not null default now(),
  check ((kind = 'engineering') = (status in ('open', 'in_progress', 'waiting', 'resolved', 'closed'))),
  check (kind <> 'access' or requested_permission is not null or status <> 'pending')
);
create index internal_tickets_requester_idx on public.internal_tickets (requester_id, last_activity_at desc);
create index internal_tickets_queue_idx on public.internal_tickets (kind, status, last_activity_at desc);

create table public.internal_ticket_messages (
  id         bigint generated always as identity primary key,
  ticket_id  uuid not null references public.internal_tickets(id) on delete cascade,
  author_id  uuid references public.profiles(id) on delete set null,
  body       text not null check (char_length(body) between 1 and 4000),
  is_system  boolean not null default false,
  created_at timestamptz not null default now()
);
create index internal_ticket_messages_ticket_idx on public.internal_ticket_messages (ticket_id, id);

alter table public.internal_tickets enable row level security;
alter table public.internal_ticket_messages enable row level security;
revoke all on public.internal_tickets, public.internal_ticket_messages from anon, authenticated;
grant select on public.internal_tickets, public.internal_ticket_messages to authenticated;

-- Who may see a ticket: the requester; engineering handlers (engineering tickets); the Super Admin (all).
create or replace function private.can_see_internal_ticket(p_ticket public.internal_tickets)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_admin() and (
    p_ticket.requester_id = (select auth.uid())
    or (p_ticket.kind = 'engineering' and private.has_permission('internal_tickets.engineering'))
    or coalesce(private.current_role_key(), '') = 'super_admin')
$$;
revoke all on function private.can_see_internal_ticket(public.internal_tickets) from public;
grant execute on function private.can_see_internal_ticket(public.internal_tickets) to authenticated;
create policy internal_tickets_read on public.internal_tickets for select to authenticated
  using ((select private.can_see_internal_ticket(internal_tickets)));
create policy internal_ticket_messages_read on public.internal_ticket_messages for select to authenticated
  using (exists (select 1 from public.internal_tickets t where t.id = ticket_id and private.can_see_internal_ticket(t)));

create or replace function private.internal_ticket_event(t public.internal_tickets, p_step text, p_extra jsonb default '{}'::jsonb)
returns void
language sql
security definer
set search_path = ''
as $$
  select private.enqueue_notification('internal_ticket', 'iticket:' || t.id || ':' || p_step || ':' || clock_timestamp(),
    jsonb_strip_nulls(jsonb_build_object('ticket_id', t.id, 'number', t.number, 'kind', t.kind, 'category', t.category, 'title', t.title,
      'priority', t.priority, 'status', t.status, 'step', p_step, 'permission', t.requested_permission,
      'requester_user_id', private.member_of(t.requester_id), 'by_user_id', private.member_of((select auth.uid())), 'at', now()) || coalesce(p_extra, '{}'::jsonb)))
$$;
revoke all on function private.internal_ticket_event(public.internal_tickets, text, jsonb) from public;

-- ------------------------------------------------------------ open a ticket (any staff member)
create or replace function public.staff_create_ticket(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind text := p ->> 'kind';
  v_cat text := coalesce(p ->> 'category', 'other');
  v_perm text := nullif(p ->> 'permission', '');
  t public.internal_tickets;
begin
  perform private.require_permission('internal_tickets.create');
  if v_kind not in ('engineering', 'access', 'approval') or coalesce(p ->> 'priority', 'normal') not in ('low', 'normal', 'high', 'urgent')
     or char_length(btrim(coalesce(p ->> 'title', ''))) not between 3 and 120 or char_length(btrim(coalesce(p ->> 'body', ''))) not between 3 and 4000
     or (v_kind = 'engineering' and v_cat not in ('bug', 'feature', 'device', 'account', 'data', 'other'))
     or (v_kind = 'approval' and v_cat not in ('purchase', 'discount', 'refund', 'leave', 'expense', 'other')) then
    perform private.app_error('invalid_request');
  end if;
  if v_kind = 'access' then
    v_cat := 'permission';
    if v_perm is null or not exists (select 1 from public.admin_permissions where key = v_perm) then perform private.app_error('invalid_request', 'permission'); end if;
    if private.has_permission(v_perm) then perform private.app_error('invalid_request', 'already has it'); end if;
  else
    v_perm := null;
  end if;
  insert into public.internal_tickets (kind, category, title, body, priority, status, requested_permission, requester_id, last_activity_by)
  values (v_kind, v_cat, btrim(p ->> 'title'), btrim(p ->> 'body'), coalesce(p ->> 'priority', 'normal'),
          case when v_kind = 'engineering' then 'open' else 'pending' end, v_perm, (select auth.uid()), (select auth.uid()))
  returning * into t;
  perform private.audit('internal_ticket_created', 'internal_ticket', t.id::text, null, null,
    jsonb_build_object('number', t.number, 'kind', t.kind, 'category', t.category, 'priority', t.priority, 'permission', v_perm));
  perform private.internal_ticket_event(t, 'created');
  return t.id;
end;
$$;

-- ------------------------------------------------------------ reply (requester or a handler)
create or replace function public.staff_ticket_reply(p_ticket uuid, p_body text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.internal_tickets;
  v_uid uuid := (select auth.uid());
begin
  perform private.require_permission('internal_tickets.create');
  select * into t from public.internal_tickets where id = p_ticket for update;
  if not found or not private.can_see_internal_ticket(t) then perform private.app_error('not_found'); end if;
  if char_length(btrim(coalesce(p_body, ''))) not between 1 and 4000 then perform private.app_error('invalid_request'); end if;
  if t.status in ('closed', 'approved', 'rejected') then perform private.app_error('invalid_transition'); end if;
  insert into public.internal_ticket_messages (ticket_id, author_id, body) values (t.id, v_uid, btrim(p_body));
  update public.internal_tickets
     set last_activity_at = clock_timestamp(), last_activity_by = v_uid,
         requester_seen_at = case when requester_id = v_uid then clock_timestamp() else requester_seen_at end,
         -- The requester answered a "waiting" engineering ticket: back to the queue.
         status = case when kind = 'engineering' and status in ('waiting', 'resolved') and requester_id = v_uid then 'open' else status end
   where id = t.id;
end;
$$;

-- ------------------------------------------------------------ engineering: status and assignee
create or replace function public.admin_ticket_update(p_ticket uuid, p_status text, p_assignee uuid default null, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.internal_tickets;
  v_uid uuid := (select auth.uid());
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  perform private.require_permission('internal_tickets.engineering');
  select * into t from public.internal_tickets where id = p_ticket for update;
  if not found or t.kind <> 'engineering' then perform private.app_error('not_found'); end if;
  if p_status not in ('open', 'in_progress', 'waiting', 'resolved', 'closed') then perform private.app_error('invalid_request'); end if;
  if p_assignee is not null and not exists (
       select 1 from public.profiles p where p.id = p_assignee and p.is_active and p.removed_at is null
         and (exists (select 1 from public.role_permissions rp where rp.role_id = p.role_id and rp.permission_key = 'internal_tickets.engineering')
              or exists (select 1 from public.profile_permissions pp where pp.profile_id = p.id and pp.permission_key = 'internal_tickets.engineering'))) then
    perform private.app_error('invalid_assignee');
  end if;
  update public.internal_tickets
     set status = p_status, assignee_id = coalesce(p_assignee, assignee_id, case when p_status = 'in_progress' then v_uid end),
         last_activity_at = clock_timestamp(), last_activity_by = v_uid
   where id = t.id returning * into t;
  insert into public.internal_ticket_messages (ticket_id, author_id, body, is_system)
  values (t.id, v_uid, 'Status: ' || replace(p_status, '_', ' ') || coalesce(' — ' || v_note, ''), true);
  perform private.audit('internal_ticket_status', 'internal_ticket', t.id::text, null, null,
    jsonb_build_object('number', t.number, 'status', p_status, 'assignee_user_id', private.member_of(t.assignee_id)));
  if p_status in ('resolved', 'closed') then perform private.internal_ticket_event(t, p_status); end if;
end;
$$;

-- ------------------------------------------------------------ Super Admin: approve / reject (access is granted on approval)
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
begin
  if coalesce(private.current_role_key(), '') <> 'super_admin' or not private.mfa_verified() then perform private.app_error('forbidden'); end if;
  select * into t from public.internal_tickets where id = p_ticket for update;
  if not found or t.kind = 'engineering' then perform private.app_error('not_found'); end if;
  if t.status <> 'pending' then perform private.app_error('invalid_transition'); end if;
  if not p_approve and v_note is null then perform private.app_error('note_required'); end if;
  if p_approve and t.kind = 'access' then
    if t.requested_permission is null then perform private.app_error('invalid_request'); end if;
    insert into public.profile_permissions (profile_id, permission_key) values (t.requester_id, t.requested_permission) on conflict do nothing;
  end if;
  update public.internal_tickets
     set status = case when p_approve then 'approved' else 'rejected' end, decided_by = v_uid, decided_at = now(), decision_note = v_note,
         last_activity_at = clock_timestamp(), last_activity_by = v_uid
   where id = t.id returning * into t;
  insert into public.internal_ticket_messages (ticket_id, author_id, body, is_system)
  values (t.id, v_uid, case when p_approve then 'Approved' else 'Rejected' end
    || case when t.kind = 'access' and p_approve then ' — access to "' || t.requested_permission || '" given' else '' end || coalesce(' — ' || v_note, ''), true);
  perform private.audit(case when p_approve then 'internal_ticket_approved' else 'internal_ticket_rejected' end, 'internal_ticket', t.id::text, null, null,
    jsonb_build_object('number', t.number, 'kind', t.kind, 'permission', t.requested_permission, 'requester_user_id', private.member_of(t.requester_id), 'note', v_note));
  perform private.internal_ticket_event(t, case when p_approve then 'approved' else 'rejected' end, jsonb_build_object('note', v_note));
end;
$$;

-- The requester opened their ticket (clears their "new reply" marker).
create or replace function public.staff_ticket_seen(p_ticket uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.internal_tickets set requester_seen_at = clock_timestamp() where id = p_ticket and requester_id = (select auth.uid())
$$;

-- Counts for the yellow menu marker: my tickets with a new answer; engineering queue; approvals waiting.
create or replace function public.internal_ticket_counts()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'my_new_replies', (select count(*) from public.internal_tickets t where t.requester_id = (select auth.uid())
                         and t.last_activity_by is distinct from t.requester_id and t.last_activity_at > t.requester_seen_at),
    'engineering_open', case when private.has_permission('internal_tickets.engineering') then
                         (select count(*) from public.internal_tickets t where t.kind = 'engineering' and t.status = 'open') end,
    'approvals_pending', case when coalesce(private.current_role_key(), '') = 'super_admin' and private.mfa_verified() then
                         (select count(*) from public.internal_tickets t where t.kind <> 'engineering' and t.status = 'pending') end)
$$;

-- Names shown on tickets (engineering handlers cannot read the staff list): people on the tickets the caller
-- may see, plus — for engineering — everyone who can take engineering tickets (the assignee picker).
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
    select unnest(array[t.requester_id, t.assignee_id, t.decided_by]) as id from public.internal_tickets t where private.can_see_internal_ticket(t)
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

revoke all on function public.staff_create_ticket(jsonb) from public, anon;
revoke all on function public.internal_ticket_people() from public, anon;
grant execute on function public.internal_ticket_people() to authenticated;
revoke all on function public.staff_ticket_reply(uuid, text) from public, anon;
revoke all on function public.admin_ticket_update(uuid, text, uuid, text) from public, anon;
revoke all on function public.admin_decide_ticket(uuid, boolean, text) from public, anon;
revoke all on function public.staff_ticket_seen(uuid) from public, anon;
revoke all on function public.internal_ticket_counts() from public, anon;
grant execute on function public.staff_create_ticket(jsonb) to authenticated;
grant execute on function public.staff_ticket_reply(uuid, text) to authenticated;
grant execute on function public.admin_ticket_update(uuid, text, uuid, text) to authenticated;
grant execute on function public.admin_decide_ticket(uuid, boolean, text) to authenticated;
grant execute on function public.staff_ticket_seen(uuid) to authenticated;
grant execute on function public.internal_ticket_counts() to authenticated;

-- Internal tickets go to the security & admin group.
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
    when p_event in ('support_ticket', 'support_reply', 'support_rating', 'support_test') then 'support'
    else 'orders'
  end
$$;
