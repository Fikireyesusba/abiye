-- 0175: Timesheets (built from the duty log, corrections, submit / approve / send back) and My team (supervisors).
\ir _helpers.sql

select pg_temp.ok((select bool_and(relrowsecurity) from pg_class where oid in ('public.timesheets'::regclass, 'public.timesheet_adjustments'::regclass)), 'timesheet tables have RLS');

-- The manager supervises staff; staff2 has another manager (none).
update public.profiles set manager_id = :manager where id = :staff;
update public.profiles set manager_id = null where id = :staff2;
create temp table w as select private.week_monday((now() at time zone 'Europe/Warsaw')::date) - 7 as wk;
grant select on w to authenticated;
-- Last Monday: 09:00–12:00 on duty, 12:00–12:30 lunch, 12:30–13:30 meeting, 13:30–17:00 on duty → 7.5 h worked.
insert into public.staff_work_log (profile_id, status, started_at, ended_at) select :staff, s, (select wk from w)::timestamp at time zone 'Europe/Warsaw' + f, (select wk from w)::timestamp at time zone 'Europe/Warsaw' + t
  from (values ('on_duty', interval '9 hours', interval '12 hours'), ('lunch', interval '12 hours', interval '12 hours 30 minutes'),
               ('meeting', interval '12 hours 30 minutes', interval '13 hours 30 minutes'), ('on_duty', interval '13 hours 30 minutes', interval '17 hours')) v(s, f, t);

select pg_temp.login(:staff);
select pg_temp.ok((public.timesheet_week(:staff, (select wk from w)) -> 'days' -> 0 ->> 'worked')::int = 450, 'worked = on duty + meeting (7.5 h)');
select pg_temp.ok((public.timesheet_week(:staff, (select wk from w)) -> 'days' -> 0 ->> 'lunch')::int = 30, 'lunch is shown separately');
select public.timesheet_adjust((select wk from w) + 1, 480, 'Forgot to switch on duty on Tuesday');
select pg_temp.ok((public.timesheet_week(:staff, (select wk from w)) -> 'days' -> 1 ->> 'adjust')::int = 480, 'a correction counts on its day');
select pg_temp.throws($$select public.timesheet_adjust(current_date + 3, 60, 'Future day')$$, '%invalid_request%', 'no corrections for days ahead');
select pg_temp.throws($$select public.timesheet_week('aaaaaaaa-0000-0000-0000-000000000004', current_date)$$, '%forbidden%', 'staff cannot see a colleague''s timesheet');
select public.timesheet_submit((select wk from w), 'All good');
select pg_temp.ok((select status || worked_minutes || '/' || adjust_minutes from public.timesheets where profile_id = :staff) = 'submitted450/480', 'submitted with the minutes kept');
select pg_temp.throws($$select public.timesheet_adjust((select wk from w) + 2, 30, 'Too late now')$$, '%invalid_request%', 'a submitted week is locked');
select pg_temp.throws($$select public.timesheet_decide('aaaaaaaa-0000-0000-0000-000000000003', (select wk from w), true)$$, '%not_their_manager%', 'nobody approves their own week');
reset role;

select pg_temp.login(:manager);
select pg_temp.ok((select count(*) from public.team_board() where profile_id = :staff) = 1, 'the manager sees their agent on the team board');
select pg_temp.ok((select count(*) from public.team_board() where profile_id = :staff2) = 0, 'not someone else''s agent');
select pg_temp.ok((select status from public.timesheet_list((select wk from w), 'team') where profile_id = :staff) = 'submitted', 'the team list shows the submitted week');
select pg_temp.throws($$select public.timesheet_decide('aaaaaaaa-0000-0000-0000-000000000003', (select wk from w), false, '')$$, '%invalid_request%', 'sending back needs a note');
select public.timesheet_decide(:staff, (select wk from w), false, 'Tuesday looks too long');
select pg_temp.ok((select status from public.timesheets where profile_id = :staff) = 'returned', 'sent back');
select public.team_set_status(:staff, 'break');
select pg_temp.ok((select on_duty and work_status = 'break' from public.profiles where id = :staff), 'the manager puts the agent on break');
select pg_temp.ok((select set_by from public.staff_work_log where profile_id = :staff and ended_at is null) = 'manager', 'logged as set by the manager');
select public.team_set_status(:staff, 'off');
select pg_temp.ok(not (select on_duty from public.profiles where id = :staff), 'and off duty');
select pg_temp.throws($$select public.team_set_status('aaaaaaaa-0000-0000-0000-000000000004', 'off')$$, '%not_their_manager%', 'cannot switch someone else''s agent');
select pg_temp.ok((select worked from public.team_performance((select wk from w), (select wk from w) + 6) where profile_id = :staff) = 930, 'performance: hours incl. corrections');
select pg_temp.throws($$select * from public.timesheet_list(current_date, 'all')$$, '%forbidden%', 'the manager is not HR: no list of everyone');
reset role;

select pg_temp.login(:staff);
select public.timesheet_adjust((select wk from w) + 1, -60, 'Tuesday was one hour shorter');
select public.timesheet_submit((select wk from w));
reset role;
select pg_temp.login(:manager);
select public.timesheet_decide(:staff, (select wk from w), true, null);
reset role;
select pg_temp.login(:staff);
select pg_temp.ok((select status from public.timesheets where profile_id = :staff) = 'approved', 'approved after the correction');
select pg_temp.throws($$select public.timesheet_remove_adjustment((select max(id) from public.timesheet_adjustments))$$, '%invalid_request%', 'an approved week cannot change');
select pg_temp.throws($$select * from public.team_board()$$, '%forbidden%', 'staff have no team board');
select pg_temp.throws($$insert into public.timesheets (profile_id, week_start) values (auth.uid(), (select wk from w))$$, 'permission denied%', 'no direct writes');
reset role;

select pg_temp.login(:super);
select pg_temp.ok((select count(*) from public.timesheet_list((select wk from w), 'all') where profile_id = :staff and status = 'approved') = 1, 'HR (Super Admin) sees every timesheet');
reset role;

set role anon;
select pg_temp.throws($$select * from public.timesheets$$, 'permission denied%', 'visitors cannot read timesheets');
reset role;
