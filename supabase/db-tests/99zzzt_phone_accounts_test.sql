-- 0089: phone accounts (no SMS yet), phone claimed only when confirmed, no order / payment emails, temporary password.
\ir _helpers.sql
-- a phone account is only created by the website server (app metadata), never by the public sign-up
select pg_temp.throws($$insert into auth.users (id, email, raw_user_meta_data) values
  ('88888888-0000-0000-0000-000000000001', '251955000555@phone.abiye.invalid', '{"phone":"+251955000555"}')$$,
  'email_domain_not_allowed', 'the public sign-up cannot use the phone-login address');
set role service_role;
select public.allow_phone_signup('251955000555@phone.abiye.invalid');
reset role;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('88888888-0000-0000-0000-000000000002', '251955000555@phone.abiye.invalid', now(),
   '{"full_name":"Phone Person","phone":"+251955000555","accepted_terms":"true"}');
select pg_temp.ok((select phone || '|' || approval_status from public.customer_accounts where id = '88888888-0000-0000-0000-000000000002') = '+251955000555|pending',
  'phone account (with the server''s one-time pass): phone stored, waits for staff approval');
select pg_temp.throws($$insert into auth.users (id, email) values ('88888888-0000-0000-0000-000000000009', '251955000555@phone.abiye.invalid')$$,
  '%', 'the pass works once');
set role anon;
select pg_temp.throws($$select public.allow_phone_signup('x@phone.abiye.invalid')$$, '%permission denied%', 'visitors cannot get a pass');
reset role;
set role service_role;
select pg_temp.ok(public.login_email_for_phone('+251955000555') = '251955000555@phone.abiye.invalid', 'sign in with the phone finds the account');
reset role;
set role anon;
select pg_temp.throws($$select public.login_email_for_phone('+251955000555')$$, '%permission denied%', 'visitors cannot look up logins');
reset role;
-- email sign-up: the phone is claimed only once the email is confirmed (nobody can block a number with a fake sign-up)
insert into auth.users (id, email, raw_user_meta_data) values
  ('88888888-0000-0000-0000-000000000003', 'squatter@gmail.com', '{"full_name":"Squatter","phone":"+251966000666"}');
select pg_temp.ok((select phone from public.customer_accounts where id = '88888888-0000-0000-0000-000000000003') is null
                  and not private.phone_in_use('+251966000666'), 'unconfirmed email sign-up does not take the phone');
update auth.users set email_confirmed_at = now() where id = '88888888-0000-0000-0000-000000000003';
select pg_temp.ok((select phone from public.customer_accounts where id = '88888888-0000-0000-0000-000000000003') = '+251966000666', 'confirmed: the phone is now theirs');
-- emails: no order / payment / printing / top-up emails; phone accounts get none; phone notifications still queued
delete from public.notifications_outbox;
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
values (:customer, 'https://fcm.googleapis.com/fcm/send/phone-test', repeat('B', 87), repeat('a', 22)) on conflict do nothing;
select private.enqueue_customer_email('customer_order_confirmed', 't1', :customer, '{}');
select private.enqueue_customer_email('customer_topup_verified', 't2', :customer, '{}');
select private.enqueue_customer_email('customer_ticket_update', 't3', :customer, '{}');
select private.enqueue_customer_email('customer_account_approved', 't4', '88888888-0000-0000-0000-000000000002', '{}');
select pg_temp.ok(not exists (select 1 from public.notifications_outbox where channel = 'email' and event_type in ('customer_order_confirmed', 'customer_topup_verified')),
  'no order / payment emails');
select pg_temp.ok(exists (select 1 from public.notifications_outbox where channel = 'push' and event_type = 'customer_order_confirmed'), 'phone notification still sent');
select pg_temp.ok(exists (select 1 from public.notifications_outbox where channel = 'email' and event_type = 'customer_ticket_update'), 'support replies still emailed');
select pg_temp.ok(not exists (select 1 from public.notifications_outbox where channel = 'email' and recipient_user_id = '88888888-0000-0000-0000-000000000002'),
  'phone accounts get no email at all');
-- temporary password: staff with customers.manage, recorded
select pg_temp.login(:staff);
select pg_temp.throws($$select public.admin_temporary_password('88888888-0000-0000-0000-000000000002')$$, 'forbidden', 'staff without customers.manage cannot');
reset role;
select pg_temp.login(:super);
select public.admin_temporary_password('88888888-0000-0000-0000-000000000002');
reset role;
select pg_temp.ok(exists (select 1 from public.audit_logs where action = 'temporary_password_set' and entity_id = '88888888-0000-0000-0000-000000000002'),
  'temporary password recorded in the Activity log');
rollback;
