-- 0137: online payment gaps — testers only in test mode, staff resolve "needs review", sales report counts online payments.
\ir _helpers.sql

select lower(email) as c1mail from auth.users where id = :customer \gset
select lower(email) as c2mail from auth.users where id = :customer2 \gset

-- testers list: Super Admin only, checked
select pg_temp.login(:manager);
select pg_temp.throws($$select public.admin_set_online_payment_testers(array['a@b.co'])$$, 'forbidden%', 'a manager cannot set testers');
reset role;
select pg_temp.login(:super);
select pg_temp.throws($$select public.admin_set_online_payment_testers(array['not an email'])$$, 'invalid_request%', 'a wrong email is refused');
select pg_temp.throws($$select public.admin_set_online_payment_testers(array(select 'x' || g || '@t.co' from generate_series(1, 21) g))$$, 'invalid_request%', 'at most 20 testers');
select public.admin_set_online_payment_testers(array[upper(:'c1mail'), ' ' || :'c1mail' || ' ']) as testers \gset
select pg_temp.ok(:'testers' = format('{%s}', :'c1mail'), 'emails are cleaned (lower case, no spaces, no duplicates)');
select public.admin_set_online_payment(true, 'chapa', true);
reset role;

-- an order for each customer
set role service_role;
create temp table t_g1 as select public.create_order_for_user(:customer, pg_temp.order_payload(gen_random_uuid(), jsonb_build_array(
  jsonb_build_object('type', 'product', 'product_id', :perfume, 'quantity', 1)))) as r;
create temp table t_g2 as select public.create_order_for_user(:customer2, pg_temp.order_payload(gen_random_uuid(), jsonb_build_array(
  jsonb_build_object('type', 'product', 'product_id', :perfume, 'quantity', 1)))) as r;
reset role;
select r ->> 'order_id' as g1 from t_g1 \gset
select r ->> 'order_id' as g2 from t_g2 \gset
select total_etb as total from public.orders where id = :'g1' \gset

-- test mode: only the tester sees / can start online payment
select pg_temp.login(:customer2);
select pg_temp.ok(not public.online_payment_for_me(), 'test mode: a customer who is not a tester is not offered online payment');
select pg_temp.throws(format($$select public.customer_start_online_payment(%L)$$, :'g2'), 'online_payment_off%', 'test mode: a non-tester cannot start it');
reset role;
select pg_temp.login(:customer);
select pg_temp.ok(public.online_payment_for_me(), 'test mode: the tester is offered online payment');
select public.customer_start_online_payment(:'g1') as a1 \gset
reset role;
-- live mode: everyone
select pg_temp.login(:super);
select public.admin_set_online_payment(true, 'chapa', false);
reset role;
select pg_temp.login(:customer2);
select pg_temp.ok(public.online_payment_for_me(), 'live mode: every customer is offered online payment');
select public.customer_start_online_payment(:'g2') as a2 \gset
reset role;

-- wrong amounts → needs review
set role service_role;
select public.confirm_online_payment('chapa', :'a1'::jsonb ->> 'tx_ref', 'G-1', :total - 5) as r1 \gset
select public.confirm_online_payment('chapa', :'a2'::jsonb ->> 'tx_ref', 'G-2', :total + 5) as r2 \gset
reset role;
select pg_temp.ok(:'r1' = 'needs_review' and :'r2' = 'needs_review', 'both are kept for review');
select id as t1 from public.payment_transactions where tx_ref = :'a1'::jsonb ->> 'tx_ref' \gset
select id as t2 from public.payment_transactions where tx_ref = :'a2'::jsonb ->> 'tx_ref' \gset

-- who may resolve
select pg_temp.login(:customer);
select pg_temp.throws(format($$select public.admin_resolve_online_payment(%L, 'confirm', 'ok')$$, :'t1'), 'forbidden%', 'customers cannot resolve');
reset role;
select pg_temp.login(:manager);
select pg_temp.throws(format($$select public.admin_resolve_online_payment(%L, 'confirm', '  ')$$, :'t1'), 'note_required%', 'a note is required');
select pg_temp.throws(format($$select public.admin_resolve_online_payment(%L, 'maybe', 'x')$$, :'t1'), 'invalid_decision%', 'unknown decision refused');
-- confirm: order paid online, by this staff member
select public.admin_resolve_online_payment(:'t1', 'confirm', 'Customer paid 5 ETB less, accepted') as d1 \gset
select pg_temp.throws(format($$select public.admin_resolve_online_payment(%L, 'refunded', 'x')$$, :'t1'), 'already_reviewed%', 'cannot be decided twice');
reset role;
select pg_temp.ok(:'d1' = 'paid' and (select status = 'confirmed' and payment_status = 'verified' and payment_method = 'online'
  and payment_verified_by = :manager from public.orders where id = :'g1'), 'confirm: the order is confirmed, paid online, by the staff member');
select pg_temp.ok((select status = 'paid' and resolution_note like 'Customer paid%' and resolved_by = :manager from public.payment_transactions where id = :'t1'), 'the decision and note are kept');
select pg_temp.ok(exists (select 1 from public.notifications_outbox where event_type = 'payment_verified' and dedupe_key = 'payment_online:' || :'t1'), 'the usual "payment verified" message is sent');
select pg_temp.ok(exists (select 1 from public.audit_logs where action = 'payment_online_confirm'), 'confirm is in the activity log');

-- an order that is no longer payable cannot be confirmed; refunded instead
update public.orders set status = 'cancelled' where id = :'g2';
select pg_temp.login(:manager);
select pg_temp.throws(format($$select public.admin_resolve_online_payment(%L, 'confirm', 'x')$$, :'t2'), 'invalid_transition%', 'a cancelled order cannot be confirmed');
select public.admin_resolve_online_payment(:'t2', 'refunded', 'Refunded in the Chapa dashboard') as d2 \gset
reset role;
select pg_temp.ok(:'d2' = 'refunded' and (select status = 'refunded' from public.payment_transactions where id = :'t2'), 'marked as refunded');
set role service_role;
select public.confirm_online_payment('chapa', :'a2'::jsonb ->> 'tx_ref', 'G-2', :total) as late \gset
reset role;
select pg_temp.ok(:'late' = 'refunded' and (select status = 'cancelled' from public.orders where id = :'g2'), 'a refunded payment is never applied later');

-- sales report counts online payments
select pg_temp.login(:super);
select public.admin_sales_report(current_date - 1, current_date + 1) as rep \gset
reset role;
select pg_temp.ok((:'rep'::jsonb -> 'totals' ->> 'paid_online')::numeric >= :total
  and (:'rep'::jsonb -> 'totals' ->> 'paid_online_count')::int >= 1
  and (:'rep'::jsonb -> 'totals' ->> 'cash_in')::numeric >= (:'rep'::jsonb -> 'totals' ->> 'paid_online')::numeric,
  'sales report: online payments counted, also in "money in"');
select pg_temp.ok(jsonb_path_exists(:'rep'::jsonb, '$.by_day[*].online'), 'sales report: online per day');

select pg_temp.login(:super);
select public.admin_set_online_payment(false, 'none', true);
select public.admin_set_online_payment_testers('{}');
reset role;
