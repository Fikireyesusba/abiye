-- 0141: staff Telegram groups A–E (support, orders, payments, exports, monitoring); no sign-in or order-step messages;
-- visitors (not signed in) can send one kind of ticket from Fiki: "Technical issue" (contact on the ticket only).
\ir _helpers.sql
alter table public.notifications_outbox enable trigger notifications_outbox_telegram_filter;
delete from public.notifications_outbox;

-- ---- routing
select pg_temp.ok(private.telegram_group('support_ticket') = 'support' and private.telegram_group('internal_ticket') = 'support'
                  and private.telegram_group('payment_verified') = 'orders' and private.telegram_group('ops_shop_overdue') = 'delivery'
                  and private.telegram_group('new_order') = 'payments' and private.telegram_group('payment_resubmitted') = 'payments'
                  and private.telegram_group('wallet_topup') = 'payments' and private.telegram_group('receipt_record') = 'payments'
                  and private.telegram_group('excel_export') = 'exports'
                  and private.telegram_group('account_locked') = 'monitoring' and private.telegram_group('security_event') = 'monitoring'
                  and private.telegram_group('admin_action') = 'monitoring' and private.telegram_group('shop_order_paid') = 'shops',
  'A support, B orders, C payments, D exports, E monitoring, F deliveries (0145) (+ the shop bot)');

-- ---- what is sent
delete from public.website_settings where key = 'telegram_feed';
select private.enqueue_notification('new_order', 'g:new', '{}');
select private.enqueue_notification('order_status', 'g:status', '{}');
select private.enqueue_notification('delivery_update', 'g:delivery', '{}');
select private.enqueue_notification('order_cancelled', 'g:cancel', '{}');
select private.enqueue_notification('security_event', 'g:signin', '{"kind":"customer_login_failed"}');
select private.enqueue_notification('security_event', 'g:virus', '{"kind":"upload_blocked"}');
select private.enqueue_notification('security_alert', 'g:alert', '{}');
select private.enqueue_notification('admin_action', 'g:export', '{"action":"export_orders"}');
select private.enqueue_notification('admin_action', 'g:roles', '{"action":"insert","entity_type":"role_permissions"}');
select private.enqueue_notification('account_locked', 'g:locked', '{}');
select private.enqueue_notification('low_stock', 'g:stock', '{}');
select pg_temp.ok((select array_agg(dedupe_key order by dedupe_key) from public.notifications_outbox where dedupe_key like 'g:%')
                  = array['g:locked', 'g:new', 'g:roles', 'g:virus'],
  'sent: manual payments (always), locked accounts, critical changes, blocked uploads; not: sign-ins, order/delivery steps, export notes, stock');

-- critical admin change: who did it and whose account, by User ID only (no names, no personal before / after)
delete from public.website_settings where key = 'telegram_feed';
insert into public.audit_logs (actor_id, actor_role, action, entity_type, entity_id, before_data, after_data)
values (:super, 'super_admin', 'update', 'profiles', :staff, '{"full_name":"Old Name"}', '{"full_name":"New Name"}');
select pg_temp.ok((select payload ->> 'actor_user_id' = private.member_of(:super) and payload ->> 'subject_user_id' = private.member_of(:staff)
                          and not payload ? 'actor' and payload ->> 'entity_id' is null and not (payload::text like '%Name%')
                     from public.notifications_outbox where event_type = 'admin_action' and payload ->> 'entity_type' = 'profiles' order by id desc limit 1),
  'staff change → monitoring group with User IDs only');

-- ---- group tests
select pg_temp.login(:manager);
select pg_temp.throws($$select public.admin_queue_group_test('payments')$$, 'forbidden%', 'only Super Admin sends group tests');
reset role;
select pg_temp.login(:super);
select public.admin_queue_group_test(g) from unnest(array['support', 'orders', 'payments', 'exports', 'monitoring']) g;
select pg_temp.throws($$select public.admin_queue_group_test('stock')$$, 'invalid_request%', 'old groups are gone');
reset role;
select pg_temp.ok((select count(distinct event_type) from public.notifications_outbox
                    where event_type in ('support_test', 'test_message', 'payments_test', 'exports_test', 'security_test')) = 5,
  'a test message for each group');
select pg_temp.ok(private.telegram_group('payments_test') = 'payments' and private.telegram_group('exports_test') = 'exports'
                  and private.telegram_group('security_test') = 'monitoring' and private.telegram_group('test_message') = 'orders', 'tests reach their own group');

-- ---- visitor "Technical issue" ticket
select pg_temp.login(:customer);
select pg_temp.throws($$select public.visitor_create_ticket('Hana', 'hana@example.com', 'The page stays blank')$$, '%permission denied%', 'not callable by signed-in users');
reset role;
set role anon;
select pg_temp.throws($$select public.visitor_create_ticket('Hana', 'hana@example.com', 'The page stays blank')$$, '%permission denied%', 'not callable from the browser');
reset role;
set role service_role;
select pg_temp.throws($$select public.visitor_create_ticket('H', 'hana@example.com', 'The page stays blank')$$, 'invalid_name%', 'a name is needed');
select pg_temp.throws($$select public.visitor_create_ticket('Hana', 'not-an-address', 'The page stays blank')$$, 'invalid_request%', 'an email or +251 phone is needed');
select pg_temp.throws($$select public.visitor_create_ticket('Hana', 'hana@example.com', 'short')$$, 'invalid_request%', 'what happened (10+ characters)');
select public.visitor_create_ticket('  Hana   Tesfaye ', 'Hana@Example.com', 'The checkout page stays blank', '/checkout') as v1 \gset
select public.visitor_create_ticket('Abel', '+251911000222', 'Pictures do not load on the shop page') as v2 \gset
reset role;
select pg_temp.ok((select source = 'visitor' and user_id is null and category = 'technical' and visitor_name = 'Hana Tesfaye'
                          and visitor_contact = 'hana@example.com' and details like '%Page: /checkout' and status <> 'waiting_customer'
                     from public.support_tickets where id = (:'v1'::jsonb ->> 'ticket_id')::uuid),
  'visitor ticket: technical issue, name and lower-case email kept, page noted');
select pg_temp.ok((select payload ->> 'visitor' = 'true' and not (payload::text ~* 'hana|example\.com|\+251')
                     from public.notifications_outbox where event_type = 'support_ticket' and payload ->> 'ticket_id' = :'v1'::jsonb ->> 'ticket_id'),
  'support group is told, without the visitor''s name, email or phone');
select pg_temp.throws($$insert into public.support_tickets (user_id, source, category, subject, details) values (null, 'visitor', 'technical', 'Technical issue', 'yyyyyyyyyyyy')$$,
  '%support_tickets_visitor_check%', 'a visitor ticket always has a contact');
set role service_role;
select public.visitor_create_ticket('Hana', 'hana@example.com', 'Still blank after reloading');
select public.visitor_create_ticket('Hana', 'hana@example.com', 'Still blank on my phone too');
select pg_temp.throws($$select public.visitor_create_ticket('Hana', 'hana@example.com', 'Fourth report of the same thing')$$, 'rate_limited%', 'at most 3 open tickets per contact');
reset role;

-- staff see the contact on the ticket and find it in the queue
select pg_temp.login(:super);
select pg_temp.ok((public.admin_ticket((:'v1'::jsonb ->> 'ticket_id')::uuid) -> 'requester' ->> 'email') = 'hana@example.com'
                  and (public.admin_ticket((:'v2'::jsonb ->> 'ticket_id')::uuid) -> 'requester' ->> 'phone') = '+251911000222'
                  and (public.admin_ticket((:'v2'::jsonb ->> 'ticket_id')::uuid) -> 'requester' ->> 'name') = 'Abel',
  'ticket page: the visitor''s name and email / phone');
select pg_temp.ok(exists (select 1 from public.admin_ticket_queue(1, 'active', 'Hana Tesfaye') where source = 'visitor'), 'queue: found by the visitor''s name');
reset role;
