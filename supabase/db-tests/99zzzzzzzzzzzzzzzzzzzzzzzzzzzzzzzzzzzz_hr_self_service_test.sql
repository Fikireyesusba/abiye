-- 0178: HR self-service — news, learning with a quiz, leave (manager → HR), my details and documents.
\ir _helpers.sql

-- staff (manager = manager) and staff2 (no manager) are employees; manager is one too.
-- Since 0184 every account already has an HR record; start from these.
delete from public.employees where profile_id in (:staff, :staff2, :manager);
insert into public.employees (full_name, job_title, start_date, status, profile_id) values
  ('Staff One', 'Agent', current_date - 100, 'active', :staff),
  ('Staff Two', 'Agent', current_date - 100, 'active', :staff2),
  ('Mana Ger', 'Team lead', current_date - 400, 'active', :manager);
update public.profiles set manager_id = :manager where id = :staff;
update public.profiles set manager_id = null where id = :staff2;
update auth.users set encrypted_password = extensions.crypt('AdminPass2026x', extensions.gen_salt('bf', 4)) where id = :staff;

select pg_temp.ok((select bool_and(relrowsecurity) from pg_class where oid in ('public.hr_news'::regclass, 'public.hr_news_reads'::regclass,
  'public.hr_courses'::regclass, 'public.hr_course_questions'::regclass, 'public.hr_course_assignments'::regclass, 'public.hr_leave_requests'::regclass)), 'all new tables have RLS');

select pg_temp.login(:staff);
select pg_temp.ok((select (public.my_employee() ->> 'full_name') = 'Staff One'), 'my details');
reset role;
select pg_temp.login(:customer);
select pg_temp.throws($$select public.my_employee()$$, '%forbidden%', 'customers are not employees');
reset role;

-- News: HR writes, employees read and confirm.
select pg_temp.login(:staff);
select pg_temp.throws($$select public.hr_news_save('{"title":"Hello","body":"x"}')$$, '%forbidden%', 'employees cannot post news');
reset role;
select pg_temp.login(:super);
select public.hr_news_save('{"title":"New office opens","body":"We move on Monday.","needs_ack":true}') as news \gset
select public.hr_news_save(jsonb_build_object('title', 'Future post', 'body', 'Later', 'published_at', now() + interval '2 days'));
reset role;
select pg_temp.login(:staff);
select pg_temp.ok((select count(*) from public.hr_news) = 1, 'employees see published news only');
select public.hr_news_ack(:'news');
select pg_temp.ok((select count(*) from public.hr_news_reads where news_id = :'news') = 1, 'read confirmed');
reset role;

-- Learning: course with two questions, assigned to staff.
select pg_temp.login(:super);
select public.hr_course_save(jsonb_build_object('title', 'Data protection', 'url', 'https://learn.example.com/dp', 'pass_mark', 100,
  'questions', jsonb_build_array(jsonb_build_object('question', 'May you share passwords?', 'options', jsonb_build_array('Yes', 'No'), 'correct', 1),
                                 jsonb_build_object('question', 'Lock your screen when?', 'options', jsonb_build_array('Never', 'Always when away'), 'correct', 1)))) as course \gset
select pg_temp.throws(format($$select public.hr_course_save(jsonb_build_object('title', 'Bad', 'url', 'http://x.com'))$$), '%invalid_request%', 'https link required');
select pg_temp.ok(public.hr_course_assign(:'course', array[:staff, :staff2]::uuid[], current_date + 14) = 2, 'assigned to two employees');
reset role;
select pg_temp.login(:staff);
select id as asg from public.hr_course_assignments where profile_id = :staff \gset
select pg_temp.ok((select count(*) from public.hr_course_questions) = 0, 'employees cannot read the answers table');
select pg_temp.ok(not (public.my_course(:'asg') -> 'questions' -> 0 ? 'correct'), 'my course has questions without answers');
select pg_temp.throws(format($$select public.my_course_complete(%L, '{}', true)$$, :'asg'), '%invalid_transition%', 'start the training first');
select public.my_course_start(:'asg');
select (public.my_course(:'asg') -> 'questions' -> 0 ->> 'id') as q1, (public.my_course(:'asg') -> 'questions' -> 1 ->> 'id') as q2 \gset
select pg_temp.throws(format($$select public.my_course_complete(%L, jsonb_build_object(%L, 1, %L, 1), false)$$, :'asg', :'q1', :'q2'), '%invalid_request%', 'completion must be confirmed');
select pg_temp.throws(format($$select public.my_course_complete(%L, jsonb_build_object(%L, 1), true)$$, :'asg', :'q1'), '%invalid_request%', 'every question answered');
select pg_temp.ok((public.my_course_complete(:'asg', jsonb_build_object(:'q1', 0, :'q2', 1), true) ->> 'passed')::boolean = false, 'one wrong answer: not passed (pass mark 100)');
select pg_temp.ok((public.my_course_complete(:'asg', jsonb_build_object(:'q1', 1, :'q2', 1), true) ->> 'score')::integer = 100, 'all right: passed');
select pg_temp.ok((select status = 'completed' and attempts = 2 from public.hr_course_assignments where id = :'asg'), 'completed after two attempts');
select pg_temp.ok((select count(*) from public.hr_course_assignments) = 1, 'employees see only their own assignments');
reset role;

-- Leave: staff → manager → HR; staff2 (no manager) → HR directly.
select pg_temp.login(:staff);
select pg_temp.throws($$select public.leave_request(jsonb_build_object('kind', 'holiday', 'start_date', current_date - 5, 'end_date', current_date - 4))$$, '%invalid_request%', 'no holiday in the past');
select public.leave_request(jsonb_build_object('kind', 'holiday', 'start_date', current_date + 7, 'end_date', current_date + 13, 'reason', 'Family visit')) as lv \gset
select pg_temp.throws($$select public.leave_request(jsonb_build_object('kind', 'day_off', 'start_date', current_date + 8, 'end_date', current_date + 8))$$, '%invalid_request%', 'overlapping request refused');
select pg_temp.ok((select status = 'pending_manager' and manager_id = 'aaaaaaaa-0000-0000-0000-000000000002' and days = 5 from public.hr_leave_requests where id = :'lv'), 'goes to the manager, 5 working days');
select pg_temp.ok(((public.my_leave_summary() ->> 'waiting')::numeric = 5 or extract(year from current_date + 7) <> extract(year from current_date)) and (public.my_leave_summary() ->> 'allowance')::numeric = 20, 'summary: allowance and waiting days');
reset role;
select pg_temp.login(:staff2);
select pg_temp.throws(format($$select public.leave_manager_decide(%L, true)$$, :'lv'), '%not_found%', 'only their manager decides');
select public.leave_request(jsonb_build_object('kind', 'sick', 'start_date', current_date - 1, 'end_date', current_date - 1)) as lv2 \gset
select pg_temp.ok((select status = 'pending_hr' from public.hr_leave_requests where id = :'lv2'), 'no manager: straight to HR');
select pg_temp.ok((select count(*) from public.hr_leave_requests) = 1, 'employees see only their own requests');
reset role;
select pg_temp.login(:manager);
select pg_temp.throws(format($$select public.leave_manager_decide(%L, false, '')$$, :'lv'), '%invalid_request%', 'rejecting needs a reason');
select public.leave_manager_decide(:'lv', true, 'Enjoy');
reset role;
select pg_temp.ok((select status = 'pending_hr' and manager_at is not null from public.hr_leave_requests where id = :'lv'), 'manager approved → HR');
select pg_temp.login(:super);
select public.leave_hr_decide(:'lv', true, null);
select public.leave_hr_decide(:'lv2', false, 'Please send the doctor note');
reset role;
select pg_temp.ok((select status from public.hr_leave_requests where id = :'lv') = 'approved' and (select status from public.hr_leave_requests where id = :'lv2') = 'rejected', 'HR gives the final answer');
select pg_temp.login(:staff);
select pg_temp.ok(((public.my_leave_summary() ->> 'used')::numeric = 5 or extract(year from current_date + 7) <> extract(year from current_date)), 'approved days are used');
select public.leave_cancel(:'lv');
select pg_temp.ok((select status from public.hr_leave_requests where id = :'lv') = 'cancelled', 'future approved leave can be cancelled');
reset role;

-- My documents: only mine.
insert into public.documents (profile_id, kind, title, file_path, mime, size_bytes) values
  (:staff, 'contract', 'Employment contract', 'staff/' || :staff || '/' || gen_random_uuid() || '.pdf', 'application/pdf', 1000),
  (:staff2, 'contract', 'Other contract', 'staff/' || :staff2 || '/' || gen_random_uuid() || '.pdf', 'application/pdf', 1000);
select id as doc2 from public.documents where profile_id = :staff2 limit 1 \gset
select pg_temp.login(:staff);
select pg_temp.ok((select count(*) from public.my_documents()) = 1, 'I see my documents only');
select pg_temp.throws(format($$select public.my_document_path(%L)$$, :'doc2'), '%not_found%', 'not someone else''s file');
select pg_temp.ok((select count(*) from public.documents) = 0, 'the documents table itself stays HR only');
reset role;
