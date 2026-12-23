-- =============================================================================
-- 0177 SERVICE PORTAL (service.abiye.site) — ServiceNow-style records
--   * Every ticket has a typed code: INC- (incident), REQ- (request), CHG- (change).
--     Incidents and changes are raised by staff only (internal_tickets). Customer,
--     courier and shop tickets (support_tickets) are requests: REQ-. Old numbers
--     (IT-…, T-…) stay searchable in legacy_number.
--   * Resolving or closing a ticket as staff needs a resolution code and notes
--     (service_resolve). Callers closing their own ticket and automatic closing
--     get closed_by_caller / closed_automatically.
--   * Incidents: affected service, impact × urgency → priority, assignment group.
--   * Changes (service_changes): type (standard / normal / emergency), risk,
--     plan, back-out plan, test plan, window, and the flow
--     new → assess → authorize (approval: changes.approve) → scheduled → implement → review → closed.
--   * Resolution target (SLA) per priority: P1 4 h, P2 8 h, P3 3 days, P4 5 days.
--   * service_list / service_requester / service_record: one list of both kinds,
--     and a requester card that identifies who asked.
--   * Signing in at the service portal's own address does not sign the admin
--     portal out (portal sessions, like the HR portal).
-- =============================================================================

-- ---- Codes ------------------------------------------------------------------
create sequence if not exists public.service_inc_seq start 1001;
create sequence if not exists public.service_req_seq start 1001;
create sequence if not exists public.service_chg_seq start 1001;
revoke all on sequence public.service_inc_seq, public.service_req_seq, public.service_chg_seq from public, anon, authenticated;

create or replace function private.service_code(p_type text)
returns text
language sql
volatile
security definer
set search_path = ''
as $$
  select case p_type
    when 'incident' then 'INC-' || lpad(nextval('public.service_inc_seq')::text, 6, '0')
    when 'change' then 'CHG-' || lpad(nextval('public.service_chg_seq')::text, 6, '0')
    else 'REQ-' || lpad(nextval('public.service_req_seq')::text, 6, '0') end
$$;
revoke all on function private.service_code(text) from public, anon, authenticated;

-- ---- Columns ------------------------------------------------------------------
alter table public.internal_tickets
  add column if not exists record_type text not null default 'request',
  add column if not exists legacy_number text,
  add column if not exists urgency text,
  add column if not exists affected_service text,
  add column if not exists assignment_group bigint references public.staff_teams(id) on delete set null,
  add column if not exists resolution_code text,
  add column if not exists resolution_notes text,
  add column if not exists resolved_by uuid references public.profiles(id) on delete set null,
  add column if not exists resolved_at timestamptz,
  add column if not exists related_number text;
alter table public.support_tickets
  add column if not exists record_type text not null default 'request',
  add column if not exists legacy_number text,
  add column if not exists resolution_code text,
  add column if not exists resolution_notes text,
  add column if not exists resolved_by uuid references public.profiles(id) on delete set null,
  add column if not exists related_number text;

do $$
declare
  v_codes text := $c$('solved_permanently','solved_workaround','information_provided','request_fulfilled','not_reproducible','duplicate','no_action_needed','cancelled','closed_by_caller','closed_automatically','request_approved','request_rejected','successful','successful_with_issues','unsuccessful')$c$;
  v_services text := $s$('website','customer_app','courier_app','business_app','admin_portal','hr_portal','service_portal','payments','delivery','notifications','infrastructure','other')$s$;
begin
  if not exists (select 1 from pg_constraint where conname = 'internal_tickets_record_type_check') then
    alter table public.internal_tickets add constraint internal_tickets_record_type_check check (record_type in ('incident', 'request', 'change'));
    alter table public.internal_tickets add constraint internal_tickets_record_kind_check check (record_type = 'request' or kind = 'engineering');
    alter table public.internal_tickets add constraint internal_tickets_urgency_check check (urgency is null or urgency in ('high', 'medium', 'low'));
    execute 'alter table public.internal_tickets add constraint internal_tickets_service_check check (affected_service is null or affected_service in ' || v_services || ')';
    execute 'alter table public.internal_tickets add constraint internal_tickets_resolution_check check (resolution_code is null or resolution_code in ' || v_codes || ')';
    alter table public.internal_tickets add constraint internal_tickets_resolution_notes_check check (resolution_notes is null or char_length(resolution_notes) <= 4000);
    alter table public.support_tickets add constraint support_tickets_record_type_check check (record_type = 'request');
    execute 'alter table public.support_tickets add constraint support_tickets_resolution_check check (resolution_code is null or resolution_code in ' || v_codes || ')';
    alter table public.support_tickets add constraint support_tickets_resolution_notes_check check (resolution_notes is null or char_length(resolution_notes) <= 4000);
  end if;
end $$;

-- Existing tickets: engineering bugs / data / devices are incidents, everything else requests. New codes, old numbers kept.
do $$
declare r record;
begin
  if not exists (select 1 from public.internal_tickets where legacy_number is not null)
     and not exists (select 1 from public.support_tickets where legacy_number is not null) then
    update public.internal_tickets set record_type = 'incident' where kind = 'engineering' and category in ('bug', 'data', 'device');
    for r in select id, record_type from public.internal_tickets order by created_at, id loop
      update public.internal_tickets set legacy_number = number, number = private.service_code(r.record_type) where id = r.id;
    end loop;
    for r in select id from public.support_tickets order by created_at, id loop
      update public.support_tickets set legacy_number = ticket_number, ticket_number = private.service_code('request') where id = r.id;
    end loop;
  end if;
end $$;
create index if not exists internal_tickets_legacy_number_idx on public.internal_tickets (legacy_number);
create index if not exists support_tickets_legacy_number_idx on public.support_tickets (legacy_number);
create index if not exists internal_tickets_record_type_idx on public.internal_tickets (record_type, status);

-- New tickets get their code when they are created (the type may be passed in for the creating transaction).
alter table public.internal_tickets alter column number drop default;
alter table public.support_tickets alter column ticket_number drop default;

create or replace function private.service_number()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_table_name = 'internal_tickets' then
    new.record_type := coalesce(nullif(current_setting('abiye.record_type', true), ''), new.record_type, 'request');
    new.number := private.service_code(new.record_type);
  else
    new.record_type := 'request';
    new.ticket_number := private.service_code('request');
  end if;
  return new;
end;
$$;
drop trigger if exists internal_tickets_service_number on public.internal_tickets;
create trigger internal_tickets_service_number before insert on public.internal_tickets for each row execute function private.service_number();
drop trigger if exists support_tickets_service_number on public.support_tickets;
create trigger support_tickets_service_number before insert on public.support_tickets for each row execute function private.service_number();

-- ---- Resolution: code + notes are mandatory when staff resolve or close --------------------------------------
create or replace function private.service_resolution_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_requester uuid := case when tg_table_name = 'internal_tickets' then (to_jsonb(new) ->> 'requester_id')::uuid else (to_jsonb(new) ->> 'user_id')::uuid end;
  v_done_new boolean := new.status in ('resolved', 'closed');
  v_done_old boolean := old.status in ('resolved', 'closed');
begin
  if v_done_new and not v_done_old then
    if new.resolution_code is null then
      if tg_table_name = 'support_tickets' and (to_jsonb(new) ->> 'request_status') in ('approved', 'rejected')
         and (to_jsonb(new) ->> 'request_status') is distinct from (to_jsonb(old) ->> 'request_status') then
        new.resolution_code := 'request_' || (to_jsonb(new) ->> 'request_status');
        new.resolution_notes := coalesce(new.resolution_notes, 'Request ' || (to_jsonb(new) ->> 'request_status') || '.');
      elsif v_uid is null or coalesce(current_setting('role', true), 'none') <> 'authenticated' then
        -- Scheduled jobs and the server itself (not a signed-in person's request).
        new.resolution_code := 'closed_automatically';
      elsif v_uid = v_requester then
        new.resolution_code := 'closed_by_caller';
      else
        perform private.app_error('invalid_request', 'resolution_required');
      end if;
    end if;
    new.resolved_by := coalesce(new.resolved_by, (select pr.id from public.profiles pr where pr.id = v_uid));
    if tg_table_name = 'internal_tickets' then new.resolved_at := coalesce(new.resolved_at, now()); end if;
  elsif v_done_old and not v_done_new then
    new.resolution_code := null;
    new.resolution_notes := null;
    new.resolved_by := null;
    if tg_table_name = 'internal_tickets' then new.resolved_at := null; end if;
  end if;
  return new;
end;
$$;
drop trigger if exists internal_tickets_resolution on public.internal_tickets;
create trigger internal_tickets_resolution before update of status on public.internal_tickets for each row execute function private.service_resolution_guard();
drop trigger if exists support_tickets_resolution on public.support_tickets;
create trigger support_tickets_resolution before update of status on public.support_tickets for each row execute function private.service_resolution_guard();

-- ---- Changes --------------------------------------------------------------------
create table if not exists public.service_changes (
  ticket_id uuid primary key references public.internal_tickets(id) on delete cascade,
  change_type text not null check (change_type in ('standard', 'normal', 'emergency')),
  risk text not null check (risk in ('low', 'moderate', 'high')),
  phase text not null default 'assess' check (phase in ('assess', 'authorize', 'scheduled', 'implement', 'review', 'closed', 'cancelled')),
  planned_start timestamptz not null,
  planned_end timestamptz not null,
  implementation_plan text not null check (char_length(implementation_plan) between 10 and 4000),
  backout_plan text not null check (char_length(backout_plan) between 10 and 4000),
  test_plan text not null check (char_length(test_plan) between 10 and 4000),
  approved_by uuid references public.profiles(id) on delete set null,
  approved_at timestamptz,
  approval_note text check (approval_note is null or char_length(approval_note) <= 1000),
  updated_at timestamptz not null default now(),
  check (planned_end > planned_start)
);
alter table public.service_changes enable row level security;
revoke all on public.service_changes from anon, authenticated;
grant select on public.service_changes to authenticated;
drop policy if exists service_changes_read on public.service_changes;
create policy service_changes_read on public.service_changes for select to authenticated
  using (exists (select 1 from public.internal_tickets t where t.id = ticket_id and private.can_see_internal_ticket(t)));

insert into public.admin_permissions (key, description, audience)
values ('changes.approve', 'Service portal: approve (authorize) change requests', 'staff')
on conflict (key) do nothing;
insert into public.role_permissions (role_id, permission_key, access)
select r.id, 'changes.approve', 'edit' from public.admin_roles r where r.key = 'super_admin'
on conflict do nothing;

-- ---- Helpers --------------------------------------------------------------------
-- Priority 1–4 from impact × urgency (incidents and changes).
create or replace function private.service_priority(p_impact text, p_urgency text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select least(4, greatest(1, (case p_impact when 'critical' then 1 when 'high' then 2 else 3 end)
                            + (case p_urgency when 'high' then 1 when 'medium' then 2 else 3 end) - 1))
$$;
-- Internal tickets keep priority as text.
create or replace function private.service_priority_text(p integer)
returns text language sql immutable set search_path = '' as $$
  select case p when 1 then 'urgent' when 2 then 'high' when 3 then 'normal' else 'low' end $$;
create or replace function private.service_priority_num(p text)
returns integer language sql immutable set search_path = '' as $$
  select case p when 'urgent' then 1 when 'high' then 2 when 'normal' then 3 else 4 end $$;
-- Resolution target by priority.
create or replace function private.service_due(p_priority integer, p_created timestamptz)
returns timestamptz language sql immutable set search_path = '' as $$
  select p_created + case p_priority when 1 then interval '4 hours' when 2 then interval '8 hours' when 3 then interval '3 days' else interval '5 days' end $$;

create or replace function private.service_state(p_status text)
returns text language sql immutable set search_path = '' as $$
  select case p_status when 'open' then 'new' when 'pending' then 'awaiting_approval' when 'waiting' then 'on_hold'
    when 'waiting_customer' then 'on_hold' else p_status end $$;

-- ---- One list of both kinds ------------------------------------------------------------------
create or replace function public.service_list(p_type text default null, p_state text default 'active', p_scope text default 'all',
                                               p_search text default null, p_limit integer default 300)
returns table (source text, id uuid, number text, legacy_number text, record_type text, title text, requester text, requester_kind text,
               priority integer, state text, status text, group_name text, assignee text, assignee_id uuid,
               created_at timestamptz, updated_at timestamptz, due_at timestamptz, breached boolean, phase text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_q text := nullif(lower(btrim(coalesce(p_search, ''))), '');
begin
  if not private.is_admin() then perform private.app_error('forbidden'); end if;
  if p_type is not null and p_type not in ('incident', 'request', 'change') then perform private.app_error('invalid_request', 'type'); end if;
  if p_state not in ('active', 'resolved', 'all') or p_scope not in ('all', 'mine', 'unassigned', 'opened_by_me') then
    perform private.app_error('invalid_request', 'filter');
  end if;
  return query
  select * from (
    select 'internal'::text, t.id, t.number, t.legacy_number, t.record_type, t.title,
           coalesce(private.actor_name(t.requester_id), 'Staff'), 'staff'::text,
           private.service_priority_num(t.priority), private.service_state(t.status), t.status,
           g.name, private.actor_name(t.assignee_id), t.assignee_id,
           t.created_at, t.last_activity_at,
           private.service_due(private.service_priority_num(t.priority), t.created_at),
           t.status not in ('resolved', 'closed', 'approved', 'rejected') and now() > private.service_due(private.service_priority_num(t.priority), t.created_at),
           c.phase
      from public.internal_tickets t
      left join public.staff_teams g on g.id = t.assignment_group
      left join public.service_changes c on c.ticket_id = t.id
     where private.can_see_internal_ticket(t)
       and (p_type is null or t.record_type = p_type)
       and (p_state = 'all' or (p_state = 'active') = (t.status not in ('resolved', 'closed', 'approved', 'rejected')))
       and (p_scope = 'all' or (p_scope = 'mine' and t.assignee_id = v_uid) or (p_scope = 'unassigned' and t.assignee_id is null and t.kind = 'engineering')
            or (p_scope = 'opened_by_me' and t.requester_id = v_uid))
       and (v_q is null or lower(t.number) like v_q || '%' or lower(coalesce(t.legacy_number, '')) like v_q || '%' or lower(t.title) like '%' || v_q || '%')
    union all
    select 'customer'::text, s.id, s.ticket_number, s.legacy_number, 'request'::text, s.subject,
           coalesce((select a.full_name from public.customer_accounts a where a.id = s.user_id), (select p.full_name from public.profiles p where p.id = s.user_id), s.visitor_name, 'Abiye'),
           s.source, s.priority::integer, private.service_state(s.status), s.status,
           private.queue_name(s.level), private.actor_name(s.assigned_to), s.assigned_to,
           s.created_at, s.updated_at, private.service_due(s.priority, s.created_at),
           s.status not in ('resolved', 'closed') and now() > private.service_due(s.priority, s.created_at),
           null::text
      from public.support_tickets s
     where private.ticket_readable(s.level)
       and (p_type is null or p_type = 'request')
       and (p_state = 'all' or (p_state = 'active') = (s.status not in ('resolved', 'closed')))
       and (p_scope = 'all' or (p_scope = 'mine' and s.assigned_to = v_uid) or (p_scope = 'unassigned' and s.assigned_to is null))
       and p_scope <> 'opened_by_me'
       and (v_q is null or lower(s.ticket_number) like v_q || '%' or lower(coalesce(s.legacy_number, '')) like v_q || '%' or lower(s.subject) like '%' || v_q || '%')
  ) x
  order by 13 asc, 15 desc
  limit least(greatest(coalesce(p_limit, 300), 1), 1000);
end;
$$;
revoke all on function public.service_list(text, text, text, text, integer) from public, anon;
grant execute on function public.service_list(text, text, text, text, integer) to authenticated;

-- Code (or old number) → where the record lives.
create or replace function public.service_find(p_number text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_n text := upper(btrim(coalesce(p_number, '')));
  t public.internal_tickets;
  s public.support_tickets;
begin
  if not private.is_admin() then perform private.app_error('forbidden'); end if;
  select * into t from public.internal_tickets where number = v_n or legacy_number = v_n limit 1;
  if t.id is not null and private.can_see_internal_ticket(t) then return jsonb_build_object('source', 'internal', 'id', t.id, 'number', t.number); end if;
  select * into s from public.support_tickets where ticket_number = v_n or legacy_number = v_n limit 1;
  if s.id is not null and private.ticket_readable(s.level) then return jsonb_build_object('source', 'customer', 'id', s.id, 'number', s.ticket_number); end if;
  return null;
end;
$$;
revoke all on function public.service_find(text) from public, anon;
grant execute on function public.service_find(text) to authenticated;

-- ---- Requester card: who asked, how to reach them, their history -------------------------------------------
create or replace function public.service_requester(p_source text, p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  t public.internal_tickets;
  s public.support_tickets;
  v_user uuid;
  v_kind text;
  v_emp public.employees;
begin
  if not private.is_admin() then perform private.app_error('forbidden'); end if;
  if p_source = 'internal' then
    select * into t from public.internal_tickets where id = p_id;
    if t.id is null or not private.can_see_internal_ticket(t) then perform private.app_error('not_found'); end if;
    v_user := t.requester_id; v_kind := 'staff';
  elsif p_source = 'customer' then
    select * into s from public.support_tickets where id = p_id;
    if s.id is null or not private.ticket_readable(s.level) then perform private.app_error('not_found'); end if;
    v_user := s.user_id; v_kind := s.source;
    if s.source in ('visitor', 'system') then
      return jsonb_build_object('kind', s.source, 'name', coalesce(s.visitor_name, 'Abiye (automatic)'), 'contact', s.visitor_contact,
        'open', 0, 'total', 0, 'recent', '[]'::jsonb);
    end if;
  else
    perform private.app_error('invalid_request', 'source');
  end if;
  select * into v_emp from public.employees e where e.profile_id = v_user;
  return jsonb_strip_nulls(jsonb_build_object(
    'kind', v_kind,
    'user', v_user,
    'name', coalesce((select a.full_name from public.customer_accounts a where a.id = v_user and v_kind = 'customer'), (select p.full_name from public.profiles p where p.id = v_user)),
    'member_id', private.member_of(v_user),
    'email', (select u.email::text from auth.users u where u.id = v_user),
    'phone', coalesce((select p.phone from public.profiles p where p.id = v_user), (select a.phone from public.customer_accounts a where a.id = v_user)),
    'since', (select u.created_at from auth.users u where u.id = v_user),
    'role', (select r.name from public.profiles p join public.admin_roles r on r.id = p.role_id where p.id = v_user),
    'title', v_emp.job_title,
    'department', (select g.name from public.staff_teams g where g.id = v_emp.team_id),
    'manager', (select private.actor_name(p.manager_id) from public.profiles p where p.id = v_user),
    'location', v_emp.location,
    'employee_no', v_emp.employee_no,
    'shop', (select sh.name from public.partner_staff ps join public.partner_shops sh on sh.id = ps.shop_id where ps.profile_id = v_user order by ps.is_owner desc limit 1),
    'orders', case when v_kind = 'customer' then (select count(*) from public.orders o where o.user_id = v_user) end,
    'last_order', case when v_kind = 'customer' then (select max(o.created_at) from public.orders o where o.user_id = v_user) end,
    'open', (select count(*) from public.support_tickets x where x.user_id = v_user and x.status not in ('resolved', 'closed'))
          + (select count(*) from public.internal_tickets x where x.requester_id = v_user and x.status not in ('resolved', 'closed', 'approved', 'rejected')),
    'total', (select count(*) from public.support_tickets x where x.user_id = v_user) + (select count(*) from public.internal_tickets x where x.requester_id = v_user),
    'recent', coalesce((select jsonb_agg(r order by r ->> 'at' desc) from (
        select jsonb_build_object('number', x.ticket_number, 'title', x.subject, 'status', x.status, 'at', x.created_at) r
          from public.support_tickets x where x.user_id = v_user and x.id is distinct from p_id
        union all
        select jsonb_build_object('number', x.number, 'title', x.title, 'status', x.status, 'at', x.created_at)
          from public.internal_tickets x where x.requester_id = v_user and x.id is distinct from p_id
        order by 1 desc limit 5) q), '[]'::jsonb)
  ));
end;
$$;
revoke all on function public.service_requester(text, uuid) from public, anon;
grant execute on function public.service_requester(text, uuid) to authenticated;

-- ---- Create: incident / request / change (staff) ------------------------------------------------------------
create or replace function public.service_create(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_type text := coalesce(p ->> 'type', 'request');
  v_service text := nullif(p ->> 'affected_service', '');
  v_impact text := coalesce(nullif(p ->> 'impact', ''), 'other');
  v_urgency text := nullif(p ->> 'urgency', '');
  v_group bigint := nullif(p ->> 'group', '')::bigint;
  v_related text := nullif(upper(btrim(coalesce(p ->> 'related', ''))), '');
  v_req jsonb := p;
  v_id uuid;
  v_prio integer;
  t public.internal_tickets;
  v_start timestamptz;
  v_end timestamptz;
begin
  if v_type not in ('incident', 'request', 'change') then perform private.app_error('invalid_request', 'type'); end if;
  if v_group is not null and not exists (select 1 from public.staff_teams where id = v_group) then perform private.app_error('invalid_request', 'group'); end if;
  if v_type in ('incident', 'change') then
    if v_service is null or v_impact not in ('critical', 'high', 'other', 'info') or coalesce(v_urgency, '') not in ('high', 'medium', 'low') then
      perform private.app_error('invalid_request', 'service, impact and urgency are required');
    end if;
    v_prio := private.service_priority(v_impact, v_urgency);
    v_req := p || jsonb_build_object('kind', 'engineering', 'priority', private.service_priority_text(v_prio),
                                     'category', coalesce(nullif(p ->> 'category', ''), case when v_type = 'change' then 'feature' else 'bug' end));
  end if;
  if v_type = 'change' then
    v_start := (p ->> 'planned_start')::timestamptz;
    v_end := (p ->> 'planned_end')::timestamptz;
    if coalesce(p ->> 'change_type', '') not in ('standard', 'normal', 'emergency') or coalesce(p ->> 'risk', '') not in ('low', 'moderate', 'high')
       or v_start is null or v_end is null or v_end <= v_start
       or char_length(btrim(coalesce(p ->> 'implementation_plan', ''))) < 10 or char_length(btrim(coalesce(p ->> 'backout_plan', ''))) < 10
       or char_length(btrim(coalesce(p ->> 'test_plan', ''))) < 10 then
      perform private.app_error('invalid_request', 'change type, risk, window and the three plans are required');
    end if;
  end if;
  perform set_config('abiye.record_type', v_type, true);
  v_id := public.staff_create_ticket(v_req);
  perform set_config('abiye.record_type', '', true);
  update public.internal_tickets
     set affected_service = v_service,
         impact = case when v_type = 'request' then impact else v_impact end,
         urgency = v_urgency,
         assignment_group = v_group,
         related_number = v_related
   where id = v_id returning * into t;
  if v_type = 'change' then
    insert into public.service_changes (ticket_id, change_type, risk, phase, planned_start, planned_end, implementation_plan, backout_plan, test_plan)
    values (v_id, p ->> 'change_type', p ->> 'risk', 'assess', v_start, v_end,
            btrim(p ->> 'implementation_plan'), btrim(p ->> 'backout_plan'), btrim(p ->> 'test_plan'));
  end if;
  return jsonb_build_object('id', t.id, 'number', t.number, 'type', t.record_type);
end;
$$;
revoke all on function public.service_create(jsonb) from public, anon;
grant execute on function public.service_create(jsonb) to authenticated;

-- Incident raised from a customer / courier / shop request (linked both ways).
create or replace function public.service_raise_incident(p_ticket uuid, p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.support_tickets;
  v_res jsonb;
begin
  select * into s from public.support_tickets where id = p_ticket for update;
  if s.id is null or not private.ticket_writable(s.level) then perform private.app_error('not_found'); end if;
  v_res := public.service_create(p || jsonb_build_object('type', 'incident', 'related', s.ticket_number));
  update public.support_tickets set related_number = v_res ->> 'number' where id = s.id;
  insert into public.support_ticket_messages (ticket_id, author_id, from_staff, internal, body)
  values (s.id, (select auth.uid()), true, true, 'Incident ' || (v_res ->> 'number') || ' raised for this request.');
  return v_res;
end;
$$;
revoke all on function public.service_raise_incident(uuid, jsonb) from public, anon;
grant execute on function public.service_raise_incident(uuid, jsonb) to authenticated;

-- ---- Update an internal record: group, assignee, service, impact, urgency ------------------------------------
create or replace function public.service_update(p_ticket uuid, p jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.internal_tickets;
  v_group bigint := nullif(p ->> 'group', '')::bigint;
  v_impact text;
  v_urgency text;
begin
  perform private.require_permission('internal_tickets.engineering');
  select * into t from public.internal_tickets where id = p_ticket for update;
  if t.id is null or t.kind <> 'engineering' then perform private.app_error('not_found'); end if;
  if t.status in ('resolved', 'closed') then perform private.app_error('invalid_transition', 'resolved'); end if;
  if v_group is not null and not exists (select 1 from public.staff_teams where id = v_group) then perform private.app_error('invalid_request', 'group'); end if;
  v_impact := coalesce(nullif(p ->> 'impact', ''), t.impact);
  v_urgency := coalesce(nullif(p ->> 'urgency', ''), t.urgency);
  if v_impact not in ('critical', 'high', 'other', 'info') or (v_urgency is not null and v_urgency not in ('high', 'medium', 'low'))
     or (nullif(p ->> 'affected_service', '') is not null and (p ->> 'affected_service') not in
         ('website','customer_app','courier_app','business_app','admin_portal','hr_portal','service_portal','payments','delivery','notifications','infrastructure','other')) then
    perform private.app_error('invalid_request');
  end if;
  update public.internal_tickets
     set assignment_group = case when p ? 'group' then v_group else assignment_group end,
         affected_service = coalesce(nullif(p ->> 'affected_service', ''), affected_service),
         impact = v_impact, urgency = v_urgency,
         priority = case when t.record_type <> 'request' and v_urgency is not null then private.service_priority_text(private.service_priority(v_impact, v_urgency)) else priority end,
         last_activity_at = clock_timestamp(), last_activity_by = (select auth.uid())
   where id = t.id;
  insert into public.internal_ticket_messages (ticket_id, author_id, body, is_system)
  values (t.id, (select auth.uid()), 'Updated: ' || (select string_agg(k, ', ') from jsonb_object_keys(p) k), true);
end;
$$;
revoke all on function public.service_update(uuid, jsonb) from public, anon;
grant execute on function public.service_update(uuid, jsonb) to authenticated;

-- ---- Resolve / close with a resolution code and notes (both kinds) ---------------------------------------------
create or replace function public.service_resolve(p_source text, p_id uuid, p_status text, p_code text, p_notes text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_notes text := btrim(coalesce(p_notes, ''));
  t public.internal_tickets;
  v_change public.service_changes;
begin
  if p_status not in ('resolved', 'closed') then perform private.app_error('invalid_request', 'status'); end if;
  if char_length(v_notes) < 10 or char_length(v_notes) > 4000 then perform private.app_error('invalid_request', 'resolution_notes'); end if;
  if p_source = 'internal' then
    select * into t from public.internal_tickets where id = p_id;
    if t.id is null then perform private.app_error('not_found'); end if;
    select * into v_change from public.service_changes where ticket_id = t.id;
    if t.record_type = 'change' then
      if p_code not in ('successful', 'successful_with_issues', 'unsuccessful', 'cancelled') then perform private.app_error('invalid_request', 'resolution_code'); end if;
      if p_code <> 'cancelled' and v_change.phase <> 'review' then perform private.app_error('invalid_transition', 'review first'); end if;
    elsif p_code not in ('solved_permanently', 'solved_workaround', 'information_provided', 'request_fulfilled', 'not_reproducible', 'duplicate', 'no_action_needed', 'cancelled') then
      perform private.app_error('invalid_request', 'resolution_code');
    end if;
    update public.internal_tickets set resolution_code = p_code, resolution_notes = v_notes where id = t.id;
    perform public.admin_ticket_update(t.id, p_status, null, 'Resolution: ' || replace(p_code, '_', ' ') || ' — ' || v_notes);
    if t.record_type = 'change' then
      update public.service_changes set phase = case when p_code = 'cancelled' then 'cancelled' else 'closed' end, updated_at = now() where ticket_id = t.id;
    end if;
  elsif p_source = 'customer' then
    if p_code not in ('solved_permanently', 'solved_workaround', 'information_provided', 'request_fulfilled', 'not_reproducible', 'duplicate', 'no_action_needed', 'cancelled') then
      perform private.app_error('invalid_request', 'resolution_code');
    end if;
    update public.support_tickets set resolution_code = p_code, resolution_notes = v_notes where id = p_id;
    if not found then perform private.app_error('not_found'); end if;
    -- The notes go to the requester as the answer.
    perform public.admin_update_ticket(p_id, p_status, null, false, v_notes, false, null);
  else
    perform private.app_error('invalid_request', 'source');
  end if;
end;
$$;
revoke all on function public.service_resolve(text, uuid, text, text, text) from public, anon;
grant execute on function public.service_resolve(text, uuid, text, text, text) to authenticated;

-- ---- Change flow --------------------------------------------------------------------
create or replace function public.service_change_move(p_ticket uuid, p_phase text, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  t public.internal_tickets;
  c public.service_changes;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_ok boolean;
begin
  select * into t from public.internal_tickets where id = p_ticket for update;
  select * into c from public.service_changes where ticket_id = p_ticket for update;
  if t.id is null or c.ticket_id is null or not private.can_see_internal_ticket(t) then perform private.app_error('not_found'); end if;
  if p_phase in ('scheduled', 'assess') and c.phase = 'authorize' then
    -- Approve (→ scheduled) or reject (→ assess) at the approval step: approvers only, never the person who raised it.
    if not private.has_permission('changes.approve') then perform private.app_error('forbidden', 'changes.approve'); end if;
    if t.requester_id = v_uid then perform private.app_error('invalid_request', 'not your own change'); end if;
    if p_phase = 'assess' and coalesce(char_length(v_note), 0) < 3 then perform private.app_error('invalid_request', 'note'); end if;
    update public.service_changes set phase = p_phase, approved_by = case when p_phase = 'scheduled' then v_uid end,
           approved_at = case when p_phase = 'scheduled' then now() end, approval_note = v_note, updated_at = now() where ticket_id = c.ticket_id;
  else
    if not private.has_permission('internal_tickets.engineering') then perform private.app_error('forbidden', 'internal_tickets.engineering'); end if;
    v_ok := (c.phase, p_phase) in (('assess', 'authorize'), ('scheduled', 'implement'), ('implement', 'review'))
         or (c.phase = 'assess' and p_phase = 'scheduled' and c.change_type = 'standard'); -- standard changes are pre-approved
    if not v_ok then perform private.app_error('invalid_transition', c.phase || ' → ' || p_phase); end if;
    update public.service_changes set phase = p_phase, updated_at = now() where ticket_id = c.ticket_id;
    if p_phase = 'implement' and t.status = 'open' then
      update public.internal_tickets set status = 'in_progress', assignee_id = coalesce(assignee_id, v_uid) where id = t.id;
    end if;
  end if;
  update public.internal_tickets set last_activity_at = clock_timestamp(), last_activity_by = v_uid where id = t.id;
  insert into public.internal_ticket_messages (ticket_id, author_id, body, is_system)
  values (t.id, v_uid, 'Change: ' || c.phase || ' → ' || p_phase || coalesce(' — ' || v_note, ''), true);
  perform private.audit('change_phase', 'internal_ticket', t.id::text, jsonb_build_object('phase', c.phase), jsonb_build_object('phase', p_phase),
    jsonb_build_object('number', t.number));
end;
$$;
revoke all on function public.service_change_move(uuid, text, text) from public, anon;
grant execute on function public.service_change_move(uuid, text, text) to authenticated;

-- ---- Portal sessions: signing in at the service portal does not end admin sessions ---------------------------
create table if not exists private.portal_sessions (
  session_id uuid primary key references auth.sessions(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  portal text not null check (portal in ('service')),
  created_at timestamptz not null default now()
);
alter table private.portal_sessions enable row level security;
revoke all on private.portal_sessions from public, anon, authenticated;

create or replace function public.mark_portal_session(p_session uuid, p_user uuid, p_portal text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_portal not in ('service') or not exists (select 1 from auth.sessions s where s.id = p_session and s.user_id = p_user) then return false; end if;
  insert into private.portal_sessions (session_id, profile_id, portal) values (p_session, p_user, p_portal) on conflict (session_id) do nothing;
  return true;
end;
$$;
revoke all on function public.mark_portal_session(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.mark_portal_session(uuid, uuid, text) to service_role;

create or replace function private.session_kind(p_session uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case when exists (select 1 from private.hr_sessions h where h.session_id = p_session) then 'hr'
              else coalesce((select ps.portal from private.portal_sessions ps where ps.session_id = p_session), 'main') end
$$;
revoke all on function private.session_kind(uuid) from public, anon;

create or replace function public.end_my_other_sessions()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_sid uuid := nullif(auth.jwt() ->> 'session_id', '')::uuid;
  v_kind text;
  v_n integer;
begin
  if v_uid is null or v_sid is null or not private.session_alive() then return 0; end if;
  v_kind := private.session_kind(v_sid);
  delete from auth.sessions s where s.user_id = v_uid and s.id <> v_sid and private.session_kind(s.id) = v_kind;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke all on function public.end_my_other_sessions() from public, anon;
grant execute on function public.end_my_other_sessions() to authenticated;

-- Change approvers (changes.approve) read change records, so they can review the plans before approving.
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
    or (p_ticket.record_type = 'change' and private.has_permission('changes.approve'))
    or coalesce(private.current_role_key(), '') = 'super_admin')
$$;
