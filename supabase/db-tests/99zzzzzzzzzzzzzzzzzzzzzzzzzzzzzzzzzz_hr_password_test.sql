-- 0176: HR portal password and HR sessions (only HR there; sign-ins end only sessions of the same kind).
\ir _helpers.sql

-- staff has HR access; their admin password is known.
insert into public.profile_permissions (profile_id, permission_key, access) values (:staff, 'hr.manage', 'edit') on conflict do nothing;
update auth.users set encrypted_password = extensions.crypt('AdminPass2026x', extensions.gen_salt('bf', 4)) where id = :staff;
insert into auth.sessions (id, user_id, created_at, updated_at, aal) values
  ('5e550000-0000-0000-0000-00000000000a', :staff, now(), now(), 'aal2'),   -- admin, this browser
  ('5e550000-0000-0000-0000-00000000000b', :staff, now(), now(), 'aal2'),   -- admin, another browser
  ('5e550000-0000-0000-0000-00000000000c', :staff, now(), now(), 'aal2'),   -- HR, this browser
  ('5e550000-0000-0000-0000-00000000000d', :staff, now(), now(), 'aal2');   -- HR, another browser
create function pg_temp.as_session(p_user uuid, p_session uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated', 'aal', 'aal2', 'session_id', p_session)::text, false);
  set role authenticated;
end $$;

select pg_temp.ok((select bool_and(relrowsecurity) from pg_class where oid in ('private.hr_passwords'::regclass, 'private.hr_sessions'::regclass)), 'HR password tables have RLS');

-- Setting the HR password (admin session).
select pg_temp.as_session(:staff, '5e550000-0000-0000-0000-00000000000a');
select pg_temp.throws($$select public.set_hr_password('wrong-one', 'HrPortalPass2026')$$, '%invalid_request%', 'needs the right admin password');
select pg_temp.throws($$select public.set_hr_password('AdminPass2026x', 'AdminPass2026x')$$, '%invalid_request%', 'must differ from the admin password');
select pg_temp.throws($$select public.set_hr_password('AdminPass2026x', 'short')$$, '%invalid_request%', 'must be strong');
select public.set_hr_password('AdminPass2026x', 'HrPortalPass2026');
select pg_temp.ok((public.my_admin_context() ->> 'hr_password_at') is not null and (public.my_admin_context() ->> 'hr_session')::boolean = false, 'the admin context shows the HR password is set');
select pg_temp.throws($$select public.hr_password_check('x', 'y')$$, '%permission denied%', 'the password check is server only');
reset role;

select pg_temp.ok(public.hr_password_check((select email from auth.users where id = 'aaaaaaaa-0000-0000-0000-000000000003'), 'HrPortalPass2026') = :staff, 'the HR password signs in to HR');
select pg_temp.ok(public.hr_password_check((select email from auth.users where id = 'aaaaaaaa-0000-0000-0000-000000000003'), 'AdminPass2026x') is null, 'the admin password does not');
select pg_temp.ok(public.hr_mark_session('5e550000-0000-0000-0000-00000000000c', :staff) and public.hr_mark_session('5e550000-0000-0000-0000-00000000000d', :staff), 'HR sessions recorded');
select pg_temp.ok(not public.hr_mark_session('5e550000-0000-0000-0000-00000000000c', :staff2), 'not for someone else''s session');

-- An HR session has HR only.
select pg_temp.as_session(:staff, '5e550000-0000-0000-0000-00000000000c');
select pg_temp.ok(private.has_permission('hr.manage'), 'HR session: HR permission');
select pg_temp.ok(not private.has_permission('orders.manage') and not private.can_view('orders.view_all'), 'HR session: nothing else');
select pg_temp.ok(private.current_role_key() is null, 'HR session: no role');
select pg_temp.ok((public.my_admin_context() -> 'permissions') = '["hr.manage"]'::jsonb and (public.my_admin_context() ->> 'hr_session')::boolean, 'HR session context: hr.manage only');
select pg_temp.throws($$select public.set_hr_password('AdminPass2026x', 'OtherHrPass2026')$$, '%forbidden%', 'the HR password is not changed from the HR portal');
-- Signing in to HR ends the other HR session only.
select pg_temp.ok(public.end_my_other_sessions() = 1, 'HR sign-in ends one session');
reset role;
select pg_temp.ok((select string_agg(right(id::text, 1), '' order by id) from auth.sessions where user_id = :staff) = 'abc', 'the admin sessions stay, the other HR session ended');

-- Signing in to admin ends the other admin session but not HR.
select pg_temp.as_session(:staff, '5e550000-0000-0000-0000-00000000000a');
select pg_temp.ok(private.has_permission('hr.manage') and private.current_role_key() = 'staff', 'admin session keeps its role and permissions');
select pg_temp.ok(public.end_my_other_sessions() = 1, 'admin sign-in ends one session');
reset role;
select pg_temp.ok((select string_agg(right(id::text, 1), '' order by id) from auth.sessions where user_id = :staff) = 'ac', 'the HR session stays');

-- A new HR password signs out the HR portal; the Super Admin can remove it.
select pg_temp.as_session(:staff, '5e550000-0000-0000-0000-00000000000a');
select public.set_hr_password('AdminPass2026x', 'NewHrPortalPass2026');
reset role;
select pg_temp.ok((select string_agg(right(id::text, 1), '' order by id) from auth.sessions where user_id = :staff) = 'a', 'changing the HR password ends the HR sessions');
select pg_temp.login(:staff);
select pg_temp.throws($$select * from public.admin_hr_password_list()$$, '%forbidden%', 'only the Super Admin lists HR passwords');
reset role;
select pg_temp.login(:super);
select pg_temp.ok((select count(*) from public.admin_hr_password_list() where profile_id = :staff) = 1, 'the Super Admin sees who has one');
select public.admin_clear_hr_password(:staff);
select pg_temp.ok((select count(*) from public.admin_hr_password_list() where profile_id = :staff) = 0, 'and removes it');
reset role;

delete from auth.sessions where user_id = :staff;
delete from public.profile_permissions where profile_id = :staff and permission_key = 'hr.manage';

-- HR session still reads staff profiles (for employees' sign-in accounts).
insert into public.profile_permissions (profile_id, permission_key, access) values (:staff, 'hr.manage', 'edit') on conflict do nothing;
insert into auth.sessions (id, user_id, created_at, updated_at, aal) values ('5e550000-0000-0000-0000-00000000000e', :staff, now(), now(), 'aal2');
select public.hr_mark_session('5e550000-0000-0000-0000-00000000000e', :staff);
select pg_temp.as_session(:staff, '5e550000-0000-0000-0000-00000000000e');
select pg_temp.ok((select count(*) from public.profiles where id = :staff2) = 1, 'HR session reads staff profiles');
reset role;
delete from auth.sessions where user_id = :staff;
delete from public.profile_permissions where profile_id = :staff and permission_key = 'hr.manage';
