-- 0184: employees sign in with their work email; the admin "Staff" section becomes "All employees" (account controls only).
--   * The sign-in email of a staff account IS the work email of its HR record: whenever the sign-in email changes,
--     employees.work_email follows (trigger on auth.users). HR cannot change the work email of a linked employee;
--     only a Super Admin changes a sign-in email (admin_staff_email_check → sign-in service → admin_staff_email_changed),
--     e.g. to the work email HR entered (All employees shows where the two differ).
--   * New staff accounts may use any email domain (the work domain), with a one-time pass issued by staff.manage.
--     Customer sign-ups stay limited to the allowed domains (Gmail).
--   * A new staff account whose email equals the work email of an unlinked HR record is linked to it at once;
--     otherwise an HR record is started for it (so HR details and documents of everyone are in the HR portal).
--   * Lock / unlock a staff member's sign-in from All employees (staff.manage; uses the 3-wrong-passwords lock).
--   * HR (hr.manage) now owns departments, team membership, names, date of birth and sex (moved from the Staff page).

-- ---------------------------------------------------------------- new staff accounts: any domain, with a pass
create table if not exists private.staff_email_passes (
  email      text primary key check (email = lower(email)),
  expires_at timestamptz not null default now() + interval '5 minutes'
);
revoke all on private.staff_email_passes from public, anon, authenticated;

create or replace function private.valid_work_email(p_email text)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(char_length(p_email) <= 200 and p_email ~* '^[^@\s]+@[^@\s]+\.[a-z]{2,}$' and not private.is_phone_login(p_email), false)
$$;
revoke all on function private.valid_work_email(text) from public, anon, authenticated;

-- staff.manage, right before the server creates the account (Admin → All employees → Add account).
create or replace function public.admin_staff_email_pass(p_email text)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_email text := lower(btrim(coalesce(p_email, '')));
begin
  perform private.require_permission('staff.manage');
  if not private.valid_work_email(v_email) then perform private.app_error('invalid_request', 'email'); end if;
  if exists (select 1 from auth.users where lower(email) = v_email) then perform private.app_error('email_taken'); end if;
  delete from private.staff_email_passes where expires_at < now();
  insert into private.staff_email_passes (email) values (v_email)
  on conflict (email) do update set expires_at = now() + interval '5 minutes';
end;
$$;
revoke all on function public.admin_staff_email_pass(text) from public, anon;
grant execute on function public.admin_staff_email_pass(text) to authenticated;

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
  -- A staff account created from All employees (one-time pass).
  delete from private.staff_email_passes where email = lower(new.email) and expires_at >= now();
  if found then return new; end if;
  if not private.signup_domain_allowed(new.email) then
    raise exception using errcode = 'P0001', message = 'email_domain_not_allowed';
  end if;
  return new;
end;
$$;

-- An HR record started automatically for a new account (HR completes it, or links the account to the right record).
alter table public.employees add column if not exists auto_started boolean not null default false;

-- ---------------------------------------------------------------- Super Admin changes a sign-in email
-- Checked first (who may, which account, is the email free); the server then changes it in the sign-in service.
create or replace function public.admin_staff_email_check(p_user uuid, p_email text)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_old text;
begin
  perform private.require_permission('staff.manage');
  if private.current_role_key() is distinct from 'super_admin' then perform private.app_error('forbidden', 'super admin'); end if;
  if private.account_kind(p_user) is distinct from 'staff' then perform private.app_error('user_not_found'); end if;
  select lower(email) into v_old from auth.users where id = p_user;
  if v_old is null then perform private.app_error('user_not_found'); end if;
  if not private.valid_work_email(v_email) then perform private.app_error('invalid_request', 'email'); end if;
  if v_email = v_old then perform private.app_error('invalid_request', 'same email'); end if;
  if exists (select 1 from auth.users where lower(email) = v_email and id <> p_user)
     or exists (select 1 from public.employees where work_email = v_email and profile_id is distinct from p_user) then
    perform private.app_error('email_taken');
  end if;
  return v_old;
end;
$$;
revoke all on function public.admin_staff_email_check(uuid, text) from public, anon;
grant execute on function public.admin_staff_email_check(uuid, text) to authenticated;

-- After the change: recorded in the Activity log (the work email already followed, see the trigger below).
create or replace function public.admin_staff_email_changed(p_user uuid, p_old text)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_new text;
begin
  perform private.require_permission('staff.manage');
  if private.current_role_key() is distinct from 'super_admin' then perform private.app_error('forbidden', 'super admin'); end if;
  select lower(email) into v_new from auth.users where id = p_user;
  if v_new is null or v_new = lower(coalesce(p_old, '')) then perform private.app_error('invalid_request', 'not changed'); end if;
  -- An old lock belongs to the old email; the new one starts clean.
  delete from public.login_lockouts where email = lower(p_old) and user_id = p_user;
  perform private.audit('staff_email_changed', 'profile', p_user::text, jsonb_build_object('email', lower(p_old)), jsonb_build_object('email', v_new),
    jsonb_build_object('user_id', private.member_of(p_user)));
end;
$$;
revoke all on function public.admin_staff_email_changed(uuid, text) from public, anon;
grant execute on function public.admin_staff_email_changed(uuid, text) to authenticated;

-- The work email follows the sign-in email (however it was changed).
create or replace function private.work_email_follow()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.email is distinct from old.email and new.email is not null and not private.is_phone_login(new.email) then
    update public.employees set work_email = lower(new.email), updated_at = now()
     where profile_id = new.id and work_email is distinct from lower(new.email);
    if found then
      insert into public.employee_events (employee_id, kind, note)
      select id, 'updated', 'Work email (sign-in) changed to ' || lower(new.email) from public.employees where profile_id = new.id;
    end if;
  end if;
  return null;
end;
$$;
drop trigger if exists work_email_follow on auth.users;
create trigger work_email_follow after update of email on auth.users for each row execute function private.work_email_follow();

-- HR cannot change the work email of a linked employee: only a sign-in email change (Super Admin) moves it.
-- (A work email that differs from the sign-in email is shown on All employees; the Super Admin makes it the sign-in email.)
create or replace function private.employee_work_email_lock()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.profile_id is not null and new.profile_id is not distinct from old.profile_id
     and new.work_email is distinct from old.work_email
     and new.work_email is distinct from (select lower(email) from auth.users where id = new.profile_id) then
    new.work_email := old.work_email;
  end if;
  return new;
end;
$$;
drop trigger if exists employees_work_email_lock on public.employees;
create trigger employees_work_email_lock before update of work_email on public.employees
  for each row execute function private.employee_work_email_lock();

-- A new staff account with the work email of an HR record that has no account yet: linked at once.
create or replace function private.employee_auto_link()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_email text;
  v_emp uuid;
begin
  if private.account_kind(new.id) is distinct from 'staff' then return null; end if;
  if exists (select 1 from public.employees where profile_id = new.id) then return null; end if;
  select lower(email) into v_email from auth.users where id = new.id;
  select id into v_emp from public.employees where profile_id is null and work_email = v_email and status <> 'terminated'
   order by created_at limit 1;
  if v_emp is null then
    -- No HR record yet: one is started (HR completes it), so everyone with an account is in the HR portal.
    insert into public.employees (profile_id, full_name, work_email, job_title, team_id, start_date, status, auto_started, created_by, updated_by)
    values (new.id, case when char_length(btrim(new.full_name)) >= 2 then btrim(new.full_name) else 'New employee' end,
            case when private.valid_work_email(v_email) then v_email end,
            coalesce((select r.name from public.admin_roles r where r.id = new.role_id), 'Employee'), new.team_id,
            private.hr_today(), 'active', true, (select auth.uid()), (select auth.uid()))
    returning id into v_emp;
    perform private.hr_event(v_emp, 'added', 'Added with the new sign-in account (User ID ' || coalesce(private.member_of(new.id), '') || ')');
    return null;
  end if;
  update public.employees set profile_id = new.id, updated_at = now() where id = v_emp;
  perform private.hr_event(v_emp, 'linked', 'Sign-in account linked (same work email): User ID ' || coalesce(private.member_of(new.id), ''));
  perform private.hr_sync(v_emp);
  return null;
end;
$$;
drop trigger if exists profiles_employee_auto_link on public.profiles;
create trigger profiles_employee_auto_link after insert on public.profiles for each row execute function private.employee_auto_link();

-- Linking an account to an HR record: an automatically started record of that account that HR never worked on
-- (no HR changes, nobody reports to it) is replaced by the record HR links.
create or replace function private.employee_replaceable(p_employee uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.employees e where e.id = p_employee and e.auto_started)
     and not exists (select 1 from public.employee_events v where v.employee_id = p_employee and v.created_by is not null and v.kind <> 'added')
     and not exists (select 1 from public.employees m where m.manager_id = p_employee)
$$;
revoke all on function private.employee_replaceable(uuid) from public, anon, authenticated;

create or replace function public.hr_link_account(p_employee uuid, p_profile uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare e public.employees;
begin
  perform private.require_permission('hr.manage');
  select * into e from public.employees where id = p_employee;
  if not found then perform private.app_error('not_found'); end if;
  if p_profile is not null then
    delete from public.employees x where x.profile_id = p_profile and x.id <> p_employee and private.employee_replaceable(x.id);
    perform private.hr_check_account(p_profile, p_employee);
  end if;
  if e.access_blocked and e.profile_id is not null then
    update public.profiles set is_active = true where id = e.profile_id and removed_at is null;  -- give the old account back before unlinking
  end if;
  update public.employees set profile_id = p_profile, access_blocked = false, auto_started = false, updated_at = now(), updated_by = (select auth.uid()) where id = p_employee;
  perform private.hr_event(p_employee, 'linked', case when p_profile is null then 'Sign-in account unlinked' else 'Sign-in account linked: User ID ' || coalesce(private.member_of(p_profile), '') end);
  perform private.audit('employee_account_linked', 'employee', p_employee::text, null, null, jsonb_build_object('employee', e.employee_no, 'user_id', private.member_of(p_profile)));
  perform private.hr_sync(p_employee);
end;
$$;

-- ---------------------------------------------------------------- lock / unlock a staff member's sign-in
create or replace function public.admin_staff_locks()
returns table (user_id uuid, locked_at timestamptz, last_where text)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_permission('staff.manage');
  return query
    select u.id, l.locked_at, l.last_where
      from public.login_lockouts l join auth.users u on lower(u.email) = l.email
      join public.profiles p on p.id = u.id
     where l.locked_at is not null and private.account_kind(u.id) = 'staff';
end;
$$;
revoke all on function public.admin_staff_locks() from public, anon;
grant execute on function public.admin_staff_locks() to authenticated;

create or replace function public.admin_lock_staff(p_user uuid, p_lock boolean)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_email text;
begin
  perform private.require_permission('staff.manage');
  if p_user = (select auth.uid()) then perform private.app_error('cannot_modify_self'); end if;
  if private.account_kind(p_user) is distinct from 'staff' then perform private.app_error('user_not_found'); end if;
  if exists (select 1 from public.profiles p join public.admin_roles r on r.id = p.role_id where p.id = p_user and r.key = 'super_admin')
     and private.current_role_key() is distinct from 'super_admin' then
    perform private.app_error('forbidden', 'super admin');
  end if;
  select lower(email) into v_email from auth.users where id = p_user;
  if v_email is null then perform private.app_error('user_not_found'); end if;
  if p_lock then
    insert into public.login_lockouts as l (email, user_id, failures, last_failed_at, locked_at, last_where)
    values (v_email, p_user, 3, now(), now(), 'staff')
    on conflict (email) do update set user_id = p_user, locked_at = coalesce(l.locked_at, now()), last_where = 'staff';
    delete from auth.sessions where user_id = p_user;   -- signed out everywhere
    perform private.audit('account_locked', 'account', p_user::text, null, null, jsonb_build_object('user_id', private.member_of(p_user)));
  else
    delete from public.login_lockouts where email = v_email and locked_at is not null;
    if not found then perform private.app_error('not_found'); end if;
    perform private.audit('account_unlocked', 'account', p_user::text, null, null, jsonb_build_object('user_id', private.member_of(p_user), 'how', 'staff'));
  end if;
end;
$$;
revoke all on function public.admin_lock_staff(uuid, boolean) from public, anon;
grant execute on function public.admin_lock_staff(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------- HR owns departments, names and personal details
create or replace function private.require_staff_or_hr()
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if private.has_permission('hr.manage') then
    if private.screen_locked() then perform private.app_error('screen_locked'); end if;
    return;
  end if;
  perform private.require_permission('staff.manage');
end;
$$;
revoke all on function private.require_staff_or_hr() from public, anon, authenticated;

create or replace function public.admin_save_team(p_id bigint, p_name text, p_description text default null)
returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_desc text := nullif(btrim(coalesce(p_description, '')), '');
  v_before public.staff_teams;
  v_id bigint;
begin
  perform private.require_staff_or_hr();
  if char_length(v_name) not between 2 and 60 or char_length(coalesce(v_desc, '')) > 300 then perform private.app_error('invalid_request'); end if;
  if exists (select 1 from public.staff_teams where lower(name) = lower(v_name) and id is distinct from p_id) then
    perform private.app_error('invalid_request', 'name taken');
  end if;
  if p_id is null then
    insert into public.staff_teams (name, description, sort_order)
    values (v_name, v_desc, coalesce((select max(sort_order) from public.staff_teams), 0) + 10) returning id into v_id;
    perform private.audit('team_created', 'staff_team', v_id::text, null, jsonb_build_object('name', v_name));
  else
    select * into v_before from public.staff_teams where id = p_id for update;
    if not found then perform private.app_error('not_found'); end if;
    if v_before.key in ('courier', 'shops') then perform private.app_error('invalid_request', 'built-in team'); end if;
    update public.staff_teams set name = v_name, description = v_desc where id = p_id;
    v_id := p_id;
    perform private.audit('team_updated', 'staff_team', v_id::text, jsonb_build_object('name', v_before.name), jsonb_build_object('name', v_name));
  end if;
  return v_id;
end;
$$;

create or replace function public.admin_delete_team(p_id bigint)
returns void
language plpgsql security definer set search_path = '' as $$
declare t public.staff_teams;
begin
  perform private.require_staff_or_hr();
  select * into t from public.staff_teams where id = p_id for update;
  if not found then perform private.app_error('not_found'); end if;
  if t.is_builtin then perform private.app_error('invalid_request', 'built-in team'); end if;
  delete from public.staff_teams where id = p_id;   -- its people keep their access, without a team
  perform private.audit('team_deleted', 'staff_team', p_id::text, jsonb_build_object('name', t.name), null);
end;
$$;

-- The HR record's name and department are the account's (one way: HR → account).
create or replace function private.employee_account_push()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.profile_id is null then return null; end if;
  update public.profiles set full_name = new.full_name
   where id = new.profile_id and full_name is distinct from new.full_name;
  update public.profiles set team_id = new.team_id
   where id = new.profile_id and team_id is distinct from new.team_id and new.team_id is not null;
  return null;
end;
$$;
drop trigger if exists employees_account_push on public.employees;
create trigger employees_account_push after insert or update of full_name, team_id, profile_id on public.employees
  for each row execute function private.employee_account_push();

-- HR: date of birth and sex of a linked employee (were on the Staff page).
create or replace function public.hr_set_personal(p_employee uuid, p_date_of_birth date, p_sex text)
returns void
language plpgsql security definer set search_path = '' as $$
declare e public.employees;
begin
  perform private.require_permission('hr.manage');
  select * into e from public.employees where id = p_employee;
  if not found then perform private.app_error('not_found'); end if;
  if e.profile_id is null then perform private.app_error('invalid_request', 'no account'); end if;
  if p_sex is not null and p_sex not in ('female', 'male') then perform private.app_error('invalid_request', 'sex'); end if;
  if p_date_of_birth is not null and p_date_of_birth not between date '1900-01-01' and (current_date - interval '14 years')::date then
    perform private.app_error('invalid_request', 'date of birth');
  end if;
  update public.profiles set date_of_birth = p_date_of_birth, sex = p_sex where id = e.profile_id and removed_at is null;
  if not found then perform private.app_error('not_found'); end if;
  perform private.hr_event(e.id, 'updated', 'Personal details');
end;
$$;
revoke all on function public.hr_set_personal(uuid, date, text) from public, anon;
grant execute on function public.hr_set_personal(uuid, date, text) to authenticated;

-- ---------------------------------------------------------------- once: line the HR records up with the accounts
-- Names and departments were last edited on the Staff page, so the account wins this one time.
update public.employees e set full_name = p.full_name
  from public.profiles p where p.id = e.profile_id and e.full_name is distinct from p.full_name and char_length(btrim(p.full_name)) >= 2;
update public.employees e set team_id = p.team_id
  from public.profiles p where p.id = e.profile_id and p.team_id is not null and e.team_id is distinct from p.team_id;
-- Accounts created after 0174 without an HR record get one (as 0174 did for everyone then).
insert into public.employees (profile_id, full_name, job_title, team_id, start_date, status, phone, auto_started)
select p.id, case when char_length(btrim(p.full_name)) >= 2 then btrim(p.full_name) else 'New employee' end,
       coalesce(nullif(btrim(h.job_title), ''), r.name), p.team_id,
       coalesce(h.start_date, (p.created_at at time zone 'Europe/Warsaw')::date), 'active',
       case when p.phone ~ '^\+[0-9]{8,15}$' then p.phone end, true
  from public.profiles p
  join public.admin_roles r on r.id = p.role_id
  left join public.staff_hr h on h.profile_id = p.id
 where p.removed_at is null and r.key not in ('courier', 'partner')
   and not exists (select 1 from public.employees e where e.profile_id = p.id);
update public.employees e set manager_id = m.id
  from public.profiles p join public.employees m on m.profile_id = p.manager_id
 where e.profile_id = p.id and e.manager_id is null and m.id <> e.id;
-- Linked employees with no work email in HR yet: the sign-in email.
update public.employees e set work_email = lower(u.email)
  from auth.users u where u.id = e.profile_id and e.work_email is null and not private.is_phone_login(u.email);

-- CHECK: should return true
-- select to_regprocedure('public.admin_staff_email_check(uuid,text)') is not null
--    and to_regprocedure('public.admin_lock_staff(uuid,boolean)') is not null
--    and to_regprocedure('public.hr_set_personal(uuid,date,text)') is not null
--    and exists (select 1 from pg_trigger where tgname = 'work_email_follow')
--    and exists (select 1 from pg_trigger where tgname = 'profiles_employee_auto_link')
--    and not exists (select 1 from public.profiles p join public.admin_roles r on r.id = p.role_id
--                     where p.removed_at is null and r.key not in ('courier', 'partner')
--                       and not exists (select 1 from public.employees e where e.profile_id = p.id));
