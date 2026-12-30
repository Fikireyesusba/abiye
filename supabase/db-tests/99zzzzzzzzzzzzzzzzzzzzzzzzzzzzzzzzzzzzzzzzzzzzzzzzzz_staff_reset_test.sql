-- 0196: the server's lookup for staff password resets — active office staff only, never apps or customers.
\ir _helpers.sql

select pg_temp.ok(not has_function_privilege('anon', 'public.staff_reset_account(text)', 'execute')
                  and not has_function_privilege('authenticated', 'public.staff_reset_account(text)', 'execute'), 'service role only');
select (select email from auth.users where id = :staff) as staff_email, (select email from auth.users where id = :customer) as cust_email \gset
select pg_temp.ok((public.staff_reset_account(upper(:'staff_email')) ->> 'user_id')::uuid = :staff, 'staff found by email (any letter case)');
select pg_temp.ok(public.staff_reset_account(:'staff_email') ? 'has_totp' and public.staff_reset_account(:'staff_email') ->> 'role' is not null, 'role and authenticator flag');
select pg_temp.ok(public.staff_reset_account(:'cust_email') is null, 'customers: nothing');
select pg_temp.ok(public.staff_reset_account('nobody@example.com') is null, 'unknown email: nothing');
update public.profiles set role_id = (select id from public.admin_roles where key = 'courier') where id = :staff;
select pg_temp.ok(public.staff_reset_account(:'staff_email') is null, 'couriers use the app reset instead');
update public.profiles set role_id = (select id from public.admin_roles where key = 'staff'), is_active = false where id = :staff;
select pg_temp.ok(public.staff_reset_account(:'staff_email') is null, 'switched-off accounts: nothing');
rollback;
