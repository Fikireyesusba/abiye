-- 0094: duty board (staff.duty_manage, given by hand) and courier phone alerts.
\ir _helpers.sql
select pg_temp.ok(exists (select 1 from public.role_permissions rp join public.admin_roles r on r.id = rp.role_id where r.key = 'super_admin' and rp.permission_key = 'staff.duty_manage')
                  and not exists (select 1 from public.role_permissions rp join public.admin_roles r on r.id = rp.role_id where r.key <> 'super_admin' and rp.permission_key = 'staff.duty_manage'),
  'only the Super Admin has it by default (others get it by hand)');
update public.profiles set role_id = (select id from public.admin_roles where key = 'courier') where id = :staff2;
select pg_temp.login(:manager);
select pg_temp.throws($$select * from public.admin_duty_board()$$, 'forbidden', 'a manager without the permission cannot see the board');
reset role;
insert into public.profile_permissions (profile_id, permission_key) values (:manager, 'staff.duty_manage');
select pg_temp.login(:manager);
select pg_temp.ok((select count(*) from public.admin_duty_board() where id in (:staff, :staff2)) = 2, 'given by hand: sees employees and couriers');
select public.admin_set_duty(:staff, true);
select public.admin_set_duty(:staff2, true);
select pg_temp.ok((select on_duty from public.admin_duty_board() where id = :staff) and (select on_duty from public.admin_duty_board() where id = :staff2),
  'switched an employee and a courier on duty');
select public.admin_set_duty(:staff2, false);
reset role;
select pg_temp.ok((select on_duty from public.profiles where id = :staff) and not (select on_duty from public.courier_profiles where profile_id = :staff2),
  'employee duty on the profile, courier duty in the courier app');
select pg_temp.ok((select count(*) from public.audit_logs where action in ('duty_on_by_manager', 'duty_off_by_manager')) = 3, 'every change in the Activity log');
-- courier phone alerts
select pg_temp.login(:staff2);
select public.claim_push_device('https://fcm.googleapis.com/fcm/send/courier-phone', repeat('B', 87), repeat('a', 22));
reset role;
select pg_temp.ok((select count(*) from public.push_subscriptions where user_id = :staff2) = 1, 'a courier can turn on phone alerts');
insert into public.courier_notifications (courier_id, kind, title, body) values (:staff2, 'assigned', 'Ready for pickup — ET-1', 'Packed: collect it at the shop');
insert into public.courier_notifications (courier_id, kind, title) values (:staff2, 'payout', 'Paid');
select pg_temp.ok((select count(*) from public.notifications_outbox where channel = 'push' and event_type = 'courier_alert' and recipient_user_id = :staff2
                     and payload ->> 'title' = 'Ready for pickup — ET-1') = 1
                  and (select count(*) from public.notifications_outbox where event_type = 'courier_alert') = 1,
  'new delivery / ready for pickup → phone alert (other courier messages do not ring)');
rollback;
