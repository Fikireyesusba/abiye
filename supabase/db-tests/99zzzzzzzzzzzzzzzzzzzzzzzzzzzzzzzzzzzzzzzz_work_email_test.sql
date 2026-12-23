-- 0184: employees sign in with their work email; Super Admin changes sign-in emails; lock / unlock; HR owns departments.
\ir _helpers.sql

-- New accounts: other domains only with a pass from staff.manage
select pg_temp.throws($$insert into auth.users (id, email) values (gen_random_uuid(), 'new.person@abiye.site')$$,
  '%email_domain_not_allowed%', 'a work-domain account needs a pass');
select pg_temp.login(:staff);
select pg_temp.throws($$select public.admin_staff_email_pass('new.person@abiye.site')$$, '%forbidden%', 'staff cannot issue a pass');
reset role;
-- HR record waiting for the account (onboarding)
insert into public.employees (full_name, work_email, job_title, start_date) values ('New Person', 'new.person@abiye.site', 'Agent', current_date + 7) returning id as emp \gset
select pg_temp.login(:super);
select public.admin_staff_email_pass('New.Person@abiye.site ');
select pg_temp.throws($$select public.admin_staff_email_pass('not-an-email')$$, '%invalid_request%', 'pass needs a real email');
reset role;
insert into auth.users (id, email) values ('dddddddd-0000-0000-0000-000000000184', 'new.person@abiye.site');
select pg_temp.ok(not exists (select 1 from private.staff_email_passes where email = 'new.person@abiye.site'), 'the pass is used once');
select pg_temp.login(:super);
select public.admin_create_staff_profile('dddddddd-0000-0000-0000-000000000184', 'New Person', 'staff');
select pg_temp.throws($$select public.admin_staff_email_pass('new.person@abiye.site')$$, '%email_taken%', 'no pass for an email in use');
reset role;
select pg_temp.ok((select profile_id from public.employees where id = :'emp') = 'dddddddd-0000-0000-0000-000000000184', 'same work email: linked to the HR record at once');

select email as staff_email from auth.users where id = 'aaaaaaaa-0000-0000-0000-000000000003' \gset
-- Email change: Super Admin only, staff accounts only, free emails only
select pg_temp.login(:manager);
select pg_temp.throws($$select public.admin_staff_email_check('dddddddd-0000-0000-0000-000000000184', 'np@abiye.site')$$, '%forbidden%', 'manager cannot change emails');
reset role;
select pg_temp.login(:super);
select pg_temp.throws(format($$select public.admin_staff_email_check(%L, 'np@abiye.site')$$, :customer), '%user_not_found%', 'not for customers');
select pg_temp.throws(format($$select public.admin_staff_email_check('dddddddd-0000-0000-0000-000000000184', %L)$$, :'staff_email'),
  '%email_taken%', 'email in use by another account');
select pg_temp.throws($$select public.admin_staff_email_check('dddddddd-0000-0000-0000-000000000184', 'x@phone.abiye.invalid')$$, '%invalid_request%', 'no phone sign-in names');
select pg_temp.ok(public.admin_staff_email_check('dddddddd-0000-0000-0000-000000000184', 'NP@abiye.site') = 'new.person@abiye.site', 'check returns the old email');
reset role;
update auth.users set email = 'np@abiye.site' where id = 'dddddddd-0000-0000-0000-000000000184';  -- what the sign-in service does
select pg_temp.ok((select work_email from public.employees where id = :'emp') = 'np@abiye.site', 'work email follows the sign-in email');
select pg_temp.login(:super);
select public.admin_staff_email_changed('dddddddd-0000-0000-0000-000000000184', 'new.person@abiye.site');
reset role;
select pg_temp.ok(exists (select 1 from public.audit_logs where action = 'staff_email_changed' and entity_id = 'dddddddd-0000-0000-0000-000000000184'), 'recorded in the Activity log');

-- HR cannot change the work email of a linked employee
update public.employees set work_email = 'other@abiye.site' where id = :'emp';
select pg_temp.ok((select work_email from public.employees where id = :'emp') = 'np@abiye.site', 'linked work email stays the sign-in email');

-- An account made with another email gets its own HR record; HR linking it to the right record replaces that one
insert into auth.users (id, email) values ('dddddddd-0000-0000-0000-000000000185', 'other.person@gmail.com');
select pg_temp.login(:super);
select public.admin_create_staff_profile('dddddddd-0000-0000-0000-000000000185', 'Other Person', 'staff');
reset role;
select id as auto_emp from public.employees where profile_id = 'dddddddd-0000-0000-0000-000000000185' \gset
select pg_temp.ok((select auto_started and status = 'active' and work_email = 'other.person@gmail.com' from public.employees where id = :'auto_emp'), 'no matching HR record: one is started for the account');
insert into public.employees (full_name, work_email, job_title, start_date) values ('Other Person', 'o.person@abiye.site', 'Agent', current_date) returning id as onb \gset
select pg_temp.login(:super);
select public.hr_link_account(:'onb', 'dddddddd-0000-0000-0000-000000000185');
reset role;
select pg_temp.ok(not exists (select 1 from public.employees where id = :'auto_emp') and (select profile_id from public.employees where id = :'onb') = 'dddddddd-0000-0000-0000-000000000185',
  'linking replaces the untouched automatic record');
-- a record HR worked on is never replaced
select pg_temp.login(:super);
select pg_temp.throws(format($$select public.hr_link_account(%L, 'dddddddd-0000-0000-0000-000000000184')$$, :'onb'), '%invalid_request%', 'an account linked to a real HR record stays linked');
reset role;

-- Lock / unlock
select pg_temp.login(:staff);
select pg_temp.throws($$select public.admin_lock_staff('dddddddd-0000-0000-0000-000000000184', true)$$, '%forbidden%', 'staff cannot lock');
reset role;
select pg_temp.login(:super);
select public.admin_lock_staff('dddddddd-0000-0000-0000-000000000184', true);
select pg_temp.ok(exists (select 1 from public.admin_staff_locks() where user_id = 'dddddddd-0000-0000-0000-000000000184'), 'locked');
select pg_temp.throws($$select public.admin_lock_staff('aaaaaaaa-0000-0000-0000-000000000001', true)$$, '%cannot_modify_self%', 'not yourself');
reset role;
select pg_temp.ok(public.login_is_locked('np@abiye.site'), 'sign-in refused while locked');
select pg_temp.login(:super);
select public.admin_lock_staff('dddddddd-0000-0000-0000-000000000184', false);
select pg_temp.throws($$select public.admin_lock_staff('dddddddd-0000-0000-0000-000000000184', false)$$, '%not_found%', 'nothing to unlock');
reset role;
select pg_temp.ok(not public.login_is_locked('np@abiye.site'), 'unlocked');

-- HR: departments, names and personal details
select pg_temp.login(:super);
select public.admin_save_team(null, 'People ops', null) as team \gset
select public.hr_save_employee(jsonb_build_object('id', :'emp', 'full_name', 'New P. Person', 'job_title', 'Agent', 'start_date', current_date + 7, 'team_id', :'team', 'work_email', 'x@y.com'));
select public.hr_set_personal(:'emp', date '1995-05-05', 'female');
select pg_temp.throws(format($$select public.hr_set_personal(%L, current_date, 'female')$$, :'emp'), '%invalid_request%', 'real date of birth');
reset role;
select pg_temp.ok((select full_name = 'New P. Person' and team_id = :'team' and sex = 'female' and date_of_birth = '1995-05-05' from public.profiles where id = 'dddddddd-0000-0000-0000-000000000184'),
  'HR name, department and personal details reach the account');
select pg_temp.ok((select work_email from public.employees where id = :'emp') = 'np@abiye.site', 'HR save keeps the sign-in email');
select pg_temp.login(:staff);
select pg_temp.throws($$select public.admin_save_team(null, 'Nope', null)$$, '%forbidden%', 'staff cannot add departments');
select pg_temp.throws(format($$select public.hr_set_personal(%L, null, null)$$, :'emp'), '%forbidden%', 'staff cannot edit personal details');
reset role;
set role anon;
select pg_temp.throws($$select public.admin_staff_locks()$$, '%permission denied%', 'visitors cannot');
reset role;
rollback;
