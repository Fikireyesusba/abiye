-- 0090: staff teams (departments).
\ir _helpers.sql
select pg_temp.ok((select string_agg(name, ',' order by sort_order) from public.staff_teams where is_builtin) = 'Engineering,Operations,Courier,Shops', 'four built-in teams');
select pg_temp.ok(not exists (select 1 from public.profiles where team_id is null), 'every staff member is in a team');
select pg_temp.ok((select t.key from public.profiles p join public.staff_teams t on t.id = p.team_id where p.id = :super) = 'engineering',
  '0091: Super Admins are in Engineering');
update public.profiles set role_id = (select id from public.admin_roles where key = 'courier') where id = :staff2;
insert into auth.users (id, email, email_confirmed_at) values ('77777777-0000-0000-0000-000000000001', 'newcourier@gmail.com', now());
insert into public.profiles (id, full_name, role_id) values ('77777777-0000-0000-0000-000000000001', 'New Courier', (select id from public.admin_roles where key = 'courier'));
select pg_temp.ok((select t.key from public.profiles p join public.staff_teams t on t.id = p.team_id where p.id = '77777777-0000-0000-0000-000000000001') = 'courier',
  'a new courier joins the Courier team');
-- staff.manage only
select pg_temp.login(:staff);
select pg_temp.throws($$select public.admin_save_team(null, 'Hackers')$$, 'forbidden', 'without staff.manage: cannot add teams');
reset role;
select pg_temp.login(:super);
select public.admin_save_team(null, 'Customer service', 'Phones and chats') as cs \gset
select pg_temp.throws($$select public.admin_save_team(null, 'customer SERVICE')$$, 'invalid_request', 'team names are unique');
select public.admin_set_staff_team(:staff, :'cs'::bigint);
select pg_temp.ok((select team_id from public.profiles where id = :staff) = :'cs'::bigint, 'staff member moved to the new team');
select pg_temp.throws(format($$select public.admin_delete_team(%s)$$, (select id from public.staff_teams where key = 'operations')), 'invalid_request', 'built-in teams cannot be removed');
select public.admin_save_team((select id from public.staff_teams where key = 'operations'), 'Shop operations');
select public.admin_delete_team(:'cs'::bigint);
reset role;
select pg_temp.ok((select team_id from public.profiles where id = :staff) is null and (select is_active from public.profiles where id = :staff),
  'team removed: its people keep their access, without a team');
select pg_temp.ok((select name from public.staff_teams where key = 'operations') = 'Shop operations', 'built-in team renamed');
select pg_temp.ok((select count(*) from public.audit_logs where action in ('team_created', 'staff_team_set', 'team_updated', 'team_deleted')) >= 4, 'every team change in the Activity log');
set role anon;
select pg_temp.throws($$select * from public.staff_teams$$, '%permission denied%', 'visitors cannot read teams');
reset role;
rollback;
