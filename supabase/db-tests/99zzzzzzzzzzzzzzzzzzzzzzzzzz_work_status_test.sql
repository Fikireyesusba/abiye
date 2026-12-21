-- 0163: work status (Available / Break / Meeting / Lunch), working-hours log, report; duty is not an admin action.
\ir _helpers.sql
insert into public.profile_permissions (profile_id, permission_key) values (:staff, 'orders.update_fulfillment') on conflict do nothing;
update public.profiles set on_duty = false where on_duty;
select coalesce(max(id), 0) as a0 from public.audit_logs \gset
select coalesce(max(id), 0) as n0 from public.notifications_outbox \gset

-- going on duty: Available + an open "on_duty" period; no generic "profiles" admin action (security group)
select pg_temp.login(:staff);
select public.staff_set_duty(true);
reset role;
select pg_temp.ok((select work_status = 'available' and work_status_since is not null from public.profiles where id = :staff), 'on duty → Available');
select pg_temp.ok((select count(*) = 1 from public.staff_work_log where profile_id = :staff and ended_at is null and status = 'on_duty' and set_by = 'self'),
  'on duty: an open on-duty period in the log');
select pg_temp.ok(not exists (select 1 from public.audit_logs where entity_type = 'profiles' and id > :a0), 'duty switch is not logged as a profile change (no security alert)');
select pg_temp.ok(not exists (select 1 from public.notifications_outbox where id > :n0 and event_type = 'admin_action' and payload ->> 'entity_type' = 'profiles'),
  'no admin_action message for going on duty');

-- break: the on-duty period ends, a break starts; not given new work
select pg_temp.login(:staff);
select public.staff_set_work_status('break');
reset role;
select pg_temp.ok((select work_status from public.profiles where id = :staff) = 'break', 'status Break');
select pg_temp.ok((select count(*) from public.staff_work_log where profile_id = :staff) = 2
  and (select status from public.staff_work_log where profile_id = :staff and ended_at is null) = 'break', 'break period started, on-duty period closed');
select pg_temp.ok(private.pick_on_duty_staff('order') is distinct from :staff::uuid, 'on a break: not picked for new orders');
select pg_temp.ok(exists (select 1 from public.audit_logs where action = 'work_status_set' and metadata ->> 'status' = 'break'), 'status change is in the activity log');

-- back to Available: picked again
select pg_temp.login(:staff);
select public.staff_set_work_status('available');
reset role;
select pg_temp.ok((select status from public.staff_work_log where profile_id = :staff and ended_at is null) = 'on_duty', 'Available again: on-duty period');

-- bad status refused
select pg_temp.login(:staff);
select pg_temp.throws($$select public.staff_set_work_status('nap')$$, '%invalid_request%', 'unknown status refused');
reset role;

-- choosing a status while off duty starts the duty
select pg_temp.login(:staff);
select public.staff_set_duty(false);
reset role;
select pg_temp.ok((select work_status is null from public.profiles where id = :staff)
  and not exists (select 1 from public.staff_work_log where profile_id = :staff and ended_at is null), 'off duty: no status, nothing open');
select pg_temp.login(:staff);
select public.staff_set_work_status('meeting');
reset role;
select pg_temp.ok((select on_duty and work_status = 'meeting' from public.profiles where id = :staff), 'Meeting while off duty → on duty in a meeting');

-- the log cannot be written directly
select pg_temp.login(:staff);
select pg_temp.throws($$insert into public.staff_work_log (profile_id, status) values (auth.uid(), 'lunch')$$, '%permission denied%', 'staff cannot write the log');
select pg_temp.throws($$update public.staff_work_log set ended_at = now() where true$$, '%permission denied%', 'staff cannot edit the log');
-- report: own rows yes, everyone's no
select pg_temp.ok((select count(*) from public.staff_work_report(current_date - 1, current_date + 1, :staff::uuid)) = 4, 'own report: 4 periods (' || (select string_agg(status, ',') from public.staff_work_report(current_date - 1, current_date + 1, :staff::uuid)) || ')');
select pg_temp.throws($$select * from public.staff_work_report(current_date, current_date)$$, '%forbidden%', 'staff cannot see everyone''s hours');
select pg_temp.ok((select count(*) from public.staff_work_log where profile_id <> auth.uid()) = 0, 'RLS: only own log rows');
reset role;

-- Super Admin (staff.duty_manage): everyone, filtered by status; range checked
select pg_temp.login(:super);
select pg_temp.ok((select count(*) from public.staff_work_report(current_date - 1, current_date + 1, null, 'break')) = 1, 'manager report filtered by Break');
select pg_temp.ok((select bool_and(user_id is not null and minutes >= 0) from public.staff_work_report(current_date - 1, current_date + 1)), 'report has User ID and minutes');
select pg_temp.throws($$select * from public.staff_work_report(current_date, current_date - 1)$$, '%invalid_request%', 'reversed range refused');
select public.admin_log_export('work_hours', '{"rows": 1}');
reset role;
select pg_temp.ok(exists (select 1 from public.audit_logs where action = 'export_work_hours'), 'working hours Excel download is recorded');
