-- 0174: HR portal (hr.abiye.site) — employees of Abiye (staff only; couriers and shop users stay in their own sections).
--   * public.employees: the HR record of each employee (name, photo, title, level, department = staff team, manager,
--     type, start / end date, working hours, LinkedIn, about, status). Linked to the sign-in account once Engineering
--     created it (onboarding ticket).
--   * Status: onboarding (before the start date) → active → on_leave (maternity, sick …) → active, or terminated.
--     Access (the sign-in account) is blocked from the leave / last-day date and given back when a leave ends
--     (hourly job + at once when the date is today). A Super Admin's access is never blocked by HR.
--   * Onboarding, offboarding, leave and return create an Engineering ticket from a template the Super Admin edits
--     (public.hr_ticket_templates: title + checklist with {placeholders}).
--   * public.employee_events: the history of each employee.
-- Writes only through the functions below (hr.manage; templates: Super Admin).

create or replace function private.hr_today() returns date
language sql stable set search_path = '' as $$ select (now() at time zone 'Europe/Warsaw')::date $$;

create sequence if not exists public.employee_number_seq start 1;

create table if not exists public.employees (
  id                 uuid primary key default gen_random_uuid(),
  employee_no        text not null unique default ('EMP-' || lpad(nextval('public.employee_number_seq')::text, 4, '0')),
  profile_id         uuid unique references public.profiles (id) on delete set null,
  full_name          text not null check (char_length(btrim(full_name)) between 2 and 120),
  work_email         text check (work_email is null or (char_length(work_email) <= 200 and work_email ~* '^[^@\s]+@[^@\s]+\.[a-z]{2,}$')),
  personal_email     text check (personal_email is null or (char_length(personal_email) <= 200 and personal_email ~* '^[^@\s]+@[^@\s]+\.[a-z]{2,}$')),
  phone              text check (phone is null or phone ~ '^\+[0-9]{8,15}$'),
  photo_path         text check (photo_path is null or photo_path ~ '^employees/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$'),
  job_title          text not null check (char_length(btrim(job_title)) between 2 and 120),
  level              text check (level in ('L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7', 'L8')),
  team_id            bigint references public.staff_teams (id) on delete set null,
  manager_id         uuid references public.employees (id) on delete set null check (manager_id is distinct from id),
  employment_type    text not null default 'permanent' check (employment_type in ('permanent', 'temporary', 'contract', 'intern')),
  start_date         date not null,
  end_date           date check (end_date is null or end_date >= start_date),
  work_schedule      text check (char_length(work_schedule) <= 120),
  weekly_hours       numeric(4, 1) check (weekly_hours is null or weekly_hours between 0 and 80),
  location           text check (char_length(location) <= 120),
  linkedin_url       text check (linkedin_url is null or (char_length(linkedin_url) <= 300 and linkedin_url ~ '^https://([a-z]{2,3}\.)?linkedin\.com/[A-Za-z0-9/_%.-]+$')),
  about              text check (char_length(about) <= 2000),
  status             text not null default 'onboarding' check (status in ('onboarding', 'active', 'on_leave', 'terminated')),
  leave_kind         text check (leave_kind in ('maternity', 'paternity', 'sick', 'annual', 'unpaid', 'other')),
  leave_from         date,
  leave_until        date check (leave_until is null or leave_from is null or leave_until >= leave_from),
  termination_kind   text check (termination_kind in ('resignation', 'dismissal', 'end_of_contract', 'other')),
  termination_date   date,
  termination_reason text check (char_length(termination_reason) <= 1000),
  access_blocked     boolean not null default false,  -- the sign-in account was switched off by HR (given back after a leave)
  created_at         timestamptz not null default now(),
  created_by         uuid references public.profiles (id) on delete set null,
  updated_at         timestamptz not null default now(),
  updated_by         uuid references public.profiles (id) on delete set null,
  check (status <> 'on_leave' or (leave_kind is not null and leave_from is not null)),
  check (status <> 'terminated' or (termination_kind is not null and termination_date is not null)),
  check (employment_type not in ('temporary', 'contract') or end_date is not null)
);
create index if not exists employees_team_idx on public.employees (team_id);
create index if not exists employees_manager_idx on public.employees (manager_id);
alter table public.employees enable row level security;
revoke all on public.employees from anon, authenticated;
grant select on public.employees to authenticated;
drop policy if exists employees_hr_read on public.employees;
create policy employees_hr_read on public.employees for select to authenticated using ((select private.has_permission('hr.manage')));

create table if not exists public.employee_events (
  id          bigint generated always as identity primary key,
  employee_id uuid not null references public.employees (id) on delete cascade,
  kind        text not null check (kind in ('onboarded', 'added', 'updated', 'linked', 'started', 'leave', 'returned', 'terminated',
                                             'termination_cancelled', 'access_removed', 'access_restored', 'photo')),
  note        text check (char_length(note) <= 1000),
  ticket_id   uuid references public.internal_tickets (id) on delete set null,
  created_at  timestamptz not null default now(),
  created_by  uuid references public.profiles (id) on delete set null
);
create index if not exists employee_events_employee_idx on public.employee_events (employee_id, created_at desc);
alter table public.employee_events enable row level security;
revoke all on public.employee_events from anon, authenticated;
grant select on public.employee_events to authenticated;
drop policy if exists employee_events_hr_read on public.employee_events;
create policy employee_events_hr_read on public.employee_events for select to authenticated using ((select private.has_permission('hr.manage')));

-- Ticket templates (Super Admin). {placeholders}: name, employee_no, user_id, job_title, department, manager, level, type,
-- start_date, end_date, last_day, reason, leave_kind, leave_from, leave_until, work_email, phone, location.
create table if not exists public.hr_ticket_templates (
  key        text primary key check (key in ('onboarding', 'offboarding', 'leave', 'return')),
  title      text not null check (char_length(btrim(title)) between 3 and 120),
  body       text not null check (char_length(btrim(body)) between 3 and 3500),
  priority   text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  is_active  boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
alter table public.hr_ticket_templates enable row level security;
revoke all on public.hr_ticket_templates from anon, authenticated;
grant select on public.hr_ticket_templates to authenticated;
drop policy if exists hr_ticket_templates_read on public.hr_ticket_templates;
create policy hr_ticket_templates_read on public.hr_ticket_templates for select to authenticated
  using ((select private.has_permission('hr.manage')) or coalesce((select private.current_role_key()), '') = 'super_admin');

insert into public.hr_ticket_templates (key, title, body, priority) values
  ('onboarding', 'Onboarding: {name} starts {start_date}',
   E'New employee {name} ({employee_no}) starts on {start_date} as {job_title} ({level}) in {department}. Manager: {manager}. Type: {type}, until {end_date}.\n\nPlease prepare before the start date:\n- Create the sign-in account ({work_email}) and choose the permission set\n- Laptop / phone and accessories\n- Email and tools\n- Two-step login set up on the first day\n\nWhen the account exists, HR links it to the employee in the HR portal.', 'normal'),
  ('offboarding', 'Offboarding: {name} — last day {last_day}',
   E'{name} ({employee_no}, User ID {user_id}), {job_title} in {department}, leaves Abiye. Last day: {last_day} ({reason}). Manager: {manager}.\n\nThe sign-in account is switched off automatically on {last_day}. Please also:\n- Collect the laptop / phone and accessories\n- Remove access to email and other tools\n- Move their open work to {manager}', 'high'),
  ('leave', 'Leave: {name} — {leave_kind} from {leave_from}',
   E'{name} ({employee_no}, User ID {user_id}), {job_title} in {department}, is on {leave_kind} leave from {leave_from} until {leave_until}. Manager: {manager}.\n\nThe sign-in account is switched off automatically on {leave_from} and switched on again when the leave ends. Please pause access to other tools for this time.', 'normal'),
  ('return', 'Return: {name} is back from leave',
   E'{name} ({employee_no}, User ID {user_id}) is back from {leave_kind} leave. The sign-in account is on again. Please give back access to the other tools.', 'normal')
on conflict (key) do nothing;

-- Internal ticket categories for these tickets.
alter table public.internal_tickets drop constraint if exists internal_tickets_category_check;
alter table public.internal_tickets add constraint internal_tickets_category_check check (category in
  ('bug', 'feature', 'device', 'account', 'data', 'permission', 'purchase', 'discount', 'refund', 'leave', 'expense', 'other', 'onboarding', 'offboarding'));

-- Values for the {placeholders} of one employee.
create or replace function private.hr_vars(e public.employees, p_extra jsonb default '{}'::jsonb)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'name', e.full_name, 'employee_no', e.employee_no,
    'user_id', coalesce(private.member_of(e.profile_id), 'no account yet'),
    'job_title', e.job_title, 'department', coalesce((select t.name from public.staff_teams t where t.id = e.team_id), '—'),
    'manager', coalesce((select m.full_name from public.employees m where m.id = e.manager_id), '—'),
    'level', coalesce(e.level, '—'),
    'type', case e.employment_type when 'permanent' then 'Permanent' when 'temporary' then 'Temporary' when 'contract' then 'Contract' else 'Intern' end,
    'start_date', to_char(e.start_date, 'DD.MM.YYYY'), 'end_date', coalesce(to_char(e.end_date, 'DD.MM.YYYY'), 'no end date'),
    'last_day', coalesce(to_char(e.termination_date, 'DD.MM.YYYY'), '—'),
    'reason', coalesce(replace(e.termination_kind, '_', ' '), '—'),
    'leave_kind', coalesce(e.leave_kind, '—'), 'leave_from', coalesce(to_char(e.leave_from, 'DD.MM.YYYY'), '—'),
    'leave_until', coalesce(to_char(e.leave_until, 'DD.MM.YYYY'), 'not set'),
    'work_email', coalesce(e.work_email, '—'), 'phone', coalesce(e.phone, '—'), 'location', coalesce(e.location, '—')) || coalesce(p_extra, '{}'::jsonb)
$$;

create or replace function private.hr_fill(p_text text, p_vars jsonb)
returns text
language plpgsql immutable set search_path = '' as $$
declare
  v text := p_text;
  k text;
begin
  for k in select jsonb_object_keys(p_vars) loop
    v := replace(v, '{' || k || '}', coalesce(p_vars ->> k, ''));
  end loop;
  return v;
end;
$$;

-- Engineering ticket from an HR template (null when the template is switched off).
create or replace function private.hr_ticket(e public.employees, p_key text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  tpl public.hr_ticket_templates;
  v_vars jsonb := private.hr_vars(e);
  v_by uuid := coalesce((select auth.uid()), e.updated_by, e.created_by,
                        (select p.id from public.profiles p join public.admin_roles r on r.id = p.role_id
                          where r.key = 'super_admin' and p.removed_at is null order by p.created_at limit 1));
  t public.internal_tickets;
begin
  select * into tpl from public.hr_ticket_templates where key = p_key and is_active;
  if not found or v_by is null then return null; end if;
  insert into public.internal_tickets (kind, category, title, body, priority, status, requester_id, last_activity_by, for_profile_id, fields)
  values ('engineering', case when p_key in ('onboarding', 'return') then 'onboarding' else 'offboarding' end,
          left(private.hr_fill(tpl.title, v_vars), 120), left(private.hr_fill(tpl.body, v_vars), 4000), tpl.priority, 'open',
          v_by, v_by, coalesce(e.profile_id, v_by),
          jsonb_strip_nulls(jsonb_build_object('Employee', e.full_name, 'Employee no.', e.employee_no, 'User ID', v_vars ->> 'user_id',
            'Job title', e.job_title, 'Department', v_vars ->> 'department', 'Manager', v_vars ->> 'manager', 'Level', v_vars ->> 'level',
            'Type', v_vars ->> 'type', 'Start date', v_vars ->> 'start_date', 'End date', v_vars ->> 'end_date',
            'Last day', case when p_key = 'offboarding' then v_vars ->> 'last_day' end,
            'Leave', case when p_key in ('leave', 'return') then (v_vars ->> 'leave_kind') || ' ' || (v_vars ->> 'leave_from') || ' – ' || (v_vars ->> 'leave_until') end)))
  returning * into t;
  perform private.audit('internal_ticket_created', 'internal_ticket', t.id::text, null, null,
    jsonb_build_object('number', t.number, 'kind', t.kind, 'category', t.category, 'priority', t.priority, 'hr', p_key, 'employee', e.employee_no));
  perform private.internal_ticket_event(t, 'created', jsonb_build_object('hr', p_key));
  return t.id;
end;
$$;

create or replace function private.hr_event(p_employee uuid, p_kind text, p_note text default null, p_ticket uuid default null)
returns void language sql security definer set search_path = '' as $$
  insert into public.employee_events (employee_id, kind, note, ticket_id, created_by) values (p_employee, p_kind, left(p_note, 1000), p_ticket, (select auth.uid()))
$$;

-- Dates reached: start, end of a leave, access on / off. Called after every change and every hour.
create or replace function private.hr_sync(p_employee uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  e public.employees;
  v_today date := private.hr_today();
  v_block boolean;
  v_super boolean;
begin
  select * into e from public.employees where id = p_employee for update;
  if not found then return; end if;
  if e.status = 'onboarding' and e.start_date <= v_today then
    update public.employees set status = 'active', updated_at = now() where id = e.id returning * into e;
    perform private.hr_event(e.id, 'started', 'First day');
  end if;
  if e.status = 'on_leave' and e.leave_until is not null and e.leave_until < v_today then
    update public.employees set status = 'active', updated_at = now() where id = e.id returning * into e;
    perform private.hr_event(e.id, 'returned', 'Leave ended on ' || to_char(e.leave_until, 'DD.MM.YYYY'), private.hr_ticket(e, 'return'));
  end if;
  v_block := (e.status = 'terminated' and e.termination_date <= v_today) or (e.status = 'on_leave' and e.leave_from <= v_today);
  if e.profile_id is null then return; end if;
  v_super := exists (select 1 from public.profiles p join public.admin_roles r on r.id = p.role_id where p.id = e.profile_id and r.key = 'super_admin');
  if v_block and not e.access_blocked and not v_super then
    update public.profiles set is_active = false where id = e.profile_id;
    delete from auth.sessions where user_id = e.profile_id;
    update public.employees set access_blocked = true where id = e.id;
    perform private.hr_event(e.id, 'access_removed', case when e.status = 'terminated' then 'Last day reached' else 'Leave started' end);
    perform private.audit('hr_access_removed', 'employee', e.id::text, null, null, jsonb_build_object('employee', e.employee_no, 'status', e.status));
  elsif not v_block and e.access_blocked then
    update public.profiles set is_active = true where id = e.profile_id and removed_at is null;
    update public.employees set access_blocked = false where id = e.id;
    perform private.hr_event(e.id, 'access_restored', null);
    perform private.audit('hr_access_restored', 'employee', e.id::text, null, null, jsonb_build_object('employee', e.employee_no));
  end if;
end;
$$;

create or replace function private.hr_sync_all()
returns void language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in select id from public.employees
            where (status = 'onboarding' and start_date <= private.hr_today())
               or status in ('on_leave', 'terminated') or access_blocked loop
    perform private.hr_sync(r.id);
  end loop;
end;
$$;

-- Add (onboarding, or someone already working here) or edit an employee.
create or replace function public.hr_save_employee(p jsonb)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_existing boolean := coalesce((p ->> 'existing')::boolean, false);
  v_team bigint := nullif(p ->> 'team_id', '')::bigint;
  v_manager uuid := nullif(p ->> 'manager_id', '')::uuid;
  v_type text := coalesce(nullif(p ->> 'employment_type', ''), 'permanent');
  v_start date := nullif(p ->> 'start_date', '')::date;
  v_end date := nullif(p ->> 'end_date', '')::date;
  v_link uuid := nullif(p ->> 'profile_id', '')::uuid;
  e public.employees;
begin
  perform private.require_permission('hr.manage');
  if char_length(btrim(coalesce(p ->> 'full_name', ''))) not between 2 and 120 then perform private.app_error('invalid_request', 'name'); end if;
  if char_length(btrim(coalesce(p ->> 'job_title', ''))) not between 2 and 120 then perform private.app_error('invalid_request', 'job title'); end if;
  if v_start is null then perform private.app_error('invalid_request', 'start date'); end if;
  if v_type in ('temporary', 'contract') and v_end is null then perform private.app_error('invalid_request', 'end date'); end if;
  if v_end is not null and v_end < v_start then perform private.app_error('invalid_request', 'end date'); end if;
  if v_team is not null and not exists (select 1 from public.staff_teams where id = v_team) then perform private.app_error('invalid_request', 'department'); end if;
  if v_manager is not null and (v_manager = v_id or not exists (select 1 from public.employees where id = v_manager and status <> 'terminated')) then
    perform private.app_error('invalid_request', 'manager');
  end if;
  if v_id is null then
    if v_link is not null then perform private.hr_check_account(v_link, null); end if;
    insert into public.employees (full_name, work_email, personal_email, phone, job_title, level, team_id, manager_id, employment_type,
                                  start_date, end_date, work_schedule, weekly_hours, location, linkedin_url, about, status, profile_id, created_by, updated_by)
    values (btrim(p ->> 'full_name'), nullif(lower(btrim(p ->> 'work_email')), ''), nullif(lower(btrim(p ->> 'personal_email')), ''), nullif(btrim(p ->> 'phone'), ''),
            btrim(p ->> 'job_title'), nullif(p ->> 'level', ''), v_team, v_manager, v_type, v_start, v_end,
            nullif(btrim(p ->> 'work_schedule'), ''), nullif(p ->> 'weekly_hours', '')::numeric, nullif(btrim(p ->> 'location'), ''),
            nullif(btrim(p ->> 'linkedin_url'), ''), nullif(btrim(p ->> 'about'), ''),
            case when v_existing or v_start <= private.hr_today() then 'active' else 'onboarding' end, v_link, (select auth.uid()), (select auth.uid()))
    returning * into e;
    if v_existing then
      perform private.hr_event(e.id, 'added', 'Added to the HR portal (already working here)');
    else
      perform private.hr_event(e.id, 'onboarded', 'Onboarding started — starts ' || to_char(e.start_date, 'DD.MM.YYYY'), private.hr_ticket(e, 'onboarding'));
    end if;
    perform private.audit('employee_added', 'employee', e.id::text, null, null, jsonb_build_object('employee', e.employee_no, 'onboarding', not v_existing));
  else
    update public.employees set
      full_name = btrim(p ->> 'full_name'), work_email = nullif(lower(btrim(p ->> 'work_email')), ''), personal_email = nullif(lower(btrim(p ->> 'personal_email')), ''),
      phone = nullif(btrim(p ->> 'phone'), ''), job_title = btrim(p ->> 'job_title'), level = nullif(p ->> 'level', ''), team_id = v_team, manager_id = v_manager,
      employment_type = v_type, start_date = v_start, end_date = v_end, work_schedule = nullif(btrim(p ->> 'work_schedule'), ''),
      weekly_hours = nullif(p ->> 'weekly_hours', '')::numeric, location = nullif(btrim(p ->> 'location'), ''),
      linkedin_url = nullif(btrim(p ->> 'linkedin_url'), ''), about = nullif(btrim(p ->> 'about'), ''),
      status = case when status = 'onboarding' and v_start <= private.hr_today() then 'active' else status end,
      updated_at = now(), updated_by = (select auth.uid())
     where id = v_id returning * into e;
    if not found then perform private.app_error('not_found'); end if;
    perform private.hr_event(e.id, 'updated', null);
    perform private.audit('employee_updated', 'employee', e.id::text, null, null, jsonb_build_object('employee', e.employee_no));
  end if;
  perform private.hr_sync(e.id);
  return e.id;
end;
$$;

-- A sign-in account HR may link: a staff account (not a courier / shop user), not linked to another employee.
create or replace function private.hr_check_account(p_profile uuid, p_employee uuid)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.profiles p join public.admin_roles r on r.id = p.role_id
                  where p.id = p_profile and p.removed_at is null and r.key not in ('courier', 'partner')) then
    perform private.app_error('user_not_found');
  end if;
  if exists (select 1 from public.employees where profile_id = p_profile and id is distinct from p_employee) then
    perform private.app_error('invalid_request', 'account already linked');
  end if;
end;
$$;

create or replace function public.hr_link_account(p_employee uuid, p_profile uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare e public.employees;
begin
  perform private.require_permission('hr.manage');
  select * into e from public.employees where id = p_employee;
  if not found then perform private.app_error('not_found'); end if;
  if p_profile is not null then perform private.hr_check_account(p_profile, p_employee); end if;
  if e.access_blocked and e.profile_id is not null then
    update public.profiles set is_active = true where id = e.profile_id and removed_at is null;  -- give the old account back before unlinking
  end if;
  update public.employees set profile_id = p_profile, access_blocked = false, updated_at = now(), updated_by = (select auth.uid()) where id = p_employee;
  perform private.hr_event(p_employee, 'linked', case when p_profile is null then 'Sign-in account unlinked' else 'Sign-in account linked: User ID ' || coalesce(private.member_of(p_profile), '') end);
  perform private.audit('employee_account_linked', 'employee', p_employee::text, null, null, jsonb_build_object('employee', e.employee_no, 'user_id', private.member_of(p_profile)));
  perform private.hr_sync(p_employee);
end;
$$;

-- Leave, return, termination (and cancelling a termination that has not happened yet).
create or replace function public.hr_change_status(p_employee uuid, p jsonb)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_action text := p ->> 'action';
  v_from date := nullif(p ->> 'from', '')::date;
  v_until date := nullif(p ->> 'until', '')::date;
  v_kind text := nullif(p ->> 'kind', '');
  v_note text := nullif(btrim(coalesce(p ->> 'note', '')), '');
  v_today date := private.hr_today();
  v_ticket uuid;
  e public.employees;
begin
  perform private.require_permission('hr.manage');
  select * into e from public.employees where id = p_employee for update;
  if not found then perform private.app_error('not_found'); end if;
  if char_length(coalesce(v_note, '')) > 1000 then perform private.app_error('invalid_request', 'note'); end if;
  if v_action = 'leave' then
    if e.status not in ('active', 'onboarding') then perform private.app_error('invalid_request', 'status'); end if;
    if v_kind not in ('maternity', 'paternity', 'sick', 'annual', 'unpaid', 'other') or v_from is null or (v_until is not null and v_until < v_from) then
      perform private.app_error('invalid_request', 'leave');
    end if;
    update public.employees set status = 'on_leave', leave_kind = v_kind, leave_from = v_from, leave_until = v_until,
           updated_at = now(), updated_by = (select auth.uid()) where id = e.id returning * into e;
    v_ticket := private.hr_ticket(e, 'leave');
    perform private.hr_event(e.id, 'leave', initcap(v_kind) || ' leave ' || to_char(v_from, 'DD.MM.YYYY') || ' – ' || coalesce(to_char(v_until, 'DD.MM.YYYY'), 'open')
                             || coalesce(': ' || v_note, ''), v_ticket);
  elsif v_action = 'return' then
    if e.status <> 'on_leave' then perform private.app_error('invalid_request', 'status'); end if;
    update public.employees set status = 'active', leave_until = greatest(leave_from, least(coalesce(leave_until, v_today - 1), v_today - 1)),
           updated_at = now(), updated_by = (select auth.uid()) where id = e.id returning * into e;
    v_ticket := private.hr_ticket(e, 'return');
    perform private.hr_event(e.id, 'returned', coalesce(v_note, 'Back from leave'), v_ticket);
  elsif v_action = 'terminate' then
    if e.status = 'terminated' then perform private.app_error('invalid_request', 'status'); end if;
    if v_kind not in ('resignation', 'dismissal', 'end_of_contract', 'other') or v_from is null then perform private.app_error('invalid_request', 'termination'); end if;
    update public.employees set status = 'terminated', termination_kind = v_kind, termination_date = v_from, termination_reason = v_note,
           updated_at = now(), updated_by = (select auth.uid()) where id = e.id returning * into e;
    v_ticket := private.hr_ticket(e, 'offboarding');
    perform private.hr_event(e.id, 'terminated', 'Last day ' || to_char(v_from, 'DD.MM.YYYY') || ' (' || replace(v_kind, '_', ' ') || ')' || coalesce(': ' || v_note, ''), v_ticket);
  elsif v_action = 'cancel_termination' then
    if e.status <> 'terminated' or e.termination_date <= v_today then perform private.app_error('invalid_request', 'status'); end if;
    update public.employees set status = case when start_date > v_today then 'onboarding' else 'active' end,
           termination_kind = null, termination_date = null, termination_reason = null,
           updated_at = now(), updated_by = (select auth.uid()) where id = e.id returning * into e;
    perform private.hr_event(e.id, 'termination_cancelled', v_note);
  else
    perform private.app_error('invalid_request', 'action');
  end if;
  perform private.audit('employee_status_changed', 'employee', e.id::text, null, null, jsonb_build_object('employee', e.employee_no, 'action', v_action, 'status', e.status));
  perform private.hr_sync(e.id);
  return v_ticket;
end;
$$;

create or replace function public.hr_set_photo(p_employee uuid, p_path text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_permission('hr.manage');
  if p_path is not null and p_path !~ ('^employees/' || p_employee::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$') then perform private.app_error('invalid_request', 'photo'); end if;
  update public.employees set photo_path = p_path, updated_at = now(), updated_by = (select auth.uid()) where id = p_employee;
  if not found then perform private.app_error('not_found'); end if;
  perform private.hr_event(p_employee, 'photo', case when p_path is null then 'Photo removed' else 'New photo' end);
end;
$$;

-- Super Admin: the onboarding / offboarding / leave / return ticket templates.
create or replace function public.admin_save_hr_ticket_template(p_key text, p_title text, p_body text, p_priority text, p_active boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(private.current_role_key(), '') <> 'super_admin' then perform private.app_error('forbidden'); end if;
  if p_key not in ('onboarding', 'offboarding', 'leave', 'return') or char_length(btrim(coalesce(p_title, ''))) not between 3 and 120
     or char_length(btrim(coalesce(p_body, ''))) not between 3 and 3500 or p_priority not in ('low', 'normal', 'high', 'urgent') then
    perform private.app_error('invalid_request');
  end if;
  update public.hr_ticket_templates set title = btrim(p_title), body = btrim(p_body), priority = p_priority, is_active = coalesce(p_active, true),
         updated_at = now(), updated_by = (select auth.uid()) where key = p_key;
  perform private.audit('hr_ticket_template_saved', 'hr_ticket_template', p_key, null, null, jsonb_build_object('active', p_active));
end;
$$;

revoke all on function private.hr_today() from public;
revoke all on function private.hr_vars(public.employees, jsonb) from public;
revoke all on function private.hr_fill(text, jsonb) from public;
revoke all on function private.hr_ticket(public.employees, text) from public;
revoke all on function private.hr_event(uuid, text, text, uuid) from public;
revoke all on function private.hr_sync(uuid) from public;
revoke all on function private.hr_sync_all() from public;
revoke all on function private.hr_check_account(uuid, uuid) from public;
revoke all on function public.hr_save_employee(jsonb) from public, anon;
revoke all on function public.hr_link_account(uuid, uuid) from public, anon;
revoke all on function public.hr_change_status(uuid, jsonb) from public, anon;
revoke all on function public.hr_set_photo(uuid, text) from public, anon;
revoke all on function public.admin_save_hr_ticket_template(text, text, text, text, boolean) from public, anon;
grant execute on function public.hr_save_employee(jsonb) to authenticated;
grant execute on function public.hr_link_account(uuid, uuid) to authenticated;
grant execute on function public.hr_change_status(uuid, jsonb) to authenticated;
grant execute on function public.hr_set_photo(uuid, text) to authenticated;
grant execute on function public.admin_save_hr_ticket_template(text, text, text, text, boolean) to authenticated;

-- Employee photos: private bucket; the HR portal shows them through short signed links.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('employee-photos', 'employee-photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Everyone already on the staff (not couriers / shop users) becomes an employee once.
insert into public.employees (profile_id, full_name, job_title, team_id, start_date, end_date, status, termination_kind, termination_date, phone, created_at)
select p.id, p.full_name, coalesce(nullif(btrim(h.job_title), ''), r.name), p.team_id,
       coalesce(h.start_date, (p.created_at at time zone 'Europe/Warsaw')::date),
       null,
       case when h.end_date is not null and h.end_date <= private.hr_today() then 'terminated' else 'active' end,
       case when h.end_date is not null and h.end_date <= private.hr_today() then 'other' end,
       case when h.end_date is not null and h.end_date <= private.hr_today() then h.end_date end,
       case when p.phone ~ '^\+[0-9]{8,15}$' then p.phone end, now()
  from public.profiles p
  join public.admin_roles r on r.id = p.role_id
  left join public.staff_hr h on h.profile_id = p.id
 where p.removed_at is null and r.key not in ('courier', 'partner')
   and char_length(btrim(p.full_name)) >= 2
   and not exists (select 1 from public.employees e where e.profile_id = p.id);
update public.employees e set manager_id = m.id
  from public.profiles p join public.employees m on m.profile_id = p.manager_id
 where e.profile_id = p.id and e.manager_id is null and m.id <> e.id;

-- Every hour: starts, ends of leave, last days → access on / off.
do $$
begin
  if to_regclass('cron.job') is null then return; end if;  -- pg_cron not installed (test databases)
  if exists (select 1 from cron.job where jobname = 'abiye-hr-sync') then perform cron.unschedule('abiye-hr-sync'); end if;
  perform cron.schedule('abiye-hr-sync', '7 * * * *', 'select private.hr_sync_all()');
end;
$$;
