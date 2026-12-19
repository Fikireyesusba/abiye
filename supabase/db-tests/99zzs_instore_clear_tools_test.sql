-- In-store sales; clear activity / notifications after exporting; clear the reviewed list
\ir _helpers.sql
select (select stock_quantity from public.products where id = :charger) as stock0 \gset

-- in-store sales: no new ones (0147); a past one (made here as the database owner) can still be voided
select pg_temp.login(:manager);
select pg_temp.throws(format($$select public.admin_create_instore_sale(%L, 'cash')$$, jsonb_build_array(jsonb_build_object('product_id', :charger, 'quantity', 1))), '%permission denied%', 'recording an in-store sale is switched off');
reset role;
-- a past sale (claims of the manager, run as the owner)
create temp table t_sale as select public.admin_create_instore_sale(jsonb_build_array(jsonb_build_object('product_id', :charger, 'quantity', 2)), 'cash',
  null, null, 50, 'Paid at the counter', 'ee000000-0000-0000-0000-000000000001') as r;
select r ->> 'order_id' as sale_id from t_sale \gset
select pg_temp.ok((select o.channel = 'in_store' and o.status = 'completed' and o.payment_status = 'verified'
                   from public.orders o where o.id = (select (r ->> 'order_id')::uuid from t_sale)), 'a past in-store sale stays a paid, completed order');
select pg_temp.ok((select stock_quantity from public.products where id = :charger) = :stock0 - 2, 'stock taken');
select pg_temp.login(:staff);
select pg_temp.throws(format($$select public.admin_void_instore_sale(%L, 'x reason')$$, :'sale_id'), 'forbidden', 'staff without orders.manage cannot void');
reset role;
select pg_temp.login(:manager);
select public.admin_void_instore_sale(:'sale_id'::uuid, 'Customer returned it');
reset role;
select pg_temp.ok((select stock_quantity from public.products where id = :charger) = :stock0, 'voided: stock back');
select pg_temp.ok((select status = 'cancelled' and payment_status = 'refunded' from public.orders where id = (select (r ->> 'order_id')::uuid from t_sale)), 'voided: cancelled and refunded');

-- activity log: clear a range only after exporting it
select pg_temp.login(:super);
select pg_temp.throws($$select public.admin_clear_audit_range(current_date - 3, current_date)$$, 'invalid_request', 'not exported yet: refused');
select public.admin_log_export('activity', jsonb_build_object('from', (current_date - 10)::text, 'to', (now() at time zone 'Europe/Warsaw')::date::text, 'type', 'all', 'rows', 5));
select pg_temp.ok(public.admin_clear_audit_range(current_date - 3, (now() at time zone 'Europe/Warsaw')::date) >= 1, 'exported range cleared');
select pg_temp.ok(exists (select 1 from public.audit_logs where action = 'audit_cleared' and metadata ? 'from'), 'the clearing is recorded');
select pg_temp.ok(exists (select 1 from public.audit_logs where action = 'export_activity'), 'the export record is kept');
select pg_temp.throws($$select public.admin_clear_audit_range(current_date - 30, current_date)$$, 'invalid_request', 'a wider range than exported: refused');
reset role;
select pg_temp.login(:manager);
select pg_temp.throws($$select public.admin_clear_audit_range(current_date, current_date)$$, 'forbidden', 'managers cannot clear');
reset role;

-- notifications: same rule; waiting messages are kept
insert into public.notifications_outbox (event_type, dedupe_key, payload, status, sent_at) values ('test_message', 'clr:1', '{}', 'sent', now());
insert into public.notifications_outbox (event_type, dedupe_key, payload, status) values ('test_message', 'clr:2', '{}', 'pending');
select pg_temp.login(:super);
select pg_temp.ok((select count(*) from public.admin_notifications_export(current_date - 1, (now() at time zone 'Europe/Warsaw')::date)) >= 2, 'export rows');
select pg_temp.throws($$select public.admin_clear_notifications(current_date - 1, current_date)$$, 'invalid_request', 'not exported: refused');
select public.admin_log_export('notifications', jsonb_build_object('from', (current_date - 1)::text, 'to', (now() at time zone 'Europe/Warsaw')::date::text));
select public.admin_clear_notifications(current_date - 1, (now() at time zone 'Europe/Warsaw')::date);
reset role;
select pg_temp.ok(not exists (select 1 from public.notifications_outbox where dedupe_key = 'clr:1') and exists (select 1 from public.notifications_outbox where dedupe_key = 'clr:2'),
  'sent messages cleared, waiting ones kept');

-- reviewed list
select pg_temp.login(:super);
select public.admin_mark_security_reviewed('email', array['seen@example.com'], 'ok');
select public.admin_mark_security_reviewed('email', array['other@example.com'], 'ok');
select pg_temp.ok(public.admin_clear_reviewed_list('email', 'seen@example.com') = 1, 'one entry cleared from the list');
select pg_temp.ok(not exists (select 1 from public.admin_security_reviews(200) where subject = 'seen@example.com')
  and exists (select 1 from public.admin_security_reviews(200) where subject = 'other@example.com'), 'only that one leaves the list');
reset role;
select pg_temp.ok(private.reviewed_at('email', 'seen@example.com') is not null, 'the review still counts (no alert comes back)');
select pg_temp.login(:super);
select public.admin_clear_reviewed_list();
select pg_temp.ok(not exists (select 1 from public.admin_security_reviews(200)), 'whole list cleared');
reset role;
select pg_temp.login(:manager);
select pg_temp.throws($$select public.admin_clear_reviewed_list()$$, 'forbidden', 'needs security.manage');
reset role;
