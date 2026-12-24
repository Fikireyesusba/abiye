-- 0185: the emergency contact is saved with the employee's details (hr.manage).
\ir _helpers.sql

insert into public.employees (full_name, job_title, start_date) values ('Emergency Test', 'Agent', current_date) returning id as emp \gset
select pg_temp.login(:super);
select public.hr_set_emergency(:'emp', '  Almaz  ', '+251911223344');
select pg_temp.throws(format($$select public.hr_set_emergency(%L, 'X', '0911')$$, :'emp'), '%invalid_request%', 'phone in international form');
select pg_temp.throws($$select public.hr_set_emergency(gen_random_uuid(), null, null)$$, '%not_found%', 'unknown employee');
reset role;
select pg_temp.ok((select emergency_name = 'Almaz' and emergency_phone = '+251911223344' from public.employees where id = :'emp'), 'emergency contact saved (trimmed)');
select pg_temp.login(:super);
select public.hr_set_emergency(:'emp', '', '');
reset role;
select pg_temp.ok((select emergency_name is null and emergency_phone is null from public.employees where id = :'emp'), 'emptied');
select pg_temp.login(:staff);
select pg_temp.throws(format($$select public.hr_set_emergency(%L, 'X', null)$$, :'emp'), '%forbidden%', 'staff cannot');
reset role;
set role anon;
select pg_temp.throws(format($$select public.hr_set_emergency(%L, 'X', null)$$, :'emp'), '%permission denied%', 'visitors cannot');
reset role;
rollback;
