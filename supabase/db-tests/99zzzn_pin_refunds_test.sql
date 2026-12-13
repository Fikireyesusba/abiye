-- 0081: delivery PIN as soon as the payment is verified; refunds (Super Admin); courier / shop bonus & deduction.
\ir _helpers.sql
-- These checks are about the content of customer messages; the 0089 email cut-off (no order / payment emails) is tested in 99zzzt.
alter table public.notifications_outbox disable trigger notifications_outbox_customer_email_filter;
update public.profiles set role_id = (select id from public.admin_roles where key = 'courier') where id = :staff2;
set role service_role;
create temp table t_o as select public.create_order_for_user(:customer, pg_temp.order_payload(gen_random_uuid(),
  jsonb_build_array(jsonb_build_object('type', 'product', 'product_id', '20000000-0000-0000-0000-000000000007', 'quantity', 2)), 'delivery')) as r;
reset role;
select r ->> 'order_id' as oid from t_o \gset
update public.orders set status = 'confirmed', payment_status = 'verified', payment_verified_at = now() where id = :'oid'::uuid;
select pg_temp.ok((select delivery_code ~ '^[0-9]{4}$' and courier_id is null from public.orders where id = :'oid'::uuid),
  'payment verified: the customer has a delivery PIN even before a courier is assigned');
select total_etb as total from public.orders where id = :'oid'::uuid \gset

-- refunds: Super Admin only
select pg_temp.login(:manager);
select pg_temp.throws(format($$select public.admin_refund_order(%L, 100, 'cash', 'damaged', 'Broken box')$$, :'oid'), 'forbidden', 'managers cannot refund');
reset role;
select pg_temp.login(:super);
select pg_temp.throws(format($$select public.admin_refund_order(%L, %s, 'cash', 'damaged', 'Too much')$$, :'oid', :total + 1), 'invalid_amount', 'cannot refund more than was paid');
select pg_temp.throws(format($$select public.admin_refund_order(%L, 100, 'cash', 'damaged', 'x')$$, :'oid'), 'invalid_reason', 'a refund needs a reason');
select public.admin_refund_order(:'oid'::uuid, 300, 'wallet', 'wrong_item', 'Black charger instead of white', null);
select public.admin_refund_order(:'oid'::uuid, 200, 'bank_transfer', 'damaged', 'Second one broken', 'FT-REF-1');
reset role;
select pg_temp.ok((select refunded_etb = 500 and payment_status = 'verified' from public.orders where id = :'oid'::uuid)
                  and (select wallet_balance_etb >= 300 from public.customer_accounts where id = :customer)
                  and (select count(*) from public.wallet_ledger where order_id = :'oid'::uuid and kind = 'refund' and amount_etb = 300) = 1,
  'two refunds: 500 refunded (order stays paid), 300 added to the customer''s balance');
select pg_temp.ok((select count(*) from public.notifications_outbox where event_type = 'order_refunded' and payload ->> 'order_id' = :'oid') = 2
                  and (select count(*) from public.notifications_outbox where event_type = 'customer_order_refunded' and payload ->> 'order_id' = :'oid') = 2,
  'office (Telegram) and customer (email) told of each refund');
select pg_temp.login(:customer);
select pg_temp.ok((select count(*) from public.order_refunds where order_id = :'oid'::uuid) = 2, 'the customer sees their refunds');
reset role;
select pg_temp.login(:super);
select pg_temp.ok((select sum(amount_etb) = 500 from public.admin_refunds(now() - interval '1 day', now() + interval '1 day') where order_id = :'oid'::uuid), 'refunds list (Excel / net revenue)');
select public.admin_log_export('refunds', '{"rows":2}');

-- courier bonus / deduction, settled with the payout; not counted as deliveries
select public.admin_adjust_earning('courier', :staff2, 50, 'Weekend bonus', null);
select public.admin_adjust_earning('courier', :staff2, -20, 'Broken item on order', 'et-10001');
select pg_temp.throws(format($$select public.admin_adjust_earning('courier', %L, 0, 'zero')$$, :staff2), 'invalid_amount', 'an adjustment cannot be 0');
select pg_temp.ok((select unpaid_etb = 30 and delivered_total = 0 from public.admin_couriers() where id = :staff2), 'courier: +50 −20 = 30 to pay, no deliveries counted');
reset role;
update public.courier_earnings set earned_at = earned_at - interval '40 days';
select pg_temp.login(:super);
create temp table t_pay as select public.admin_finance_pay('courier', :staff2, null, 30, 'CASH-ADJ') as r;
select pg_temp.ok((select (r ->> 'amount_etb')::numeric = 30 from t_pay), 'paid with the next payout');
reset role;
select pg_temp.login(:staff2);
select pg_temp.ok((select count(*) from public.courier_earnings where kind = 'adjustment') = 2
                  and (public.courier_me() ->> 'total_delivered')::int = 0
                  and (select count(*) from public.courier_notifications where kind = 'payout' and title like 'Bonus%') = 1,
  'the courier sees the bonus / deduction (and is told)');
reset role;
select pg_temp.login(:manager);
select pg_temp.throws(format($$select public.admin_adjust_earning('courier', %L, 10, 'no rights')$$, :staff2), 'forbidden', 'managers cannot adjust earnings');
reset role;
rollback;
