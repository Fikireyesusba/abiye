-- 0190: one email + password for every portal, and each portal keeps its own session.
--
--   * HR portal and Service portal sign in with the account's normal password (the same one as the Admin / OCS
--     portal). The separate portal passwords (0176, 0180) and "Portal sign-ins" are removed. Wrong passwords
--     count towards the normal sign-in lock (Admin → Security → Locked accounts), whichever portal they were typed in.
--   * Every portal session is recorded with its portal: 'hr', 'service', 'admin' (operations address) or 'ocs'
--     (staff address). Signing in to one portal ends only older sessions of THAT portal (one device per portal),
--     so a person can be signed in to the Admin or OCS portal, the HR portal and the Service portal at once.
-- Re-runnable.

-- ---- Sessions: admin and OCS sessions are recorded too.
alter table private.portal_sessions drop constraint if exists portal_sessions_portal_check;
alter table private.portal_sessions add constraint portal_sessions_portal_check check (portal in ('service', 'admin', 'ocs'));

create or replace function public.portal_mark_session(p_session uuid, p_user uuid, p_portal text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_portal not in ('hr', 'service', 'admin', 'ocs') or not exists (select 1 from auth.sessions s where s.id = p_session and s.user_id = p_user) then
    return false;
  end if;
  if p_portal = 'hr' then
    insert into private.hr_sessions (session_id, profile_id) values (p_session, p_user) on conflict (session_id) do nothing;
  else
    insert into private.portal_sessions (session_id, profile_id, portal) values (p_session, p_user, p_portal) on conflict (session_id) do nothing;
  end if;
  return true;
end;
$$;
revoke all on function public.portal_mark_session(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.portal_mark_session(uuid, uuid, text) to service_role;
drop function if exists public.mark_portal_session(uuid, uuid, text);

-- ---- No more separate portal passwords.
drop function if exists public.portal_password_check(text, text, text);
drop function if exists public.portal_access_list();
drop function if exists public.portal_set_password(uuid, text);
drop function if exists public.portal_unlock(uuid, text);
drop function if exists public.portal_remove(uuid, text);
drop function if exists private.require_portal_manager();
drop table if exists private.portal_login_failures;
drop table if exists private.portal_passwords;
drop table if exists private.hr_passwords;
delete from public.role_permissions where permission_key = 'portal_access.manage';
delete from public.profile_permissions where permission_key = 'portal_access.manage';
delete from public.admin_permissions where key in ('portal_access.manage');

-- CHECK: should return true
-- select not exists (select 1 from pg_proc where proname = 'portal_password_check')
--    and not exists (select 1 from pg_tables where schemaname = 'private' and tablename = 'portal_passwords')
--    and pg_get_constraintdef((select oid from pg_constraint where conname = 'portal_sessions_portal_check')) like '%ocs%';
