-- 0195: the team chat Directory — work contact cards for office staff, nothing private.
\ir _helpers.sql

update public.employees set full_name = 'Staff One', work_email = 'staff.one@abiye.site', personal_email = 'private.home@gmail.com',
       phone = '+251911223344', job_title = 'Customer service agent', level = 'L3', location = 'Addis Ababa office',
       about = 'Ask me about refunds', status = 'on_leave', leave_kind = 'sick', leave_from = current_date, leave_until = current_date + 3,
       emergency_name = 'Mother Name', emergency_phone = '+251911999999'
 where profile_id = :staff;
update public.profiles set role_id = (select id from public.admin_roles where key = 'courier') where id = :staff2;

select email as staff_email from auth.users where id = :staff \gset
select pg_temp.login(:manager);
select public.chat_directory() as d \gset
select (select x from jsonb_array_elements(:'d'::jsonb -> 'people') x where x ->> 'id' = :staff::text) as card \gset
select pg_temp.ok(:'card'::jsonb ->> 'job_title' = 'Customer service agent' and :'card'::jsonb ->> 'email' = :'staff_email'
                  and :'card'::jsonb ->> 'phone' = '+251911223344' and :'card'::jsonb ->> 'location' = 'Addis Ababa office'
                  and :'card'::jsonb ->> 'role' is not null, 'card: job title, work email, phone, location, role');
select pg_temp.ok(:'card'::jsonb ->> 'status' = 'on_leave' and (:'card'::jsonb ->> 'away_until')::date = current_date + 3,
  'on leave: shows until when');
select pg_temp.ok(:'d' not like '%private.home%' and :'d' not like '%sick%' and :'d' not like '%Mother Name%' and :'d' not like '%+251911999999%',
  'never personal email, leave kind or emergency contact');
select pg_temp.ok(not exists (select 1 from jsonb_array_elements(:'d'::jsonb -> 'people') x where x ->> 'id' = :staff2::text),
  'couriers are not listed');
select pg_temp.ok(jsonb_array_length(public.chat_directory('customer service') -> 'people') >= 1
                  and not exists (select 1 from jsonb_array_elements(public.chat_directory('customer service') -> 'people') x where x ->> 'id' = :manager::text),
  'search by job title');
select pg_temp.ok(exists (select 1 from jsonb_array_elements(public.chat_directory('223344') -> 'people') x where x ->> 'id' = :staff::text),
  'search by phone digits');
reset role;

update public.employees set status = 'terminated', termination_kind = 'resignation', termination_date = current_date where profile_id = :staff;
select pg_temp.login(:manager);
select pg_temp.ok(not exists (select 1 from jsonb_array_elements(public.chat_directory() -> 'people') x where x ->> 'id' = :staff::text),
  'people who left are not listed');
reset role;

select pg_temp.login(:customer);
select pg_temp.throws($$ select public.chat_directory() $$, 'forbidden', 'customers cannot read the directory');
reset role;
select pg_temp.ok(not has_function_privilege('anon', 'public.chat_directory(text, bigint)', 'execute'), 'not open to visitors');
rollback;
