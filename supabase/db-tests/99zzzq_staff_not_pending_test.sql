-- 0084: staff logins never count as "waiting for approval" (Grafana count = Account approvals page).
\ir _helpers.sql
update public.customer_accounts set approval_status = 'pending', approved_at = null where id = :customer;
select pg_temp.login(:super);
select count(*) as page from public.admin_pending_customers() \gset
reset role;
select pg_temp.ok((public.metrics_snapshot() ->> 'accounts_pending_approval')::int = :page, 'Grafana count = Account approvals page (customer pending)');
-- the customer becomes a staff member → no longer waiting
insert into public.profiles (id, full_name, role_id) values (:customer, 'Now staff', (select id from public.admin_roles where key = 'staff'));
select pg_temp.ok((select approval_status from public.customer_accounts where id = :customer) = 'approved',
  'a customer who becomes staff is no longer waiting for approval');
select pg_temp.login(:super);
select count(*) as page2 from public.admin_pending_customers() \gset
reset role;
select pg_temp.ok((public.metrics_snapshot() ->> 'accounts_pending_approval')::int = :page2 and :page2 = :page - 1,
  'Grafana and the page both drop it');
-- a customer-account row made for an existing staff member starts approved
delete from public.customer_accounts where id = :staff;
insert into public.customer_accounts (id, approval_status) values (:staff, 'pending');
select pg_temp.ok((select approval_status from public.customer_accounts where id = :staff) = 'approved', 'a staff member''s customer row starts approved');
select pg_temp.ok((select count(*) from public.notifications_outbox where event_type = 'account_pending' and dedupe_key = 'account_pending:' || :'staff') = 0,
  'no "new account waiting" alert for staff');
rollback;
