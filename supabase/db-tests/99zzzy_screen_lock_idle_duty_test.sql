-- 0095: screen lock with a PIN (does not change duty) and off duty after 3 hours without activity.
\ir _helpers.sql
create function pg_temp.login_session(p_user uuid, p_session uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated', 'aal', 'aal2', 'session_id', p_session)::text, false);
  set role authenticated;
end $$;
insert into auth.sessions (id, user_id) values ('11111111-1111-4111-8111-111111111111', :staff), ('22222222-2222-4222-8222-222222222222', :staff);
set role anon;
select pg_temp.throws($$select count(*) from private.staff_lock_pins$$, null, 'PINs cannot be read through the API (anon)');
reset role;
select pg_temp.login(:staff);
select pg_temp.throws($$select count(*) from private.staff_lock_pins$$, null, 'PINs cannot be read by signed-in users');
reset role;
select pg_temp.login_session(:staff, '11111111-1111-4111-8111-111111111111');
select pg_temp.throws($$select public.staff_lock_screen()$$, 'pin_not_set', 'cannot lock without a PIN');
select pg_temp.throws($$select public.staff_set_lock_pin('1234')$$, 'weak_pin', '1234 is refused');
select pg_temp.throws($$select public.staff_set_lock_pin('7777')$$, 'weak_pin', '7777 is refused');
select pg_temp.throws($$select public.staff_set_lock_pin('12a4')$$, 'weak_pin', 'letters are refused');
select public.staff_set_lock_pin('2580');
select public.staff_set_duty(true);
-- 0096: changing the PIN needs the current one
select pg_temp.ok((public.staff_set_lock_pin('3691') ->> 'wrong_current')::boolean, 'changing without the current PIN is refused');
select pg_temp.ok((public.staff_set_lock_pin('3691', '1111') ->> 'attempts_left')::int = 3, 'wrong current PIN: counted');
select pg_temp.ok((public.staff_set_lock_pin('3691', '2580') ->> 'ok')::boolean, 'right current PIN: changed');
select pg_temp.ok((public.staff_set_lock_pin('2580', '3691') ->> 'ok')::boolean, 'changed back');
select pg_temp.ok((public.my_admin_context() ->> 'has_lock_pin')::boolean and not (public.my_admin_context() ->> 'locked')::boolean, 'PIN set, not locked');
select public.staff_lock_screen();
select pg_temp.ok((public.my_admin_context() ->> 'locked')::boolean, 'locked');
reset role;
select pg_temp.throws($$select private.require_permission('orders.view_assigned')$$, '%screen_locked%', 'admin functions are refused while locked');
select pg_temp.ok((select on_duty from public.profiles where id = :staff), 'locking does not change duty');
-- a new sign-in (another session) is not locked
select pg_temp.login_session(:staff, '22222222-2222-4222-8222-222222222222');
select pg_temp.ok(not (public.my_admin_context() ->> 'locked')::boolean, 'a new sign-in starts unlocked');
reset role;
select pg_temp.login_session(:staff, '11111111-1111-4111-8111-111111111111');
select pg_temp.ok((public.staff_unlock_screen('9999') ->> 'attempts_left')::int = 4, 'wrong PIN: 4 tries left');
select pg_temp.ok((public.staff_unlock_screen('2580') ->> 'ok')::boolean, 'right PIN accepted');
select pg_temp.ok(not (public.my_admin_context() ->> 'locked')::boolean, 'right PIN unlocks');
select public.staff_lock_screen();
select public.staff_unlock_screen('1111') from generate_series(1, 4);
select pg_temp.ok((public.staff_unlock_screen('1111') ->> 'signed_out')::boolean, '5 wrong PINs → signed out');
reset role;
select pg_temp.ok(not (select on_duty from public.profiles where id = :staff) and (select screen_locked_session from public.profiles where id = :staff) is null,
  '… and off duty');
-- 3 hours without activity → off duty, and no new work
update public.profiles set on_duty = true, on_duty_since = now() - interval '5 hours', last_active_at = now() - interval '3 hours 1 minute' where id = :staff;
select pg_temp.ok(private.pick_on_duty_staff('order') is distinct from :staff::uuid, 'idle staff get no new work');
select pg_temp.login(:staff2);
select public.staff_heartbeat();
reset role;
select pg_temp.ok(not (select on_duty from public.profiles where id = :staff), '3 hours without activity → off duty');
select pg_temp.ok((select count(*) from public.audit_logs where action = 'duty_off_idle') = 1, 'in the Activity log');
update public.profiles set on_duty = true, on_duty_since = now() - interval '5 hours', last_active_at = now() - interval '2 hours' where id = :staff;
select private.expire_idle_duty();
select pg_temp.ok((select on_duty from public.profiles where id = :staff), 'active in the last 3 hours → stays on duty');
select pg_temp.ok((select count(*) from public.audit_logs where action in ('screen_pin_set', 'screen_locked', 'screen_unlocked', 'screen_unlock_failed')) = 7, 'lock events in the Activity log');
select pg_temp.login(:staff);
select pg_temp.throws($$select * from public.staff_account_emails()$$, '%permission denied%', 'staff emails: server only');
reset role;
select pg_temp.ok((select count(*) from public.staff_account_emails() where id = :staff) = 1, 'staff emails for the Staff page');
-- 0096: current password check (server only)
update auth.users set encrypted_password = extensions.crypt('Right-Password-1', extensions.gen_salt('bf', 4)) where id = :staff;
select pg_temp.ok(public.verify_password(:staff, 'Right-Password-1') and not public.verify_password(:staff, 'wrong'), 'current password is checked');
select pg_temp.login(:staff);
select pg_temp.throws($$select public.verify_password(auth.uid(), 'x')$$, '%permission denied%', 'password check: server only');
reset role;
-- 0097: two-step status for the Staff page in one query (server only)
insert into auth.mfa_factors (user_id, status) values (:staff, 'verified'), (:staff2, 'unverified');
select pg_temp.ok((select count(*) from public.staff_two_step_users() where id in (:staff, :staff2)) = 1, 'two-step status: only finished setups');
select pg_temp.login(:staff);
select pg_temp.throws($$select * from public.staff_two_step_users()$$, '%permission denied%', 'two-step status: server only');
reset role;
rollback;
