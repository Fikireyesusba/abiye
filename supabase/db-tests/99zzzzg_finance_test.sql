-- 0104: Finance — twice-a-month net payments to shops and couriers; bank accounts; returns held; deductions settled first.
\ir _helpers.sql
alter table public.notifications_outbox disable trigger notifications_outbox_customer_email_filter;
update public.website_settings set value = value || '{"selling": true}' where key = 'marketplace';
update public.website_settings set value = value || '{"delivery_discounts": [], "free_delivery_threshold_etb": null}' where key = 'delivery';
update public.website_settings set value = value || '{"auto_assign": false}' where key = 'courier';

-- periods: the 15th and the last day of the month
select pg_temp.ok(private.period_end_for('2026-02-03') = '2026-02-15' and private.period_end_for('2026-02-16') = '2026-02-28'
                  and private.period_end_for('2028-02-29') = '2028-02-29' and private.period_end_for('2026-12-15') = '2026-12-15', 'pay periods end on the 15th and the last day');
select pg_temp.ok(private.last_closed_period() < (now() at time zone 'Europe/Warsaw')::date
                  and private.last_closed_period() = private.period_end_for(private.last_closed_period())
                  and private.period_end_for(private.last_closed_period() + 1) >= (now() at time zone 'Europe/Warsaw')::date, 'last ended period');

insert into public.partner_shops (id, name, zone_id, address_line, phone, sells, is_pickup, commission_pct) values
  ('5d000000-0000-0000-0000-00000000000f', 'Finance Shop', '40000000-0000-0000-0000-000000000001', 'Bole 10', '+251911000010', true, false, 10);
insert into public.products (id, slug, sku, name_en, name_am, category_id, price_etb, stock_quantity, status, shop_id, review_status, approved_at)
select '5e000000-0000-0000-0000-00000000000f', 'finance-shop-lamp', 'S-FN1', 'Lamp', 'Lamp', category_id, 500, 50, 'active', '5d000000-0000-0000-0000-00000000000f', 'approved', now()
  from public.products where id = :charger;

-- three shop orders: A (2 lamps → 900), B (1 → 450, returned later), C (1 → 450, this period)
create function pg_temp.shop_order(p_qty int) returns uuid language plpgsql as $$
declare v uuid;
begin
  set local role service_role;
  v := (public.create_order_for_user('cccccccc-0000-0000-0000-000000000001', pg_temp.order_payload(gen_random_uuid(), jsonb_build_array(
    jsonb_build_object('type', 'product', 'product_id', '5e000000-0000-0000-0000-00000000000f', 'quantity', p_qty)))) ->> 'order_id')::uuid;
  reset role;
  update public.orders set status = 'confirmed', payment_status = 'verified', payment_verified_at = now() where id = v;
  update public.order_shop_parts set status = 'collected', collected_at = now() where order_id = v;
  update public.orders set status = 'completed', delivered_at = now() where id = v;
  return v;
end $$;
select pg_temp.shop_order(2) as oa \gset
select pg_temp.shop_order(1) as ob \gset
update public.partner_earnings set earned_at = now() - interval '40 days' where shop_id = '5d000000-0000-0000-0000-00000000000f';
select pg_temp.shop_order(1) as oc \gset
select pg_temp.ok((select count(*) from public.partner_earnings where shop_id = '5d000000-0000-0000-0000-00000000000f' and kind = 'sale') = 3, 'three sales earned');
update public.orders set status = 'cancelled' where id = :'ob'::uuid;          -- returned after completion: held
update public.orders set refunded_etb = 50 where id = :'oa'::uuid;             -- refunded, nothing taken back from the shop: warning

select pg_temp.login(:super);
select public.admin_adjust_earning('partner', '5d000000-0000-0000-0000-00000000000f', -100, 'Defective lamp returned', null);   -- today: still deducted
create temp table t_ov as select e from jsonb_array_elements(public.admin_finance_overview() -> 'shops') e where e ->> 'id' = '5d000000-0000-0000-0000-00000000000f';
reset role;
select pg_temp.ok((select (e ->> 'due_etb')::numeric = 800 and (e ->> 'deductions_etb')::numeric = -100 and (e ->> 'later_etb')::numeric = 450
                          and jsonb_array_length(e -> 'lines') = 2 and e -> 'bank' = 'null'::jsonb from t_ov),
  'due 900 − 100 (deduction made after the period) = 800; this period''s 450 later; no bank yet');
select pg_temp.ok((select e -> 'held' ? (select order_number from public.orders where id = :'ob'::uuid) from t_ov), 'returned order: earning held');
select pg_temp.ok((select e -> 'refund_warnings' ? (select order_number from public.orders where id = :'oa'::uuid) from t_ov), 'warning: refunded but nothing taken back from the shop');

-- bank account
select pg_temp.login(:super);
select pg_temp.throws($$select public.admin_finance_set_bank('shop', '5d000000-0000-0000-0000-00000000000f', 'CBE', 'Finance Shop', '12ab')$$, '%invalid_request%', 'bad account number');
select pg_temp.throws($$select public.admin_finance_set_bank('shop', '00000000-0000-0000-0000-000000000000', 'CBE', 'X Y', '1000123456789')$$, '%not_found%', 'unknown shop');
select public.admin_finance_set_bank('shop', '5d000000-0000-0000-0000-00000000000f', 'Commercial Bank of Ethiopia', 'Finance Shop PLC', '1000 1234 5678');
select pg_temp.ok((select count(*) from public.payee_banks where ref_id = '5d000000-0000-0000-0000-00000000000f') = 1, 'Finance sees bank accounts');
reset role;
select pg_temp.ok((select count(*) from public.audit_logs where action = 'payee_bank_set' and metadata ->> 'account_ending' = '5678' and metadata::text not like '%1000 1234%') = 1,
  'bank change logged with the last 4 digits only');
select pg_temp.login(:manager);
select pg_temp.ok((select count(*) from public.payee_banks) = 0, 'others cannot read bank accounts');
select pg_temp.throws($$select public.admin_finance_overview()$$, 'forbidden', 'managers cannot open Finance');
select pg_temp.throws($$select public.admin_finance_pay('shop', '5d000000-0000-0000-0000-00000000000f', null, 800, 'TR-1')$$, 'forbidden', 'managers cannot pay');
reset role;
select pg_temp.login(:super, 'aal1');
select pg_temp.throws($$select public.admin_finance_pay('shop', '5d000000-0000-0000-0000-00000000000f', null, 800, 'TR-1')$$, 'forbidden', 'paying needs 2-step sign-in');
reset role;

-- pay
select private.period_end_for((now() at time zone 'Europe/Warsaw')::date) as running \gset
select pg_temp.login(:super);
select pg_temp.throws($$select public.admin_finance_pay('shop', '5d000000-0000-0000-0000-00000000000f', null, 1250, 'TR-1')$$, '%invalid_amount%', 'amount must be the net (not the gross)');
select pg_temp.throws($$select public.admin_finance_pay('shop', '5d000000-0000-0000-0000-00000000000f', null, 800, '')$$, '%invalid_request%', 'reference needed');
select pg_temp.throws(format($$select public.admin_finance_pay('shop', '5d000000-0000-0000-0000-00000000000f', %L, 800, 'TR-1')$$, :'running'), '%invalid_request%', 'the running period cannot be paid yet');
select pg_temp.throws($$select public.admin_finance_overview('2026-11-20')$$, '%invalid_request%', 'a period ends on the 15th or the last day');
create temp table t_pay as select public.admin_finance_pay('shop', '5d000000-0000-0000-0000-00000000000f', null, 800, 'TR-1', 'First half') as r;
select pg_temp.throws($$select public.admin_finance_pay('shop', '5d000000-0000-0000-0000-00000000000f', null, 800, 'TR-2')$$, '%invalid_amount%', 'cannot pay twice');
select pg_temp.ok((select (e ->> 'due_etb')::numeric = 0 and (e ->> 'later_etb')::numeric = 450 and (e -> 'last_payout' ->> 'amount_etb')::numeric = 800
                   from jsonb_array_elements(public.admin_finance_overview() -> 'shops') e where e ->> 'id' = '5d000000-0000-0000-0000-00000000000f'),
  'after paying: nothing due, last payment shown');
reset role;
select pg_temp.ok((select amount_etb = 800 and orders = 2 and period_end = private.last_closed_period() and bank_snapshot ->> 'account_number' = '1000 1234 5678'
                   from public.partner_payouts where id = (select (r ->> 'payout_id')::uuid from t_pay)), 'payment recorded with period and bank used');
select pg_temp.ok((select count(*) from public.partner_earnings where shop_id = '5d000000-0000-0000-0000-00000000000f' and payout_id is null) = 2
                  and (select payout_id is null from public.partner_earnings where order_id = :'ob'::uuid)
                  and (select payout_id is null from public.partner_earnings where order_id = :'oc'::uuid), 'returned order and this period stay unpaid');
select pg_temp.ok((select count(*) from public.audit_logs where action = 'finance_paid' and (metadata ->> 'amount_etb')::numeric = 800) = 1, 'payment in the activity log');

update public.profiles set role_id = (select id from public.admin_roles where key = 'courier') where id = :staff2;
-- courier: +50 bonus last period, −20 deduction today → 30
select pg_temp.login(:super);
select public.admin_adjust_earning('courier', :staff2, 50, 'Weekend bonus', null);
reset role;
update public.courier_earnings set earned_at = now() - interval '40 days' where courier_id = :staff2;
select pg_temp.login(:super);
select public.admin_adjust_earning('courier', :staff2, -20, 'Broken item', null);
select public.admin_finance_set_bank('courier', :staff2, 'Awash Bank', 'Courier Two', '0130-555-1234');
select pg_temp.throws($$select public.admin_finance_set_bank('courier', 'aaaaaaaa-0000-0000-0000-000000000002', 'Awash', 'Manager', '0130555123')$$, '%not_found%', 'only couriers');
select pg_temp.ok((select (e ->> 'due_etb')::numeric = 30 and e -> 'bank' ->> 'bank_name' = 'Awash Bank'
                   from jsonb_array_elements(public.admin_finance_overview() -> 'couriers') e where e ->> 'id' = :staff2), 'courier: 50 − 20 = 30 due, bank shown');
select public.admin_finance_pay('courier', :staff2, null, 30, 'AW-77');
reset role;
select pg_temp.login(:staff2);
select pg_temp.ok((select count(*) from public.courier_notifications where kind = 'payout' and title like 'Payment sent: 30%') = 1, 'courier told of the payment');
select pg_temp.ok(public.payout_schedule() ->> 'current_period_end' is not null, 'apps show the next payment date');
select pg_temp.throws($$select public.admin_finance_pay('courier', 'aaaaaaaa-0000-0000-0000-000000000004', null, 1, 'SELF')$$, 'forbidden', 'couriers cannot pay themselves');
reset role;
-- 0105 Finance Excel
select pg_temp.login(:super);
create temp table t_x as select public.admin_finance_payouts(now() - interval '1 day', now() + interval '1 day') as r;
select public.admin_log_export('finance_payouts', '{"rows":2}');
reset role;
select pg_temp.ok((select (select count(*) from jsonb_array_elements(r -> 'payments') p where p ->> 'reference' in ('TR-1', 'AW-77')) = 2
                          and exists (select 1 from jsonb_array_elements(r -> 'payments') p where p ->> 'party' = 'Shop' and (p ->> 'amount_etb')::numeric = 800
                                      and p -> 'bank_snapshot' ->> 'account_number' = '1000 1234 5678' and p ->> 'reference' = 'TR-1')
                          and exists (select 1 from jsonb_array_elements(r -> 'payments') p where p ->> 'party' = 'Courier' and (p ->> 'amount_etb')::numeric = 30)
                   from t_x), 'Finance Excel: both payments with amount, reference and bank');
select pg_temp.ok((select (select count(*) from jsonb_array_elements(r -> 'lines') l where l ->> 'reference' in ('TR-1', 'AW-77')) = 4
                          and exists (select 1 from jsonb_array_elements(r -> 'lines') l where l ->> 'reason' = 'Defective lamp returned' and (l ->> 'amount_etb')::numeric = -100)
                   from t_x), 'Finance Excel: the orders and deductions each payment settled');
select pg_temp.ok((select count(*) from public.audit_logs where action = 'export_finance_payouts' and metadata ->> 'rows' = '2') >= 1, 'Finance Excel download logged');
select pg_temp.login(:manager);
select pg_temp.throws($$select public.admin_finance_payouts(now() - interval '1 day', now())$$, 'forbidden', 'managers cannot export Finance');
reset role;
select pg_temp.login(:super);
select pg_temp.throws($$select public.admin_finance_payouts(now(), now() - interval '1 day')$$, '%invalid_request%', 'Finance Excel needs a valid date range');
reset role;
-- 0106 Business app: the shop owner sees the payment history (agents do not)
update public.profiles set role_id = (select id from public.admin_roles where key = 'partner') where id = :staff;
insert into public.profiles (id, full_name, role_id) select :outsider, 'Shop Agent', id from public.admin_roles where key = 'partner';
insert into public.partner_staff (profile_id, shop_id, is_owner) values (:staff, '5d000000-0000-0000-0000-00000000000f', true), (:outsider, '5d000000-0000-0000-0000-00000000000f', false);
select pg_temp.login(:staff);
create temp table t_h as select public.merchant_payouts() as r;
reset role;
select pg_temp.ok((select jsonb_array_length(r -> 'payments') = 1 and (r -> 'payments' -> 0 ->> 'amount_etb')::numeric = 800
                          and r -> 'payments' -> 0 ->> 'reference' = 'TR-1' and r -> 'payments' -> 0 ->> 'period_end' = private.last_closed_period()::text
                          and jsonb_array_length(r -> 'payments' -> 0 -> 'lines') = 2 from t_h), 'owner: payment with period, reference and what it settled');
select pg_temp.ok((select r -> 'payments' -> 0 -> 'bank' ->> 'account_ending' = '5678' and r -> 'bank_on_file' ->> 'bank_name' = 'Commercial Bank of Ethiopia'
                          and position('1000 1234' in r::text) = 0 from t_h), 'owner sees the bank by its last 4 digits only');
select pg_temp.login(:outsider);
select pg_temp.throws($$select public.merchant_payouts()$$, 'forbidden', 'agents cannot see the payment history');
reset role;
-- 0107 Courier app: payment history
select pg_temp.login(:staff2);
create temp table t_ch as select public.courier_payouts_history() as r;
reset role;
select pg_temp.ok((select jsonb_array_length(r -> 'payments') = 1 and (r -> 'payments' -> 0 ->> 'amount_etb')::numeric = 30
                          and r -> 'payments' -> 0 ->> 'reference' = 'AW-77' and jsonb_array_length(r -> 'payments' -> 0 -> 'lines') = 2
                          and r -> 'payments' -> 0 -> 'bank' ->> 'account_ending' = '1234' and r -> 'bank_on_file' ->> 'bank_name' = 'Awash Bank'
                          and position('0130-555' in r::text) = 0 and position('0130555' in replace(r::text, '-', '')) = 0 from t_ch), 'courier: payment, what it settled, bank by last 4 digits only');
select pg_temp.login(:staff);
select pg_temp.throws($$select public.courier_payouts_history()$$, 'forbidden', 'only couriers have a courier payment history');
reset role;
-- 0108 the courier saves their own bank account (0113: only while none is on file)
delete from public.payee_banks where party = 'courier' and ref_id = :staff2;
select pg_temp.login(:staff2);
select pg_temp.throws($$select public.courier_set_bank('Dashen', 'Courier Two', '12x')$$, '%invalid_request%', 'courier: bad account number refused');
select pg_temp.ok(public.courier_set_bank('Dashen Bank', 'Courier Two', '5000 1111 2222') ->> 'account_ending' = '2222', 'courier saves their own bank account');
select pg_temp.ok((public.courier_payouts_history() -> 'bank_on_file' ->> 'bank_name') = 'Dashen Bank', 'courier sees the new account (last 4 digits)');
select pg_temp.throws($$select public.courier_set_bank('Other', 'Courier Two', '5000 1111 9999')$$, '%bank_locked%', '0113: then it is locked');
select pg_temp.ok((select count(*) from public.courier_notifications where kind = 'payout' and title = 'Bank account changed' and body like '%ending 2222%') = 1,
  'courier told the bank account changed');
reset role;
select pg_temp.ok((select count(*) from public.audit_logs where action = 'payee_bank_set' and metadata ->> 'by' = 'courier' and metadata ->> 'account_ending' = '2222' and metadata ->> 'courier_user_id' = private.member_of(:staff2)
                   and metadata::text not like '%5000 1111%') = 1, 'change logged with the last 4 digits only');
select pg_temp.login(:super);
select pg_temp.ok((select e -> 'bank' ->> 'account_number' = '5000 1111 2222' and (e -> 'bank' ->> 'by_payee')::boolean
                   from jsonb_array_elements(public.admin_finance_overview() -> 'couriers') e where e ->> 'id' = :staff2), 'Finance: new account, marked as changed by the courier');
select public.admin_finance_set_bank('courier', :staff2, 'Dashen Bank', 'Courier Two', '5000 1111 2222');
select pg_temp.ok((select not (e -> 'bank' ->> 'by_payee')::boolean
                   from jsonb_array_elements(public.admin_finance_overview() -> 'couriers') e where e ->> 'id' = :staff2), 'Finance confirms it: mark cleared');
reset role;
select pg_temp.login(:staff);
select pg_temp.throws($$select public.courier_set_bank('Dashen Bank', 'X Y', '5000111122')$$, 'forbidden', 'only couriers set a courier bank account');
reset role;
-- 0109 the shop owner changes the shop's bank account (agents cannot)
alter table public.notifications_outbox enable trigger notifications_outbox_customer_email_filter;
select pg_temp.login(:outsider);
select pg_temp.throws($$select public.merchant_set_bank('Abyssinia', 'Finance Shop', '7000111122')$$, 'forbidden', 'agents cannot change the shop bank account');
reset role;
delete from public.payee_banks where party = 'shop' and ref_id = '5d000000-0000-0000-0000-00000000000f';
select pg_temp.login(:staff);
select pg_temp.throws($$select public.merchant_set_bank('Abyssinia', 'Finance Shop', 'abc')$$, '%invalid_request%', 'owner: bad account number refused');
select pg_temp.ok(public.merchant_set_bank('Bank of Abyssinia', 'Finance Shop PLC', '7000 1111 3333') ->> 'account_ending' = '3333', 'owner saves the shop bank account');
select pg_temp.ok(public.merchant_payouts() -> 'bank_on_file' ->> 'bank_name' = 'Bank of Abyssinia', 'owner sees the new account (last 4 digits)');
reset role;
select pg_temp.ok((select count(*) from public.notifications_outbox where event_type = 'shop_bank_changed' and channel = 'email' and recipient_user_id = :staff
                   and payload ->> 'account_ending' = '3333' and payload::text not like '%7000 1111%') = 1, 'every owner is emailed (last 4 digits only)');
select pg_temp.ok((select count(*) from public.audit_logs where action = 'payee_bank_set' and metadata ->> 'by' = 'shop_owner' and metadata ->> 'account_ending' = '3333' and metadata ->> 'name' = 'Finance Shop') = 1,
  'change logged');
select pg_temp.login(:super);
select pg_temp.ok((select (e -> 'bank' ->> 'by_payee')::boolean and e -> 'bank' ->> 'account_number' = '7000 1111 3333'
                   from jsonb_array_elements(public.admin_finance_overview() -> 'shops') e where e ->> 'id' = '5d000000-0000-0000-0000-00000000000f'),
  'Finance: flagged as changed by the shop');
reset role;
select pg_temp.ok(not exists (select 1 from pg_proc where proname in ('admin_pay_partner', 'admin_pay_courier')), 'old pay-everything buttons removed');
rollback;
