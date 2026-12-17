-- 0136: online payment groundwork — switched off by default; only the server confirms; amount always from the database.
\ir _helpers.sql

select pg_temp.ok((select not enabled and provider = 'none' from public.online_payment_settings), 'online payment starts switched off');
select pg_temp.ok((select bool_and(relrowsecurity) from pg_class where oid in ('public.online_payment_settings'::regclass,
  'public.payment_transactions'::regclass, 'public.payment_webhook_events'::regclass)), 'RLS on the new tables');

-- an order of :customer waiting for payment
set role service_role;
create temp table t_op as select public.create_order_for_user(:customer, pg_temp.order_payload(gen_random_uuid(), jsonb_build_array(
  jsonb_build_object('type', 'product', 'product_id', :perfume, 'quantity', 1)))) as r;
reset role;
select r ->> 'order_id' as oid from t_op \gset
select total_etb as total from public.orders where id = :'oid' \gset

-- switched off: the customer cannot start
select pg_temp.login(:customer);
select pg_temp.throws(format($$select public.customer_start_online_payment(%L)$$, :'oid'), 'online_payment_off%', 'off: customers cannot pay online');
reset role;

-- only the Super Admin switches it; on needs a provider
select pg_temp.login(:manager);
select pg_temp.throws($$select public.admin_set_online_payment(true, 'chapa', true)$$, 'forbidden%', 'a manager cannot switch online payment');
reset role;
select pg_temp.login(:super);
select pg_temp.throws($$select public.admin_set_online_payment(true, 'none', true)$$, 'invalid_request%', 'on without a provider is refused');
select public.admin_set_online_payment(true, 'chapa', true);
select pg_temp.ok((select enabled and provider = 'chapa' and test_mode from public.online_payment_settings), 'Super Admin switched on (Chapa, test mode)');
select pg_temp.ok(exists (select 1 from public.audit_logs where action = 'online_payment_settings'), 'the switch is in the activity log');
-- test mode is for listed testers only (0137): both customers are testers here
reset role;
select lower(email) as c1mail from auth.users where id = :customer \gset
select lower(email) as c2mail from auth.users where id = :customer2 \gset
select pg_temp.login(:super);
select public.admin_set_online_payment_testers(array[:'c1mail', :'c2mail']);
reset role;

-- customers: not someone else's order; their own gets the database amount
select pg_temp.login(:customer2);
select pg_temp.throws(format($$select public.customer_start_online_payment(%L)$$, :'oid'), 'not_found%', 'not someone else''s order');
reset role;
select pg_temp.login(:customer);
select public.customer_start_online_payment(:'oid') as s1 \gset
select public.customer_start_online_payment(:'oid') as s2 \gset
select pg_temp.ok((:'s2'::jsonb ->> 'amount_etb')::numeric = :total and :'s2'::jsonb ->> 'provider' = 'chapa', 'amount = the order total from the database');
select pg_temp.ok((select count(*) = 0 from public.payment_transactions), 'customers cannot read payment records');
select pg_temp.throws($$insert into public.payment_transactions (order_id, provider, tx_ref, amount_etb, test_mode) values (gen_random_uuid(), 'chapa', 'ABY-HACK000001', 1, true)$$,
  'permission denied%', 'customers cannot write payment records');
select pg_temp.throws(format($$select public.confirm_online_payment('chapa', %L, 'X1', %s)$$, :'s2'::jsonb ->> 'tx_ref', :total), 'permission denied%', 'customers cannot confirm a payment');
reset role;
select pg_temp.ok((select status = 'cancelled' from public.payment_transactions where tx_ref = :'s1'::jsonb ->> 'tx_ref'), 'a newer attempt closes the older one');

-- server: webhook messages stored once
set role service_role;
select pg_temp.ok(public.record_payment_webhook('chapa', 'evt-1', :'s2'::jsonb ->> 'tx_ref', '{"a":1}'), 'first webhook message stored');
select pg_temp.ok(not public.record_payment_webhook('chapa', 'evt-1', :'s2'::jsonb ->> 'tx_ref', '{"a":1}'), 'the same message again is ignored');
-- wrong amount: kept for review, order not paid
select public.confirm_online_payment('chapa', :'s2'::jsonb ->> 'tx_ref', 'P-1', :total - 1) as wrong \gset
reset role;
select pg_temp.ok(:'wrong' = 'needs_review' and (select status = 'awaiting_payment' from public.orders where id = :'oid'), 'wrong amount: needs review, the order is NOT paid');
select pg_temp.ok(exists (select 1 from public.notifications_outbox where event_type = 'online_payment_review'), 'staff are alerted to check it');

-- a fresh attempt with the right amount pays the order, like a staff "Verify"
select pg_temp.login(:customer);
select public.customer_start_online_payment(:'oid') as s3 \gset
reset role;
set role service_role;
select public.confirm_online_payment('chapa', :'s3'::jsonb ->> 'tx_ref', 'P-2', :total, '{"status":"success"}') as good \gset
select public.confirm_online_payment('chapa', :'s3'::jsonb ->> 'tx_ref', 'P-2', :total) as again \gset
reset role;
select pg_temp.ok(:'good' = 'paid' and :'again' = 'already_paid', 'right amount: paid (a repeat changes nothing)');
select pg_temp.ok((select status = 'confirmed' and payment_status = 'verified' and payment_method = 'online' and payment_verified_at is not null
                     from public.orders where id = :'oid'), 'the order is confirmed and paid online');
select pg_temp.ok((select count(*) = 1 from public.notifications_outbox where event_type = 'payment_verified' and dedupe_key like 'payment_online:%'), 'the usual "payment verified" message is sent once');

-- paying an order that can no longer be paid → review, never applied twice
select pg_temp.login(:customer);
select pg_temp.throws(format($$select public.customer_start_online_payment(%L)$$, :'oid'), 'payment_not_allowed%', 'a paid order cannot be paid again');
reset role;

-- failed / cancelled attempt
set role service_role;
create temp table t_op2 as select public.create_order_for_user(:customer, pg_temp.order_payload(gen_random_uuid(), jsonb_build_array(
  jsonb_build_object('type', 'product', 'product_id', :perfume, 'quantity', 1)))) as r;
reset role;
select r ->> 'order_id' as oid2 from t_op2 \gset
select pg_temp.login(:customer);
select public.customer_start_online_payment(:'oid2') as s4 \gset
reset role;
set role service_role;
select public.fail_online_payment('chapa', :'s4'::jsonb ->> 'tx_ref', 'failed') as f \gset
reset role;
select pg_temp.ok(:'f' = 'failed' and (select status = 'awaiting_payment' from public.orders where id = :'oid2'), 'failed attempt: the order can still be paid by bank transfer');

-- staff with payments.view read the records; switched off again
select pg_temp.login(:super);
select pg_temp.ok((select count(*) >= 4 from public.payment_transactions), 'staff see the payment records');
select public.admin_set_online_payment(false, 'chapa', true);
reset role;
select pg_temp.ok((select not enabled from public.online_payment_settings), 'switched off again');
set role anon;
select pg_temp.ok((public.online_payment_status() ->> 'enabled')::boolean = false and public.online_payment_status() ->> 'provider' = 'chapa', 'anyone can see whether online payment is on (nothing more)');
reset role;
