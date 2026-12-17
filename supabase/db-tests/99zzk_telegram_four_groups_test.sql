-- Orders group: approvals only by default; stock and receipts groups (groups A–E since 0141)
\ir _helpers.sql
delete from public.website_settings where key = 'telegram_feed';
delete from public.notifications_outbox;

-- defaults: order progress off, approvals on
select private.enqueue_notification('order_placed', 'x:1', '{}');
select private.enqueue_notification('payment_verified', 'x:2', '{}');
select private.enqueue_notification('order_cancelled', 'x:3', '{}');
select private.enqueue_notification('new_order', 'x:4', '{}');
select private.enqueue_notification('payment_resubmitted', 'x:5', '{}');
select private.enqueue_notification('wallet_topup', 'x:6', '{}');
select pg_temp.ok((select array_agg(event_type order by event_type) from public.notifications_outbox)
                  = array['new_order', 'payment_resubmitted', 'payment_verified', 'wallet_topup'], 'payments to verify always sent (0141); no order steps or cancellations');
delete from public.notifications_outbox;
insert into public.website_settings (key, value, is_public) values ('telegram_feed', '{"pending_payments": true}', false);
select private.enqueue_notification('new_order', 'x:4b', '{}');
select private.enqueue_notification('wallet_topup', 'x:6b', '{}');
select pg_temp.ok((select count(*) from public.notifications_outbox where dedupe_key in ('x:4b', 'x:6b')) = 2, 'waiting-for-approval alerts can be switched on');
select pg_temp.login(:super);
select public.admin_set_telegram_feed(true, true, false, true);
reset role;
select private.enqueue_notification('order_placed', 'x:8', '{}');
select pg_temp.ok(not exists (select 1 from public.notifications_outbox where dedupe_key = 'x:8') ,
                  'order steps never sent (0045)');

-- routing
select pg_temp.ok(private.telegram_group('low_stock') = 'monitoring' and private.telegram_group('receipt_record') = 'payments'
                  and private.telegram_group('new_order') = 'payments' and private.telegram_group('admin_action') = 'monitoring', 'groups A–E (0141)');

-- receipts group gets the file on each decision
select public.create_order_for_user(:customer, pg_temp.order_payload('d7000000-0000-0000-0000-000000000001', jsonb_build_array(
  jsonb_build_object('type', 'product', 'product_id', :charger, 'quantity', 1))));
set role service_role;
select public.submit_payment(jsonb_build_object('order_id', (select id from public.orders where idempotency_key = 'd7000000-0000-0000-0000-000000000001'),
  'access_token_hash', pg_temp.hash('tok-d7000000-0000-0000-0000-000000000001'), 'transaction_reference', 'FTRECTG1',
  'receipt', jsonb_build_object('path', 'orders/x/rec.png', 'mime', 'image/png', 'size', 100, 'sha256', repeat('e', 64))));
reset role;
select pg_temp.login(:manager);
select public.admin_review_payment((select id from public.payment_submissions where transaction_reference = 'FTRECTG1'), 'verified');
reset role;
select pg_temp.ok((select attachment_bucket = 'payment-receipts' and attachment_path = 'orders/x/rec.png' and payload ->> 'result' = 'verified'
                          and payload ->> 'decided_by' is not null and payload ->> 'reference' = 'FTRECTG1'
                     from public.notifications_outbox where event_type = 'receipt_record'), 'verified receipt file queued for the receipts group');
set role service_role;
create temp table t_r as select * from public.claim_telegram_groups(array['payments'], 50);
create temp table t_o as select * from public.claim_telegram_groups(array['orders'], 50);
reset role;
select pg_temp.ok((select count(*) filter (where event_type = 'receipt_record') = 1 and bool_and(private.telegram_group(event_type) = 'payments') from t_r), 'payments group claims the receipt file');
select pg_temp.ok(not exists (select 1 from t_o where event_type = 'receipt_record'), 'orders group does not get receipt files');

-- stock: alerted by Grafana (0086) — no website Telegram message, no email
update public.products set stock_quantity = 20, low_stock_threshold = 5 where id = :charger;
update public.products set stock_quantity = 4 where id = :charger;
select pg_temp.ok(not exists (select 1 from public.notifications_outbox where event_type = 'low_stock')
                  and not exists (select 1 from public.notifications_outbox where channel = 'email' and event_type like 'staff_%'), 'stock: no website message or email (Grafana alerts)');

-- group tests
select pg_temp.login(:manager);
select pg_temp.throws($$select public.admin_queue_group_test('monitoring')$$, 'forbidden', 'only Super Admin sends group tests');
reset role;
select pg_temp.login(:super);
select public.admin_queue_group_test('payments');
select pg_temp.throws($$select public.admin_queue_group_test('nope')$$, 'invalid_request', 'known groups only');
reset role;
select pg_temp.ok(exists (select 1 from public.notifications_outbox where event_type = 'payments_test'), 'payments group test queued');
