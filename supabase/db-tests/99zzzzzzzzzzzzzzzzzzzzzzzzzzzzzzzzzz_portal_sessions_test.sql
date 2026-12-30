-- 0176, 0180, 0190: one password for every portal; HR, Service, Admin and OCS sessions are separate kinds, so
-- signing in to one portal ends only older sessions of that same portal.
\ir _helpers.sql

insert into public.profile_permissions (profile_id, permission_key, access) values (:staff, 'hr.manage', 'edit') on conflict do nothing;
insert into auth.sessions (id, user_id, created_at, updated_at, aal) values
  ('5e550000-0000-0000-0000-00000000000a', :staff, now(), now(), 'aal2'),   -- OCS, this browser
  ('5e550000-0000-0000-0000-00000000000b', :staff, now(), now(), 'aal2'),   -- OCS, another browser
  ('5e550000-0000-0000-0000-00000000000c', :staff, now(), now(), 'aal2'),   -- HR, this browser
  ('5e550000-0000-0000-0000-00000000000d', :staff, now(), now(), 'aal2'),   -- HR, another browser
  ('5e550000-0000-0000-0000-00000000000e', :staff, now(), now(), 'aal2'),   -- service, another browser
  ('5e550000-0000-0000-0000-00000000000f', :staff, now(), now(), 'aal2');   -- service, this browser
create function pg_temp.as_session(p_user uuid, p_session uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated', 'aal', 'aal2', 'session_id', p_session)::text, false);
  set role authenticated;
end $$;

-- No separate portal passwords any more.
select pg_temp.ok(to_regprocedure('public.portal_password_check(text,text,text)') is null and to_regclass('private.portal_passwords') is null
                  and to_regclass('private.hr_passwords') is null and not exists (select 1 from public.admin_permissions where key = 'portal_access.manage'),
  'no portal passwords or "Portal sign-ins" (one password for all portals)');
select pg_temp.ok((select bool_and(relrowsecurity) from pg_class where oid in ('private.portal_sessions'::regclass, 'private.hr_sessions'::regclass)), 'session tables have RLS');

-- Recording sessions: server only, own sessions only, known portals only.
select pg_temp.throws($$set role authenticated; select public.portal_mark_session(gen_random_uuid(), gen_random_uuid(), 'hr')$$, '%permission denied%', 'marking a session is server only');
reset role;
select pg_temp.ok(public.portal_mark_session('5e550000-0000-0000-0000-00000000000a', :staff, 'ocs') and public.portal_mark_session('5e550000-0000-0000-0000-00000000000b', :staff, 'ocs')
  and public.portal_mark_session('5e550000-0000-0000-0000-00000000000c', :staff, 'hr') and public.portal_mark_session('5e550000-0000-0000-0000-00000000000d', :staff, 'hr')
  and public.portal_mark_session('5e550000-0000-0000-0000-00000000000e', :staff, 'service') and public.portal_mark_session('5e550000-0000-0000-0000-00000000000f', :staff, 'service'),
  'OCS, HR and service sessions recorded');
select pg_temp.ok(not public.portal_mark_session('5e550000-0000-0000-0000-00000000000c', :staff2, 'hr'), 'not for someone else''s session');
select pg_temp.ok(not public.portal_mark_session('5e550000-0000-0000-0000-00000000000a', :staff, 'courier'), 'only the four portals');
select pg_temp.ok(private.session_kind('5e550000-0000-0000-0000-00000000000a') = 'ocs' and private.session_kind('5e550000-0000-0000-0000-00000000000c') = 'hr'
                  and private.session_kind('5e550000-0000-0000-0000-00000000000f') = 'service', 'each session knows its portal');

-- What each session may do.
select pg_temp.as_session(:staff, '5e550000-0000-0000-0000-00000000000c');
select pg_temp.ok(private.has_permission('hr.manage') and not private.has_permission('orders.manage'), 'HR session: HR only');
select pg_temp.ok((public.my_admin_context() ->> 'hr_session')::boolean and not (public.my_admin_context() ->> 'service_session')::boolean, 'HR session context');
reset role;
-- 0198: careers.manage also works in an HR session (Careers is in the HR portal) — only for people who have it.
insert into auth.sessions (id, user_id, created_at, updated_at, aal) values ('ca7e0000-0000-0000-0000-000000000001', :super, now(), now(), 'aal2');
select public.portal_mark_session('ca7e0000-0000-0000-0000-000000000001', :super, 'hr') \gset
select pg_temp.as_session(:super, 'ca7e0000-0000-0000-0000-000000000001');
select pg_temp.ok(private.has_permission('careers.manage') and private.can_view('careers.manage') and not private.has_permission('orders.manage')
                  and (public.my_admin_context() -> 'permissions') ? 'careers.manage' and not (public.my_admin_context() -> 'permissions') ? 'orders.manage', 'HR session: careers.manage for the Super Admin, still nothing else');
reset role;
select pg_temp.as_session(:staff, '5e550000-0000-0000-0000-00000000000c');
select pg_temp.ok(not private.has_permission('careers.manage') and not (public.my_admin_context() -> 'permissions') ? 'careers.manage', 'HR session: no careers.manage without the permission');
reset role;
delete from auth.sessions where id = 'ca7e0000-0000-0000-0000-000000000001';
select pg_temp.as_session(:staff, '5e550000-0000-0000-0000-00000000000a');
select pg_temp.ok(not (public.my_admin_context() ->> 'hr_session')::boolean and not (public.my_admin_context() ->> 'service_session')::boolean, 'OCS session is a normal admin portal session');
reset role;

-- Signing in ends only older sessions of the same portal.
select pg_temp.as_session(:staff, '5e550000-0000-0000-0000-00000000000c');
select pg_temp.ok(public.end_my_other_sessions() = 1, 'HR sign-in ends only the other HR session');
reset role;
select pg_temp.as_session(:staff, '5e550000-0000-0000-0000-00000000000f');
select pg_temp.ok((public.my_admin_context() ->> 'service_session')::boolean, 'service session context');
select pg_temp.ok(public.end_my_other_sessions() = 1, 'service sign-in ends only the other service session');
reset role;
select pg_temp.as_session(:staff, '5e550000-0000-0000-0000-00000000000a');
select pg_temp.ok(public.end_my_other_sessions() = 1, 'OCS sign-in ends only the other OCS session');
reset role;
select pg_temp.ok((select string_agg(right(id::text, 1), '' order by id) from auth.sessions where user_id = :staff) = 'acf', 'OCS, HR and service sessions live side by side');

-- The Super Admin: Admin (operations), HR and Service at once.
insert into auth.sessions (id, user_id, created_at, updated_at, aal) values
  ('5e550000-0000-0000-0000-0000000000a1', :super, now(), now(), 'aal2'),
  ('5e550000-0000-0000-0000-0000000000a2', :super, now(), now(), 'aal2'),
  ('5e550000-0000-0000-0000-0000000000a3', :super, now(), now(), 'aal2'),
  ('5e550000-0000-0000-0000-0000000000a4', :super, now(), now(), 'aal2');
select public.portal_mark_session('5e550000-0000-0000-0000-0000000000a1', :super, 'admin'), public.portal_mark_session('5e550000-0000-0000-0000-0000000000a2', :super, 'hr'),
       public.portal_mark_session('5e550000-0000-0000-0000-0000000000a3', :super, 'service') \gset
select pg_temp.as_session(:super, '5e550000-0000-0000-0000-0000000000a1');
select pg_temp.ok(public.end_my_other_sessions() = 0, 'Admin sign-in: HR and Service stay signed in');
reset role;
select pg_temp.as_session(:super, '5e550000-0000-0000-0000-0000000000a2');
select pg_temp.ok(public.end_my_other_sessions() = 0, 'HR sign-in: Admin and Service stay signed in');
reset role;
select pg_temp.as_session(:super, '5e550000-0000-0000-0000-0000000000a4');
select pg_temp.ok(public.end_my_other_sessions() = 0, 'an unmarked (app) sign-in does not end any portal session');
reset role;
select pg_temp.ok((select count(*) from auth.sessions where user_id = :super and id::text like '5e550000-%') = 4, 'all four still alive');
