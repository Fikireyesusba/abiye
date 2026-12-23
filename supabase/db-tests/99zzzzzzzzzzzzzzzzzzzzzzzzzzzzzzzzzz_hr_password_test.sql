-- 0176 + 0180: HR and Service portal passwords (set only by Super Admin / Engineering), locks, portal sessions.
\ir _helpers.sql

-- staff has HR access; staff2 is in Engineering-like role with portal_access.manage.
insert into public.profile_permissions (profile_id, permission_key, access) values (:staff, 'hr.manage', 'edit') on conflict do nothing;
update auth.users set encrypted_password = extensions.crypt('AdminPass2026x', extensions.gen_salt('bf', 4)) where id = :staff;
insert into auth.sessions (id, user_id, created_at, updated_at, aal) values
  ('5e550000-0000-0000-0000-00000000000a', :staff, now(), now(), 'aal2'),   -- admin, this browser
  ('5e550000-0000-0000-0000-00000000000b', :staff, now(), now(), 'aal2'),   -- admin, another browser
  ('5e550000-0000-0000-0000-00000000000c', :staff, now(), now(), 'aal2'),   -- HR, this browser
  ('5e550000-0000-0000-0000-00000000000d', :staff, now(), now(), 'aal2'),   -- HR, another browser
  ('5e550000-0000-0000-0000-00000000000f', :staff, now(), now(), 'aal2');   -- service portal
create function pg_temp.as_session(p_user uuid, p_session uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated', 'aal', 'aal2', 'session_id', p_session)::text, false);
  set role authenticated;
end $$;
create function pg_temp.check(p_user uuid, p_pw text, p_portal text) returns jsonb language sql as $$
  select public.portal_password_check((select email from auth.users where id = p_user), p_pw, p_portal)
$$;

select pg_temp.ok((select bool_and(relrowsecurity) from pg_class where oid in ('private.portal_passwords'::regclass, 'private.portal_login_failures'::regclass, 'private.hr_sessions'::regclass)), 'portal tables have RLS');
select pg_temp.ok(to_regprocedure('public.set_hr_password(text,text)') is null, 'people can no longer set their own HR password');

-- Only a portal manager sets it; the new password is returned once.
select pg_temp.as_session(:staff, '5e550000-0000-0000-0000-00000000000a');
select pg_temp.throws(format($$select public.portal_set_password(%L, 'hr')$$, :staff), '%forbidden%', 'not by the person themselves');
reset role;
select pg_temp.login(:super);
select public.portal_set_password(:staff, 'hr') as hrpw \gset
select public.portal_set_password(:staff, 'service') as svpw \gset
select pg_temp.ok(length(:'hrpw') >= 18 and :'hrpw' ~ '[a-z]' and :'hrpw' ~ '[0-9]', 'a strong random password');
select pg_temp.ok((select count(*) from public.portal_access_list() where profile_id = :staff and hr_set_at is not null and service_set_at is not null) = 1, 'listed with both sign-ins');
reset role;
select pg_temp.login(:customer);
select pg_temp.throws($$select * from public.portal_access_list()$$, '%forbidden%', 'customers: no list');
reset role;
select pg_temp.throws($$set role authenticated; select public.portal_password_check('x', 'y', 'hr')$$, '%permission denied%', 'the password check is server only');
reset role;

select pg_temp.ok((pg_temp.check(:staff, :'hrpw', 'hr') ->> 'user_id')::uuid = :staff, 'the HR password signs in to HR');
select pg_temp.ok(not (pg_temp.check(:staff, :'hrpw', 'service') ->> 'ok')::boolean, 'but not to the service portal');
select pg_temp.ok(not (pg_temp.check(:staff, 'AdminPass2026x', 'hr') ->> 'ok')::boolean, 'the admin password does not');
select pg_temp.ok((pg_temp.check(:staff, :'svpw', 'service') ->> 'ok')::boolean, 'the service password signs in to the service portal');

-- Sessions: HR has HR only; service sessions are their own kind.
select pg_temp.ok(public.portal_mark_session('5e550000-0000-0000-0000-00000000000c', :staff, 'hr') and public.portal_mark_session('5e550000-0000-0000-0000-00000000000d', :staff, 'hr')
  and public.portal_mark_session('5e550000-0000-0000-0000-00000000000f', :staff, 'service'), 'portal sessions recorded');
select pg_temp.ok(not public.portal_mark_session('5e550000-0000-0000-0000-00000000000c', :staff2, 'hr'), 'not for someone else''s session');
select pg_temp.as_session(:staff, '5e550000-0000-0000-0000-00000000000c');
select pg_temp.ok(private.has_permission('hr.manage') and not private.has_permission('orders.manage'), 'HR session: HR only');
select pg_temp.ok((public.my_admin_context() ->> 'hr_session')::boolean and not (public.my_admin_context() ->> 'service_session')::boolean, 'HR session context');
select pg_temp.ok(public.end_my_other_sessions() = 1, 'HR sign-in ends the other HR session only');
reset role;
select pg_temp.as_session(:staff, '5e550000-0000-0000-0000-00000000000f');
select pg_temp.ok((public.my_admin_context() ->> 'service_session')::boolean, 'service session context');
select pg_temp.ok(public.end_my_other_sessions() = 0, 'service sign-in ends no admin or HR session');
reset role;
select pg_temp.as_session(:staff, '5e550000-0000-0000-0000-00000000000a');
select pg_temp.ok(public.end_my_other_sessions() = 1, 'admin sign-in ends the other admin session only');
reset role;
select pg_temp.ok((select string_agg(right(id::text, 1), '' order by id) from auth.sessions where user_id = :staff) = 'acf', 'admin, HR and service sessions live side by side');

-- 3 wrong passwords in 10 minutes lock it, sign the person out of that portal and open a ticket.
select pg_temp.check(:staff, 'wrong-1', 'hr');
select pg_temp.check(:staff, 'wrong-2', 'hr');
select pg_temp.check(:staff, 'wrong-3', 'hr') as lockres \gset
select pg_temp.ok((:'lockres'::jsonb ->> 'locked')::boolean and (:'lockres'::jsonb ->> 'ticket') like 'REQ-%', 'locked after 3, with a ticket');
select pg_temp.ok((select count(*) from public.internal_tickets where number = (:'lockres'::jsonb ->> 'ticket') and kind = 'engineering' and requester_id = :staff) = 1, 'ticket for the technical team');
select pg_temp.ok((pg_temp.check(:staff, :'hrpw', 'hr') ->> 'locked')::boolean, 'even the right password is refused');
select pg_temp.ok((pg_temp.check(:staff, :'svpw', 'service') ->> 'ok')::boolean, 'the service portal sign-in is not locked');
select pg_temp.ok((select string_agg(right(id::text, 1), '' order by id) from auth.sessions where user_id = :staff) = 'af', 'locked: signed out of HR');

-- Engineering (portal_access.manage) unlocks; a reset gives a new password.
insert into public.profile_permissions (profile_id, permission_key, access) values (:staff2, 'portal_access.manage', 'edit') on conflict do nothing;
select pg_temp.login(:staff2);
select public.portal_unlock(:staff, 'hr');
reset role;
select pg_temp.ok((pg_temp.check(:staff, :'hrpw', 'hr') ->> 'ok')::boolean, 'unlocked: the same password works');
select pg_temp.login(:staff2);
select public.portal_set_password(:staff, 'hr') as hrpw2 \gset
select pg_temp.throws(format($$select public.portal_set_password(%L, 'hr')$$, :staff2), '%forbidden%', 'not your own (unless Super Admin)');
select public.portal_remove(:staff, 'service');
reset role;
select pg_temp.ok(not (pg_temp.check(:staff, :'hrpw', 'hr') ->> 'ok')::boolean and (pg_temp.check(:staff, :'hrpw2', 'hr') ->> 'ok')::boolean, 'reset: only the new password works');
select pg_temp.ok((select string_agg(right(id::text, 1), '' order by id) from auth.sessions where user_id = :staff) = 'a', 'removing the service sign-in signs out of the service portal');

delete from auth.sessions where user_id = :staff;
delete from public.profile_permissions where profile_id in (:staff, :staff2) and permission_key in ('hr.manage', 'portal_access.manage');

-- HR session still reads staff profiles (for employees' sign-in accounts).
insert into public.profile_permissions (profile_id, permission_key, access) values (:staff, 'hr.manage', 'edit') on conflict do nothing;
insert into auth.sessions (id, user_id, created_at, updated_at, aal) values ('5e550000-0000-0000-0000-00000000000e', :staff, now(), now(), 'aal2');
select public.portal_mark_session('5e550000-0000-0000-0000-00000000000e', :staff, 'hr');
select pg_temp.as_session(:staff, '5e550000-0000-0000-0000-00000000000e');
select pg_temp.ok((select count(*) from public.profiles where id = :staff2) = 1, 'HR session reads staff profiles');
reset role;
delete from auth.sessions where user_id = :staff;
delete from public.profile_permissions where profile_id = :staff and permission_key = 'hr.manage';
