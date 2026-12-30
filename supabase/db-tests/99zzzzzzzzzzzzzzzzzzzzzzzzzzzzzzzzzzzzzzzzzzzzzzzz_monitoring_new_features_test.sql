-- 0194: the monitoring numbers and alert IDs for ID checks, email verification, activation, account deletion,
-- service ticket targets and HR leave.
\ir _helpers.sql

select pg_temp.ok(not has_function_privilege('anon', 'private.metrics_more()', 'execute')
                  and not has_function_privilege('authenticated', 'private.metrics_full()', 'execute'), 'only the monitoring functions read them');

-- ID check waiting 2 days
insert into public.identity_checks (user_id, part, status, selfie_path, submitted_at)
values (:customer, 'selfie', 'pending', 'cccccccc-cccc-cccc-cccc-cccccccccc01/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa01.jpg', now() - interval '2 days');
-- an admin-created account never opened for 8 days
update auth.users set invited_at = now() - interval '8 days', last_sign_in_at = null where id = :customer2;
-- a leave request the manager approved 3 days ago
insert into public.hr_leave_requests (profile_id, full_name, kind, start_date, end_date, days, reason, status, manager_at)
values (:staff, 'Test Staff', 'sick', current_date + 10, current_date + 11, 2, 'e2e', 'pending_hr', now() - interval '3 days');
-- a self-deletion today
select private.audit('account_self_deleted', 'app_user', gen_random_uuid()::text, null, null, '{}'::jsonb);

select private.metrics_full() as f \gset
select pg_temp.ok((:'f'::jsonb ->> 'identity_checks_pending')::int >= 1, 'ID checks to review counted');
select pg_temp.ok((:'f'::jsonb -> 'alert_ids' -> 'identity_waiting_1d') ? (select member_id::text from public.customer_accounts where id = :customer),
  'ID check waiting a day: alert lists the User ID');
select pg_temp.ok((:'f'::jsonb ->> 'activations_pending')::int >= 1
                  and jsonb_array_length(:'f'::jsonb -> 'alert_ids' -> 'activation_waiting_7d') >= 1, 'never-activated account counted and alerted');
select pg_temp.ok((:'f'::jsonb ->> 'leave_pending_hr')::int >= 1
                  and jsonb_array_length(:'f'::jsonb -> 'alert_ids' -> 'leave_waiting_hr_2d') >= 1, 'leave waiting for HR counted and alerted');
select pg_temp.ok((:'f'::jsonb ->> 'accounts_deleted_today')::int >= 1 and (:'f'::jsonb ->> 'accounts_deleted_month')::int >= 1, 'account deletions counted');
select pg_temp.ok((:'f'::jsonb ->> 'email_unverified')::int >= 0 and :'f'::jsonb ? 'emails_verified_today' and :'f'::jsonb ? 'service_sla_breached',
  'email and ticket-target numbers present');
select pg_temp.ok((:'f'::jsonb -> 'alert_ids') ? 'payments_waiting_1h' and (:'f'::jsonb -> 'alert_ids') ? 'service_sla_breached'
                  and :'f'::jsonb ? 'alert_details' and :'f'::jsonb ? 'orders_by_status', 'old numbers and alerts kept, new alert IDs joined');
select pg_temp.ok((:'f'::jsonb -> 'alert_ids')::text not like '%@%', 'no email address in the alert IDs');
rollback;
