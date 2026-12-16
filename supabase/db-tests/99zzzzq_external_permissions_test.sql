-- 0123: couriers and shop users only get courier / shop permissions; staff only staff permissions.
\ir _helpers.sql
update public.profiles set role_id = (select id from public.admin_roles where key = 'courier') where id = :staff2;

select pg_temp.ok((select audience from public.admin_permissions where key = 'deliveries.own') = 'courier'
  and (select audience from public.admin_permissions where key = 'partner.own') = 'shop'
  and (select audience from public.admin_permissions where key = 'orders.view_all') = 'staff', 'permissions have an audience');
select pg_temp.ok((select audience from public.admin_roles where key = 'courier') = 'courier'
  and (select audience from public.admin_roles where key = 'partner') = 'shop'
  and (select audience from public.admin_roles where key = 'manager') = 'staff', 'sets have an audience');
select pg_temp.ok(not exists (select 1 from public.role_permissions rp join public.admin_roles r on r.id = rp.role_id
  join public.admin_permissions ap on ap.key = rp.permission_key where r.key <> 'super_admin' and ap.audience <> r.audience), 'no mixed grants left');
select pg_temp.throws($$update public.admin_roles set audience = 'courier' where key = 'manager'$$, '%admin_roles_external_builtin%', 'only the built-in Courier / Partner shop sets are external');

select pg_temp.login(:super);
select pg_temp.throws(format('select public.admin_set_member_permissions(%L, %L)', :staff2, '{orders.view_all}'), 'permission_audience%', 'courier: no staff permission personally');
select public.admin_set_member_permissions(:staff2, '{deliveries.own}');
select pg_temp.ok(exists (select 1 from public.profile_permissions where profile_id = :staff2 and permission_key = 'deliveries.own'), 'courier: courier permission personally');
select pg_temp.throws(format('select public.admin_set_member_permissions(%L, %L)', :staff2, '{partner.own}'), 'permission_audience%', 'courier: no shop permission');
select pg_temp.throws(format('select public.admin_set_member_permissions(%L, %L)', :manager, '{deliveries.own}'), 'permission_audience%', 'staff: no courier permission');
select pg_temp.throws(format('select public.admin_save_role(%s::smallint, %L, null, %L)', (select id from public.admin_roles where key = 'courier'), 'Courier', '{deliveries.own,orders.view_all}'),
  'permission_audience%', 'Courier set: no staff permission');
select pg_temp.throws(format('select public.admin_save_role(%s::smallint, %L, null, %L)', (select id from public.admin_roles where key = 'manager'), 'Manager', '{dashboard.view,partner.own}'),
  'permission_audience%', 'staff set: no shop permission');
select pg_temp.throws($$select public.admin_save_role(null, 'Rider plus', null, '{deliveries.own}')$$, 'permission_audience%', 'new sets are staff sets');
select pg_temp.throws(format('select public.admin_set_staff_role(%L, %L, true)', :staff2, 'manager'), 'permission_audience%', 'courier cannot be moved into a staff set');
select pg_temp.throws(format('select public.admin_set_staff_role(%L, %L, true)', :manager, 'courier'), 'permission_audience%', 'staff cannot be moved into the Courier set');
select public.admin_set_staff_role(:staff2, 'courier', true);
select pg_temp.ok(true, 'courier stays in the Courier set');
reset role;

rollback;
