-- =============================================================================
-- 0178 HR SELF-SERVICE (hr.abiye.site → "Me")
--   * Every employee (an employees row linked to their sign-in) may set an HR password
--     and use the HR portal for themselves: company news, assigned learning courses,
--     leave / holiday requests, and their own details and documents.
--   * Company news (hr_news): HR writes, employees read; "please confirm you read it".
--   * Learning (hr_courses, hr_course_questions, hr_course_assignments): HR builds a
--     course (a link to the training + questions) and assigns it. The employee opens
--     the training, answers the questions and confirms completion. Answers are checked
--     here; the correct answers are never sent to the employee.
--   * Leave (hr_leave_requests): the employee asks → their manager approves → HR approves.
--     No manager: straight to HR. Annual allowance per employee (annual_leave_days).
-- =============================================================================

-- ---- Who is an employee ----------------------------------------------------------------
-- The signed-in person's employee record (not terminated in the past).
create or replace function private.my_employee_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select e.id from public.employees e
   where e.profile_id = (select auth.uid()) and private.is_admin()
     and not (e.status = 'terminated' and coalesce(e.termination_date, current_date) < current_date)
   limit 1
$$;
revoke all on function private.my_employee_id() from public, anon;
grant execute on function private.my_employee_id() to authenticated;

create or replace function private.require_employee()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v uuid := private.my_employee_id();
begin
  if v is null then perform private.app_error('forbidden', 'employee'); end if;
  if private.screen_locked() then perform private.app_error('screen_locked', null); end if;
  return v;
end;
$$;
revoke all on function private.require_employee() from public, anon;

-- Employees (not only HR) may set an HR password, so they can use the HR portal for themselves.
create or replace function public.set_hr_password(p_current text, p_new text)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_admin_hash text;
  v_at timestamptz := now();
begin
  if v_uid is null or not private.is_admin() or private.session_is_hr()
     or not (private.can_view('hr.manage') or private.my_employee_id() is not null) then
    perform private.app_error('forbidden', 'hr_password');
  end if;
  if private.screen_locked() then perform private.app_error('screen_locked', null); end if;
  if p_new is null or length(p_new) < 12 or length(p_new) > 200 or p_new !~ '[a-z]' or p_new !~ '[A-Z]' or p_new !~ '[0-9]' then
    perform private.app_error('invalid_request', 'weak_password');
  end if;
  select u.encrypted_password into v_admin_hash from auth.users u where u.id = v_uid;
  if coalesce(v_admin_hash, '') = '' or p_current is null or length(p_current) > 200
     or v_admin_hash <> extensions.crypt(p_current, v_admin_hash) then
    perform private.app_error('invalid_request', 'current_password');
  end if;
  if v_admin_hash = extensions.crypt(p_new, v_admin_hash) then
    perform private.app_error('invalid_request', 'same_as_admin');
  end if;
  insert into private.hr_passwords (profile_id, password_hash, updated_at)
  values (v_uid, extensions.crypt(p_new, extensions.gen_salt('bf', 10)), v_at)
  on conflict (profile_id) do update set password_hash = excluded.password_hash, updated_at = excluded.updated_at;
  delete from auth.sessions s where s.user_id = v_uid and s.id in (select h.session_id from private.hr_sessions h where h.profile_id = v_uid);
  perform private.audit('hr_password_set', 'profile', v_uid::text, null, null, '{}'::jsonb);
  return v_at;
end;
$$;
revoke all on function public.set_hr_password(text, text) from public, anon;
grant execute on function public.set_hr_password(text, text) to authenticated;

-- My details (read-only) and my documents.
create or replace function public.my_employee()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  e public.employees;
begin
  select * into e from public.employees where id = private.require_employee();
  return jsonb_strip_nulls(to_jsonb(e) - 'created_by' - 'updated_by' - 'access_blocked' || jsonb_build_object(
    'team', (select t.name from public.staff_teams t where t.id = e.team_id),
    'manager', (select m.full_name from public.employees m where m.id = e.manager_id),
    'member_id', private.member_of(e.profile_id),
    'reports', (select count(*) from public.employees r where r.manager_id = e.id and r.status <> 'terminated')));
end;
$$;
revoke all on function public.my_employee() from public, anon;
grant execute on function public.my_employee() to authenticated;

create or replace function public.my_documents()
returns table (id uuid, kind text, title text, mime text, size_bytes integer, issued_on date, expires_on date, created_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_employee();
  return query select d.id, d.kind, d.title, d.mime, d.size_bytes, d.issued_on, d.expires_on, d.created_at
    from public.documents d where d.profile_id = (select auth.uid()) order by d.created_at desc;
end;
$$;
revoke all on function public.my_documents() from public, anon;
grant execute on function public.my_documents() to authenticated;

-- The file path of one of my documents (the server then makes a short-lived download link).
create or replace function public.my_document_path(p_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v text;
begin
  perform private.require_employee();
  select d.file_path into v from public.documents d where d.id = p_id and d.profile_id = (select auth.uid());
  if v is null then perform private.app_error('not_found'); end if;
  return v;
end;
$$;
revoke all on function public.my_document_path(uuid) from public, anon;
grant execute on function public.my_document_path(uuid) to authenticated;

-- ---- Company news ------------------------------------------------------------------------
create table if not exists public.hr_news (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 3 and 160),
  body text not null check (char_length(body) between 1 and 8000),
  link_url text check (link_url is null or (link_url ~ '^https://' and char_length(link_url) <= 500)),
  pinned boolean not null default false,
  needs_ack boolean not null default false,
  published_at timestamptz not null default now(),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists hr_news_published_idx on public.hr_news (published_at desc);
alter table public.hr_news enable row level security;
revoke all on public.hr_news from anon, authenticated;
grant select on public.hr_news to authenticated;
drop policy if exists hr_news_read on public.hr_news;
create policy hr_news_read on public.hr_news for select to authenticated
  using ((published_at <= now() and (select private.my_employee_id()) is not null) or (select private.has_permission('hr.manage')));

create table if not exists public.hr_news_reads (
  news_id uuid not null references public.hr_news(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (news_id, profile_id)
);
alter table public.hr_news_reads enable row level security;
revoke all on public.hr_news_reads from anon, authenticated;
grant select on public.hr_news_reads to authenticated;
drop policy if exists hr_news_reads_read on public.hr_news_reads;
create policy hr_news_reads_read on public.hr_news_reads for select to authenticated
  using (profile_id = (select auth.uid()) or (select private.has_permission('hr.manage')));

create or replace function public.hr_news_save(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_link text := nullif(btrim(coalesce(p ->> 'link_url', '')), '');
begin
  perform private.require_permission('hr.manage');
  if char_length(btrim(coalesce(p ->> 'title', ''))) < 3 or char_length(btrim(coalesce(p ->> 'body', ''))) < 1 then
    perform private.app_error('invalid_request', 'title and text are required');
  end if;
  if v_link is not null and v_link !~ '^https://' then perform private.app_error('invalid_request', 'link'); end if;
  if v_id is null then
    insert into public.hr_news (title, body, link_url, pinned, needs_ack, published_at, created_by)
    values (btrim(p ->> 'title'), btrim(p ->> 'body'), v_link, coalesce((p ->> 'pinned')::boolean, false), coalesce((p ->> 'needs_ack')::boolean, false),
            coalesce(nullif(p ->> 'published_at', '')::timestamptz, now()), (select auth.uid()))
    returning id into v_id;
  else
    update public.hr_news set title = btrim(p ->> 'title'), body = btrim(p ->> 'body'), link_url = v_link,
           pinned = coalesce((p ->> 'pinned')::boolean, false), needs_ack = coalesce((p ->> 'needs_ack')::boolean, false),
           published_at = coalesce(nullif(p ->> 'published_at', '')::timestamptz, published_at), updated_at = now()
     where id = v_id;
    if not found then perform private.app_error('not_found'); end if;
  end if;
  perform private.audit('hr_news_save', 'hr_news', v_id::text, null, null, jsonb_build_object('title', p ->> 'title'));
  return v_id;
end;
$$;
revoke all on function public.hr_news_save(jsonb) from public, anon;
grant execute on function public.hr_news_save(jsonb) to authenticated;

create or replace function public.hr_news_delete(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_permission('hr.manage');
  delete from public.hr_news where id = p_id;
  if not found then perform private.app_error('not_found'); end if;
  perform private.audit('hr_news_delete', 'hr_news', p_id::text, null, null, '{}'::jsonb);
end;
$$;
revoke all on function public.hr_news_delete(uuid) from public, anon;
grant execute on function public.hr_news_delete(uuid) to authenticated;

-- "I have read it".
create or replace function public.hr_news_ack(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_employee();
  if not exists (select 1 from public.hr_news n where n.id = p_id and n.published_at <= now()) then perform private.app_error('not_found'); end if;
  insert into public.hr_news_reads (news_id, profile_id) values (p_id, (select auth.uid())) on conflict do nothing;
end;
$$;
revoke all on function public.hr_news_ack(uuid) from public, anon;
grant execute on function public.hr_news_ack(uuid) to authenticated;

-- ---- Learning ----------------------------------------------------------------------------
create table if not exists public.hr_courses (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 3 and 160),
  description text check (description is null or char_length(description) <= 4000),
  url text not null check (url ~ '^https://' and char_length(url) <= 500),
  minutes integer check (minutes is null or minutes between 1 and 6000),
  pass_mark integer not null default 80 check (pass_mark between 0 and 100),
  is_active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.hr_course_questions (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.hr_courses(id) on delete cascade,
  position integer not null,
  question text not null check (char_length(question) between 3 and 500),
  options jsonb not null check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) between 2 and 6),
  correct integer not null check (correct >= 0),
  check (correct < jsonb_array_length(options))
);
create index if not exists hr_course_questions_course_idx on public.hr_course_questions (course_id, position);
create table if not exists public.hr_course_assignments (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.hr_courses(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  assigned_by uuid references public.profiles(id) on delete set null,
  assigned_at timestamptz not null default now(),
  due_on date,
  status text not null default 'assigned' check (status in ('assigned', 'in_progress', 'completed')),
  started_at timestamptz,
  completed_at timestamptz,
  score integer check (score is null or score between 0 and 100),
  attempts integer not null default 0,
  unique (course_id, profile_id)
);
create index if not exists hr_course_assignments_profile_idx on public.hr_course_assignments (profile_id, status);

alter table public.hr_courses enable row level security;
alter table public.hr_course_questions enable row level security;
alter table public.hr_course_assignments enable row level security;
revoke all on public.hr_courses, public.hr_course_questions, public.hr_course_assignments from anon, authenticated;
grant select on public.hr_courses, public.hr_course_questions, public.hr_course_assignments to authenticated;
drop policy if exists hr_courses_read on public.hr_courses;
create policy hr_courses_read on public.hr_courses for select to authenticated
  using ((select private.has_permission('hr.manage'))
         or exists (select 1 from public.hr_course_assignments a where a.course_id = hr_courses.id and a.profile_id = (select auth.uid())));
-- Questions (with the correct answers): HR only. Employees get them through my_course(), without the answers.
drop policy if exists hr_course_questions_read on public.hr_course_questions;
create policy hr_course_questions_read on public.hr_course_questions for select to authenticated
  using ((select private.has_permission('hr.manage')));
drop policy if exists hr_course_assignments_read on public.hr_course_assignments;
create policy hr_course_assignments_read on public.hr_course_assignments for select to authenticated
  using (profile_id = (select auth.uid()) or (select private.has_permission('hr.manage')));

-- Create / edit a course with its questions: {id?, title, description, url, minutes, pass_mark, is_active,
-- questions: [{question, options: [..], correct}]}.
create or replace function public.hr_course_save(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_q jsonb;
  v_i integer := 0;
begin
  perform private.require_permission('hr.manage');
  if char_length(btrim(coalesce(p ->> 'title', ''))) < 3 or coalesce(p ->> 'url', '') !~ '^https://' then
    perform private.app_error('invalid_request', 'title and an https:// link are required');
  end if;
  if jsonb_typeof(coalesce(p -> 'questions', '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p -> 'questions', '[]'::jsonb)) > 30 then
    perform private.app_error('invalid_request', 'questions');
  end if;
  if v_id is null then
    insert into public.hr_courses (title, description, url, minutes, pass_mark, is_active, created_by)
    values (btrim(p ->> 'title'), nullif(btrim(coalesce(p ->> 'description', '')), ''), btrim(p ->> 'url'), nullif(p ->> 'minutes', '')::integer,
            coalesce(nullif(p ->> 'pass_mark', '')::integer, 80), coalesce((p ->> 'is_active')::boolean, true), (select auth.uid()))
    returning id into v_id;
  else
    update public.hr_courses set title = btrim(p ->> 'title'), description = nullif(btrim(coalesce(p ->> 'description', '')), ''), url = btrim(p ->> 'url'),
           minutes = nullif(p ->> 'minutes', '')::integer, pass_mark = coalesce(nullif(p ->> 'pass_mark', '')::integer, 80),
           is_active = coalesce((p ->> 'is_active')::boolean, true), updated_at = now()
     where id = v_id;
    if not found then perform private.app_error('not_found'); end if;
    delete from public.hr_course_questions where course_id = v_id;
  end if;
  for v_q in select * from jsonb_array_elements(coalesce(p -> 'questions', '[]'::jsonb)) loop
    v_i := v_i + 1;
    if char_length(btrim(coalesce(v_q ->> 'question', ''))) < 3 or jsonb_typeof(v_q -> 'options') <> 'array'
       or jsonb_array_length(v_q -> 'options') not between 2 and 6 or coalesce((v_q ->> 'correct')::integer, -1) not between 0 and jsonb_array_length(v_q -> 'options') - 1 then
      perform private.app_error('invalid_request', 'question ' || v_i);
    end if;
    insert into public.hr_course_questions (course_id, position, question, options, correct)
    values (v_id, v_i, btrim(v_q ->> 'question'), v_q -> 'options', (v_q ->> 'correct')::integer);
  end loop;
  perform private.audit('hr_course_save', 'hr_course', v_id::text, null, null, jsonb_build_object('title', p ->> 'title', 'questions', v_i));
  return v_id;
end;
$$;
revoke all on function public.hr_course_save(jsonb) from public, anon;
grant execute on function public.hr_course_save(jsonb) to authenticated;

-- Assign a course to employees (their sign-in accounts). Already assigned: kept as is.
create or replace function public.hr_course_assign(p_course uuid, p_profiles uuid[], p_due date default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare v_n integer;
begin
  perform private.require_permission('hr.manage');
  if not exists (select 1 from public.hr_courses c where c.id = p_course and c.is_active) then perform private.app_error('not_found'); end if;
  if p_due is not null and p_due < current_date then perform private.app_error('invalid_request', 'due date'); end if;
  insert into public.hr_course_assignments (course_id, profile_id, assigned_by, due_on)
  select p_course, e.profile_id, (select auth.uid()), p_due
    from public.employees e
   where e.profile_id = any(coalesce(p_profiles, '{}')) and e.status <> 'terminated'
  on conflict (course_id, profile_id) do nothing;
  get diagnostics v_n = row_count;
  perform private.audit('hr_course_assign', 'hr_course', p_course::text, null, null, jsonb_build_object('people', v_n));
  return v_n;
end;
$$;
revoke all on function public.hr_course_assign(uuid, uuid[], date) from public, anon;
grant execute on function public.hr_course_assign(uuid, uuid[], date) to authenticated;

create or replace function public.hr_course_unassign(p_assignment uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_permission('hr.manage');
  delete from public.hr_course_assignments where id = p_assignment and status <> 'completed';
  if not found then perform private.app_error('invalid_transition', 'completed'); end if;
end;
$$;
revoke all on function public.hr_course_unassign(uuid) from public, anon;
grant execute on function public.hr_course_unassign(uuid) to authenticated;

-- One of my courses, with its questions but without the answers.
create or replace function public.my_course(p_assignment uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  a public.hr_course_assignments;
  c public.hr_courses;
begin
  perform private.require_employee();
  select * into a from public.hr_course_assignments where id = p_assignment and profile_id = (select auth.uid());
  if a.id is null then perform private.app_error('not_found'); end if;
  select * into c from public.hr_courses where id = a.course_id;
  return jsonb_build_object(
    'assignment', to_jsonb(a),
    'course', jsonb_build_object('id', c.id, 'title', c.title, 'description', c.description, 'url', c.url, 'minutes', c.minutes, 'pass_mark', c.pass_mark),
    'questions', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'question', q.question, 'options', q.options) order by q.position)
                             from public.hr_course_questions q where q.course_id = c.id), '[]'::jsonb));
end;
$$;
revoke all on function public.my_course(uuid) from public, anon;
grant execute on function public.my_course(uuid) to authenticated;

-- "Start training": records that the training was opened.
create or replace function public.my_course_start(p_assignment uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_employee();
  update public.hr_course_assignments set status = 'in_progress', started_at = coalesce(started_at, now())
   where id = p_assignment and profile_id = (select auth.uid()) and status <> 'completed';
end;
$$;
revoke all on function public.my_course_start(uuid) from public, anon;
grant execute on function public.my_course_start(uuid) to authenticated;

-- Answer the questions and confirm completion. p_answers: {"<question id>": <option index>, …}.
create or replace function public.my_course_complete(p_assignment uuid, p_answers jsonb, p_confirm boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.hr_course_assignments;
  v_pass integer;
  v_total integer;
  v_right integer;
  v_score integer;
begin
  perform private.require_employee();
  select * into a from public.hr_course_assignments where id = p_assignment and profile_id = (select auth.uid()) for update;
  if a.id is null then perform private.app_error('not_found'); end if;
  if a.status = 'completed' then perform private.app_error('invalid_transition', 'completed'); end if;
  if a.started_at is null then perform private.app_error('invalid_transition', 'start the training first'); end if;
  if not coalesce(p_confirm, false) then perform private.app_error('invalid_request', 'confirm'); end if;
  if a.attempts >= 10 then perform private.app_error('invalid_transition', 'too many attempts'); end if;
  select c.pass_mark into v_pass from public.hr_courses c where c.id = a.course_id;
  select count(*), count(*) filter (where (coalesce(p_answers, '{}'::jsonb) ->> q.id::text) ~ '^[0-9]+$' and (p_answers ->> q.id::text)::integer = q.correct)
    into v_total, v_right
    from public.hr_course_questions q where q.course_id = a.course_id;
  if v_total > 0 and (select count(*) from public.hr_course_questions q where q.course_id = a.course_id
                       and (coalesce(p_answers, '{}'::jsonb) ->> q.id::text) ~ '^[0-9]+$') < v_total then
    perform private.app_error('invalid_request', 'answer every question');
  end if;
  v_score := case when v_total = 0 then 100 else round(100.0 * v_right / v_total)::integer end;
  update public.hr_course_assignments
     set attempts = attempts + 1, score = v_score,
         status = case when v_score >= v_pass then 'completed' else status end,
         completed_at = case when v_score >= v_pass then now() else completed_at end
   where id = a.id;
  return jsonb_build_object('passed', v_score >= v_pass, 'score', v_score, 'right', v_right, 'total', v_total, 'pass_mark', v_pass);
end;
$$;
revoke all on function public.my_course_complete(uuid, jsonb, boolean) from public, anon;
grant execute on function public.my_course_complete(uuid, jsonb, boolean) to authenticated;

-- ---- Leave / holiday ---------------------------------------------------------------------
alter table public.employees add column if not exists annual_leave_days numeric(4,1) not null default 20
  check (annual_leave_days between 0 and 365);

create table if not exists public.hr_leave_requests (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  full_name text not null default '',
  kind text not null check (kind in ('holiday', 'day_off', 'sick', 'unpaid', 'other')),
  start_date date not null,
  end_date date not null,
  days numeric(5,1) not null check (days > 0),
  reason text check (reason is null or char_length(reason) <= 1000),
  status text not null default 'pending_manager' check (status in ('pending_manager', 'pending_hr', 'approved', 'rejected', 'cancelled')),
  manager_id uuid references public.profiles(id) on delete set null,
  manager_at timestamptz,
  manager_note text check (manager_note is null or char_length(manager_note) <= 1000),
  hr_by uuid references public.profiles(id) on delete set null,
  hr_at timestamptz,
  hr_note text check (hr_note is null or char_length(hr_note) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date >= start_date)
);
alter table public.hr_leave_requests add column if not exists full_name text not null default '';
create index if not exists hr_leave_requests_profile_idx on public.hr_leave_requests (profile_id, start_date desc);
create index if not exists hr_leave_requests_manager_idx on public.hr_leave_requests (manager_id, status);
create index if not exists hr_leave_requests_status_idx on public.hr_leave_requests (status);
alter table public.hr_leave_requests enable row level security;
revoke all on public.hr_leave_requests from anon, authenticated;
grant select on public.hr_leave_requests to authenticated;
drop policy if exists hr_leave_requests_read on public.hr_leave_requests;
create policy hr_leave_requests_read on public.hr_leave_requests for select to authenticated
  using (profile_id = (select auth.uid()) or manager_id = (select auth.uid()) or (select private.has_permission('hr.manage')));

-- Working days (Monday–Friday) in a date range.
create or replace function private.working_days(p_from date, p_to date)
returns integer
language sql
immutable
set search_path = ''
as $$
  select count(*)::integer from generate_series(p_from, p_to, interval '1 day') d where extract(isodow from d) < 6
$$;

-- My allowance this year: days, used (approved holidays / days off), waiting.
create or replace function public.my_leave_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  e public.employees;
  v_year integer := extract(year from (now() at time zone 'Europe/Warsaw'))::integer;
begin
  select * into e from public.employees where id = private.require_employee();
  return jsonb_build_object(
    'year', v_year,
    'allowance', e.annual_leave_days,
    'used', coalesce((select sum(r.days) from public.hr_leave_requests r where r.profile_id = e.profile_id and r.status = 'approved'
                        and r.kind in ('holiday', 'day_off') and extract(year from r.start_date) = v_year), 0),
    'waiting', coalesce((select sum(r.days) from public.hr_leave_requests r where r.profile_id = e.profile_id and r.status in ('pending_manager', 'pending_hr')
                           and r.kind in ('holiday', 'day_off') and extract(year from r.start_date) = v_year), 0),
    'manager', (select private.actor_name(p.manager_id) from public.profiles p where p.id = e.profile_id));
end;
$$;
revoke all on function public.my_leave_summary() from public, anon;
grant execute on function public.my_leave_summary() to authenticated;

-- Ask for leave: goes to my manager (profiles.manager_id), or straight to HR when I have none.
create or replace function public.leave_request(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_from date := nullif(p ->> 'start_date', '')::date;
  v_to date := nullif(p ->> 'end_date', '')::date;
  v_kind text := p ->> 'kind';
  v_days numeric;
  v_manager uuid;
  v_id uuid;
begin
  perform private.require_employee();
  if v_kind is null or v_kind not in ('holiday', 'day_off', 'sick', 'unpaid', 'other') then perform private.app_error('invalid_request', 'kind'); end if;
  if v_from is null or v_to is null or v_to < v_from then perform private.app_error('invalid_request', 'dates'); end if;
  if v_to > current_date + 400 or (v_kind <> 'sick' and v_from < current_date) or v_from < current_date - 30 then
    perform private.app_error('invalid_request', 'dates');
  end if;
  if v_kind = 'other' and char_length(btrim(coalesce(p ->> 'reason', ''))) < 3 then perform private.app_error('invalid_request', 'reason'); end if;
  v_days := private.working_days(v_from, v_to);
  if coalesce((p ->> 'half_day')::boolean, false) and v_from = v_to then v_days := 0.5; end if;
  if v_days <= 0 then perform private.app_error('invalid_request', 'no working days'); end if;
  if exists (select 1 from public.hr_leave_requests r where r.profile_id = v_uid and r.status in ('pending_manager', 'pending_hr', 'approved')
             and r.start_date <= v_to and r.end_date >= v_from) then
    perform private.app_error('invalid_request', 'overlap');
  end if;
  select p2.id into v_manager from public.profiles me join public.profiles p2 on p2.id = me.manager_id and p2.is_active where me.id = v_uid;
  insert into public.hr_leave_requests (profile_id, full_name, kind, start_date, end_date, days, reason, status, manager_id)
  values (v_uid, coalesce((select e.full_name from public.employees e where e.profile_id = v_uid limit 1), private.actor_name(v_uid), ''), v_kind, v_from, v_to, v_days, nullif(btrim(coalesce(p ->> 'reason', '')), ''),
          case when v_manager is null then 'pending_hr' else 'pending_manager' end, v_manager)
  returning id into v_id;
  perform private.audit('leave_request', 'hr_leave_request', v_id::text, null, null, jsonb_build_object('kind', v_kind, 'days', v_days));
  return v_id;
end;
$$;
revoke all on function public.leave_request(jsonb) from public, anon;
grant execute on function public.leave_request(jsonb) to authenticated;

create or replace function public.leave_cancel(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_employee();
  update public.hr_leave_requests set status = 'cancelled', updated_at = now()
   where id = p_id and profile_id = (select auth.uid())
     and (status in ('pending_manager', 'pending_hr') or (status = 'approved' and start_date > current_date));
  if not found then perform private.app_error('invalid_transition', 'cancel'); end if;
end;
$$;
revoke all on function public.leave_cancel(uuid) from public, anon;
grant execute on function public.leave_cancel(uuid) to authenticated;

-- The manager approves (→ HR) or rejects (a reason is required).
create or replace function public.leave_manager_decide(p_id uuid, p_approve boolean, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not private.is_admin() then perform private.app_error('forbidden'); end if;
  if private.screen_locked() then perform private.app_error('screen_locked', null); end if;
  if not coalesce(p_approve, false) and coalesce(char_length(v_note), 0) < 3 then perform private.app_error('invalid_request', 'note'); end if;
  update public.hr_leave_requests
     set status = case when p_approve then 'pending_hr' else 'rejected' end, manager_at = now(), manager_note = v_note, updated_at = now()
   where id = p_id and manager_id = (select auth.uid()) and status = 'pending_manager';
  if not found then perform private.app_error('not_found'); end if;
  perform private.audit('leave_manager_decide', 'hr_leave_request', p_id::text, null, null, jsonb_build_object('approve', p_approve));
end;
$$;
revoke all on function public.leave_manager_decide(uuid, boolean, text) from public, anon;
grant execute on function public.leave_manager_decide(uuid, boolean, text) to authenticated;

-- HR gives the final answer (also for a request still waiting for an absent manager).
create or replace function public.leave_hr_decide(p_id uuid, p_approve boolean, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  perform private.require_permission('hr.manage');
  if not coalesce(p_approve, false) and coalesce(char_length(v_note), 0) < 3 then perform private.app_error('invalid_request', 'note'); end if;
  if exists (select 1 from public.hr_leave_requests r where r.id = p_id and r.profile_id = (select auth.uid())) then
    perform private.app_error('forbidden', 'own request');
  end if;
  update public.hr_leave_requests
     set status = case when p_approve then 'approved' else 'rejected' end, hr_by = (select auth.uid()), hr_at = now(), hr_note = v_note, updated_at = now()
   where id = p_id and status in ('pending_manager', 'pending_hr');
  if not found then perform private.app_error('not_found'); end if;
  perform private.audit('leave_hr_decide', 'hr_leave_request', p_id::text, null, null, jsonb_build_object('approve', p_approve));
end;
$$;
revoke all on function public.leave_hr_decide(uuid, boolean, text) from public, anon;
grant execute on function public.leave_hr_decide(uuid, boolean, text) to authenticated;

create or replace function public.hr_set_leave_allowance(p_employee uuid, p_days numeric)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_permission('hr.manage');
  if p_days is null or p_days < 0 or p_days > 365 then perform private.app_error('invalid_request', 'days'); end if;
  update public.employees set annual_leave_days = p_days, updated_at = now(), updated_by = (select auth.uid()) where id = p_employee;
  if not found then perform private.app_error('not_found'); end if;
end;
$$;
revoke all on function public.hr_set_leave_allowance(uuid, numeric) from public, anon;
grant execute on function public.hr_set_leave_allowance(uuid, numeric) to authenticated;
