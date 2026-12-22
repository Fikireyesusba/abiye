-- 0172: Careers — only careers.manage writes; visitors read open jobs (published, time reached, not closed) and the page.
\ir _helpers.sql

select pg_temp.ok((select relrowsecurity from pg_class where oid = 'public.job_posts'::regclass)
              and (select relrowsecurity from pg_class where oid = 'public.careers_page'::regclass), 'job_posts and careers_page have RLS');
select pg_temp.ok(exists (select 1 from public.role_permissions rp join public.admin_roles r on r.id = rp.role_id
                           where r.key = 'super_admin' and rp.permission_key = 'careers.manage'), 'Super Admin has careers.manage');
select pg_temp.ok((select public and file_size_limit = 52428800 and 'video/mp4' = any(allowed_mime_types) and not ('image/gif' = any(allowed_mime_types))
                     from storage.buckets where id = 'site-careers'), 'public site-careers bucket: 50 MB, pictures and MP4 / WebM');
select pg_temp.ok((select count(*) = 1 from public.careers_page), 'one Careers page row');

select pg_temp.login(:super);
insert into public.job_posts (slug, title, department, location, employment_type, description, apply_email, apply_url, is_published, published_at, closes_on) values
  ('courier-a1b2c3', 'Courier', 'Operations', 'Addis Ababa', 'full_time', 'Deliver orders from shops to the pick-up points.', 'jobs@example.com', null, true, now() - interval '1 hour', null),
  ('closing-today-d4e5f6', 'Closing today', 'Sales', 'Remote', 'contract', 'Still open until the end of today.', null, 'https://forms.example.com/apply', true, now() - interval '2 days', (now() at time zone 'Europe/Warsaw')::date),
  ('closed-job-a7b8c9', 'Closed job', 'Sales', 'Remote', 'part_time', 'Applications closed yesterday for this one.', null, null, true, now() - interval '9 days', (now() at time zone 'Europe/Warsaw')::date - 1),
  ('draft-job-0a1b2c', 'Draft job', 'Engineering', 'Remote', 'internship', 'Not ready to publish yet, still writing.', null, null, false, now() - interval '1 hour', null),
  ('later-job-3d4e5f', 'Later job', 'Engineering', 'Remote', 'full_time', 'Goes live tomorrow morning for visitors.', null, null, true, now() + interval '1 day', null);
select pg_temp.throws($$insert into public.job_posts (slug, title, department, location, description, employment_type) values ('bad-type', 'Bad type', 'Ops', 'Addis', 'A job with an unknown job type.', 'volunteer')$$,
  '%job_posts_employment_type_check%', 'job type: full-time, part-time, contract or internship only');
select pg_temp.throws($$insert into public.job_posts (slug, title, department, location, description, apply_url) values ('bad-link', 'Bad link', 'Ops', 'Addis', 'A job with a javascript link.', 'javascript:alert(1)')$$,
  '%job_posts_apply_url_check%', 'application link: https:// only');
select pg_temp.throws($$insert into public.job_posts (slug, title, department, location, description, apply_email) values ('bad-mail', 'Bad mail', 'Ops', 'Addis', 'A job with a broken email address.', 'not an email')$$,
  '%job_posts_apply_email_check%', 'apply email: a valid address');
select pg_temp.throws($$update public.careers_page set hero_path = '../secret.mp4' where id$$, '%careers_page_hero_path_check%', 'background: only careers/<uuid> files');
update public.careers_page set heading = 'Work with us' where id;
select pg_temp.ok((select heading from public.careers_page) = 'Work with us', 'admin edits the Careers page');
select pg_temp.ok((select count(*) = 5 from public.job_posts), 'admin sees every job (drafts, scheduled, closed)');
reset role;

set role anon;
select pg_temp.ok((select array_agg(title order by published_at desc) = array['Courier', 'Closing today'] from public.job_posts),
  'visitors see only open jobs (no draft, no scheduled, none closed before today)');
select pg_temp.ok((select heading from public.careers_page) = 'Work with us', 'visitors read the Careers page');
select pg_temp.throws($$insert into public.job_posts (slug, title, department, location, description) values ('anon-job', 'Anon job', 'Ops', 'Addis', 'A visitor tries to post a job.')$$,
  'permission denied%', 'visitors cannot post jobs (no grant)');
select pg_temp.throws($$update public.careers_page set heading = 'Hacked' where id$$, 'permission denied%', 'visitors cannot change the page');
reset role;

select pg_temp.login(:staff);
select pg_temp.ok((select count(*) = 2 from public.job_posts), 'staff without careers.manage see only open jobs');
update public.job_posts set title = 'Hacked' where slug = 'courier-a1b2c3';
update public.careers_page set heading = 'Hacked' where id;
delete from public.job_posts where slug = 'courier-a1b2c3';
select pg_temp.throws($$insert into public.job_posts (slug, title, department, location, description) values ('staff-job', 'Staff job', 'Ops', 'Addis', 'Staff without the permission try.')$$,
  '%row-level security%', 'staff without careers.manage cannot post jobs');
reset role;
select pg_temp.ok((select title from public.job_posts where slug = 'courier-a1b2c3') = 'Courier' and (select heading from public.careers_page) = 'Work with us',
  'their changes did nothing');
rollback;
