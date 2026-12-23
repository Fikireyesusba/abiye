-- 0174: HR portal — employees, onboarding / leave / termination tickets, access off and back on, templates (Super Admin).
\ir _helpers.sql

select pg_temp.ok((select bool_and(relrowsecurity) from pg_class where oid in ('public.employees'::regclass, 'public.employee_events'::regclass, 'public.hr_ticket_templates'::regclass)), 'HR tables have RLS');

-- Since 0184 every account has an HR record; this test links staff2 itself.
delete from public.employees where profile_id = :staff2;
select pg_temp.login(:super);
-- Onboarding (start in the future): status onboarding + an Engineering ticket from the template.
create temp table t_ids (k text primary key, v uuid);
grant all on t_ids to authenticated;
insert into t_ids values ('new', public.hr_save_employee(jsonb_build_object('full_name', 'Hana Test', 'job_title', 'Support agent', 'level', 'L2',
  'employment_type', 'temporary', 'start_date', (current_date + 10)::text, 'end_date', (current_date + 200)::text, 'work_email', 'hana@abiye.test',
  'linkedin_url', 'https://www.linkedin.com/in/hana-test')));
select pg_temp.ok((select status from public.employees where id = (select v from t_ids where k = 'new')) = 'onboarding', 'future start → onboarding');
select pg_temp.ok((select count(*) from public.internal_tickets where category = 'onboarding' and kind = 'engineering' and title like 'Onboarding: Hana Test starts%') = 1,
  'onboarding creates an Engineering ticket with the filled template');
select pg_temp.ok((select body from public.internal_tickets where title like 'Onboarding: Hana Test%') like '%Support agent (L2)%hana@abiye.test%', 'ticket body has the employee details');
select pg_temp.throws($$select public.hr_save_employee(jsonb_build_object('full_name', 'No End', 'job_title', 'Temp', 'employment_type', 'temporary', 'start_date', current_date::text))$$,
  '%invalid_request%', 'temporary needs an end date');
select pg_temp.throws($$select public.hr_save_employee(jsonb_build_object('full_name', 'Bad Link', 'job_title', 'X job', 'start_date', current_date::text, 'linkedin_url', 'https://evil.example/x'))$$,
  '%check constraint%', 'only LinkedIn links');

-- Already working here, linked to a staff account.
insert into t_ids values ('emp', public.hr_save_employee(jsonb_build_object('full_name', 'Staff Two', 'job_title', 'Operations agent', 'existing', true,
  'start_date', (current_date - 100)::text, 'profile_id', 'aaaaaaaa-0000-0000-0000-000000000004', 'manager_id', (select v from t_ids where k = 'new'))));
select pg_temp.ok((select status from public.employees where id = (select v from t_ids where k = 'emp')) = 'active', 'existing employee is active');
select pg_temp.ok((select count(*) from public.internal_tickets where title like '%Staff Two%') = 0, 'adding an existing employee makes no ticket');
select pg_temp.throws($$select public.hr_save_employee(jsonb_build_object('full_name', 'Dup', 'job_title', 'Dup job', 'start_date', current_date::text, 'profile_id', 'aaaaaaaa-0000-0000-0000-000000000004'))$$,
  '%invalid_request%', 'an account links to one employee only');

-- Maternity leave from today: access off; return: access back.
select public.hr_change_status((select v from t_ids where k = 'emp'), jsonb_build_object('action', 'leave', 'kind', 'maternity', 'from', current_date::text, 'until', (current_date + 90)::text));
select pg_temp.ok((select status || access_blocked::text from public.employees where id = (select v from t_ids where k = 'emp')) = 'on_leavetrue', 'leave from today blocks access');
select pg_temp.ok(not (select is_active from public.profiles where id = 'aaaaaaaa-0000-0000-0000-000000000004'), 'the sign-in account is switched off');
select pg_temp.ok((select count(*) from public.internal_tickets where title like 'Leave: Staff Two — maternity%') = 1, 'leave creates a ticket');
select public.hr_change_status((select v from t_ids where k = 'emp'), jsonb_build_object('action', 'return'));
select pg_temp.ok((select is_active from public.profiles where id = 'aaaaaaaa-0000-0000-0000-000000000004'), 'return gives access back');
select pg_temp.ok((select count(*) from public.internal_tickets where title like 'Return: Staff Two%') = 1, 'return creates a ticket');

-- Termination in the future: ticket now, access off on the last day.
select public.hr_change_status((select v from t_ids where k = 'emp'), jsonb_build_object('action', 'terminate', 'kind', 'resignation', 'from', (current_date + 5)::text, 'note', 'Moving abroad'));
select pg_temp.ok((select count(*) from public.internal_tickets where category = 'offboarding' and title like 'Offboarding: Staff Two%' and priority = 'high') = 1, 'termination creates an offboarding ticket at once');
select pg_temp.ok((select is_active from public.profiles where id = 'aaaaaaaa-0000-0000-0000-000000000004'), 'access stays until the last day');
select public.hr_change_status((select v from t_ids where k = 'emp'), jsonb_build_object('action', 'cancel_termination'));
select pg_temp.ok((select status from public.employees where id = (select v from t_ids where k = 'emp')) = 'active', 'a future termination can be cancelled');
select public.hr_change_status((select v from t_ids where k = 'emp'), jsonb_build_object('action', 'terminate', 'kind', 'dismissal', 'from', current_date::text));
select pg_temp.ok(not (select is_active from public.profiles where id = 'aaaaaaaa-0000-0000-0000-000000000004'), 'termination today switches access off');
select pg_temp.throws($$select public.hr_change_status((select v from t_ids where k = 'emp'), '{"action":"cancel_termination"}')$$, '%invalid_request%', 'a termination that happened cannot be cancelled');
select pg_temp.ok((select count(*) from public.employee_events where employee_id = (select v from t_ids where k = 'emp')) >= 8, 'history is kept');

-- Templates: Super Admin edits; a switched-off template makes no ticket.
select public.admin_save_hr_ticket_template('offboarding', 'Leaver {name}', 'Collect laptop of {name} ({job_title}).', 'urgent', true);
select public.admin_save_hr_ticket_template('onboarding', 'Joiner {name}', 'Prepare {name}.', 'normal', false);
select public.hr_save_employee(jsonb_build_object('full_name', 'No Ticket', 'job_title', 'Cleaner', 'start_date', (current_date + 3)::text));
select pg_temp.ok((select count(*) from public.internal_tickets where title like '%No Ticket%') = 0, 'switched-off template: no ticket');
select public.hr_change_status((select v from t_ids where k = 'new'), jsonb_build_object('action', 'terminate', 'kind', 'other', 'from', (current_date + 20)::text));
select pg_temp.ok((select body from public.internal_tickets where title = 'Leaver Hana Test') = 'Collect laptop of Hana Test (Support agent).', 'edited template is used');
reset role;

select pg_temp.login(:manager);
select pg_temp.throws($$select public.hr_save_employee('{"full_name":"Nope","job_title":"Nope","start_date":"2027-01-01"}')$$, '%forbidden%', 'without hr.manage: cannot add');
select pg_temp.ok((select count(*) from public.employees) = 0, 'without hr.manage: sees no employees');
select pg_temp.throws($$select public.admin_save_hr_ticket_template('return', 'Back {name}', 'Back text', 'low', true)$$, '%forbidden%', 'only the Super Admin edits templates');
select pg_temp.throws($$insert into public.employees (full_name, job_title, start_date) values ('Direct', 'Direct', current_date)$$, 'permission denied%', 'no direct writes');
reset role;

set role anon;
select pg_temp.throws($$select * from public.employees$$, 'permission denied%', 'visitors cannot read employees');
reset role;
