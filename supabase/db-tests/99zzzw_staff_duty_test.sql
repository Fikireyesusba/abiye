-- 0093: on / off duty + automatic assignment of paid orders and support tickets (rotation, least open first).
\ir _helpers.sql
-- two more staff who process orders and answer tickets
insert into auth.users (id, email, email_confirmed_at) values
  ('66666666-0000-0000-0000-000000000001', 'duty1@gmail.com', now()), ('66666666-0000-0000-0000-000000000002', 'duty2@gmail.com', now());
insert into public.profiles (id, full_name, role_id) select x.id, x.n, (select id from public.admin_roles where key = 'staff')
  from (values ('66666666-0000-0000-0000-000000000001'::uuid, 'Duty One'), ('66666666-0000-0000-0000-000000000002'::uuid, 'Duty Two')) x(id, n);
insert into public.profile_permissions (profile_id, permission_key) values
  ('66666666-0000-0000-0000-000000000001', 'support.manage'), ('66666666-0000-0000-0000-000000000002', 'support.manage');
update public.profiles set on_duty = false;

-- helper: a paid order
create or replace function pg_temp.paid_order() returns uuid language plpgsql as $f$
declare v jsonb;
begin
  set local role service_role;
  v := public.create_order_for_user('cccccccc-0000-0000-0000-000000000001', pg_temp.order_payload(gen_random_uuid(),
    jsonb_build_array(jsonb_build_object('type', 'product', 'product_id', '20000000-0000-0000-0000-000000000007', 'quantity', 1)), 'pickup'));
  reset role;
  update public.orders set status = 'confirmed', payment_status = 'verified', payment_verified_at = now() where id = (v ->> 'order_id')::uuid;
  return (v ->> 'order_id')::uuid;
end $f$;

-- nobody on duty: the order waits
select pg_temp.paid_order() as o1 \gset
select pg_temp.ok((select assigned_to from public.orders where id = :'o1'::uuid) is null, 'nobody on duty: the paid order waits unassigned');
-- a manager on duty is never auto-assigned
select pg_temp.login(:manager);
select public.staff_set_duty(true);
reset role;
select pg_temp.ok((select assigned_to from public.orders where id = :'o1'::uuid) is null, 'managers (and Super Admins) are not auto-assigned');
-- someone goes on duty: picks up the waiting order
select pg_temp.login('66666666-0000-0000-0000-000000000001');
select (public.staff_set_duty(true) ->> 'assigned')::int as got \gset
reset role;
select pg_temp.ok(:got >= 1 and (select assigned_to from public.orders where id = :'o1'::uuid) = '66666666-0000-0000-0000-000000000001',
  'going on duty picks up the waiting order');
-- second person on duty: rotation by fewest open orders
select pg_temp.login('66666666-0000-0000-0000-000000000002');
select public.staff_set_duty(true);
reset role;
select pg_temp.paid_order() as o2 \gset
select pg_temp.paid_order() as o3 \gset
select pg_temp.ok((select assigned_to from public.orders where id = :'o2'::uuid) = '66666666-0000-0000-0000-000000000002',
  'next paid order goes to the person with fewer open orders');
select pg_temp.ok((select count(distinct assigned_to) from public.orders where id in (:'o1'::uuid, :'o2'::uuid, :'o3'::uuid)) = 2,
  'orders are shared between the people on duty');
-- support ticket: on duty is not enough — only queue members who are available get tickets (0116, tested in 99zzzzk)
select pg_temp.login(:customer);
select public.customer_create_ticket('app', null, 'Great shop', 'Just saying thanks for the fast service') ->> 'ticket_id' as tk \gset
reset role;
select pg_temp.ok((select assigned_to from public.support_tickets where id = :'tk'::uuid) is null,
  'a new support ticket waits in the queue when nobody of the queue is available (on duty alone is not enough)');
-- off duty: no more new work; deactivated → off duty
select pg_temp.login('66666666-0000-0000-0000-000000000001');
select public.staff_set_duty(false);
reset role;
select pg_temp.paid_order() as o4 \gset
select pg_temp.ok((select assigned_to from public.orders where id = :'o4'::uuid) = '66666666-0000-0000-0000-000000000002', 'off duty: gets no new orders');
update public.profiles set is_active = false where id = '66666666-0000-0000-0000-000000000002';
select pg_temp.ok(not (select on_duty from public.profiles where id = '66666666-0000-0000-0000-000000000002'), 'a deactivated employee is off duty');
select pg_temp.ok((select count(*) from public.audit_logs where action in ('staff_duty_on', 'staff_duty_off', 'order_auto_assigned')) >= 5,
  'duty changes and assignments in the Activity log');
set role anon;
select pg_temp.throws($$select public.staff_set_duty(true)$$, '%permission denied%', 'visitors cannot');
reset role;
select pg_temp.login(:customer);
select pg_temp.throws($$select public.staff_set_duty(true)$$, 'forbidden', 'customers cannot go on duty');
reset role;
rollback;
