-- 0118: one chat per courier / shop ticket — unread counts, one notification / email per ticket, staff alert on replies.
\ir _helpers.sql
update public.website_settings set value = value || '{"selling": true}' where key = 'marketplace';
update public.profiles set role_id = (select id from public.admin_roles where key = 'courier') where id = :staff2;
update public.profiles set role_id = (select id from public.admin_roles where key = 'partner') where id = :staff;
insert into public.partner_shops (id, name, zone_id, address_line, phone, sells, is_pickup, commission_pct) values
  ('5d000000-0000-0000-0000-0000000000c1', 'Chat Shop', '40000000-0000-0000-0000-000000000001', 'Bole 22', '+251911000022', true, false, 10);
insert into public.partner_staff (profile_id, shop_id, is_owner) values (:staff, '5d000000-0000-0000-0000-0000000000c1', true);

-- courier opens a ticket; staff answer twice → ONE notification, telling "2 new messages"
select pg_temp.login(:staff2);
select (public.partner_ticket_create('earnings', 'Next payment', 'When is my next payment please?', null, null) ->> 'ticket_id') as ct \gset
reset role;
select pg_temp.login(:super);
select public.admin_update_ticket(:'ct', null, null, false, 'Hello, I am checking it now.');
select public.admin_update_ticket(:'ct', null, null, false, 'It will be paid on Friday.');
select public.admin_update_ticket(:'ct', null, null, false, 'Checked with finance', true);
reset role;
select pg_temp.ok((select count(*) from public.courier_notifications where ticket_id = :'ct') = 1
                  and (select title from public.courier_notifications where ticket_id = :'ct') like '%2 new messages%'
                  and (select body from public.courier_notifications where ticket_id = :'ct') = 'It will be paid on Friday.',
  'courier: one notification per ticket, updated with the latest answer (not one per message)');
select pg_temp.login(:staff2);
select pg_temp.ok(public.partner_ticket_unread() = 2 and (select (t ->> 'unread')::int from jsonb_array_elements(public.partner_tickets()) t where t ->> 'id' = :'ct') = 2,
  'courier sees 2 unread answers on the ticket and on Help & tickets');
select public.partner_ticket_chat(:'ct', 0) as chat \gset
select pg_temp.ok(jsonb_array_length(:'chat'::jsonb -> 'messages') = 2
                  and (:'chat'::jsonb -> 'messages' -> 0 ->> 'author') = 'Abiye · Test'
                  and position('Checked with finance' in :'chat') = 0, 'chat: the two answers by the staff member (first name), no internal note');
select pg_temp.ok(public.partner_ticket_unread() = 0, 'opening the chat marks it read');
select (:'chat'::jsonb -> 'messages' -> 1 ->> 'id') as last_id \gset
select pg_temp.ok(jsonb_array_length(public.partner_ticket_chat(:'ct', :last_id) -> 'messages') = 0, 'polling after the last message: nothing new');
select public.partner_ticket_reply(:'ct', 'Thank you!');
select pg_temp.ok(jsonb_array_length(public.partner_ticket_chat(:'ct', :last_id) -> 'messages') = 1
                  and (public.partner_ticket_chat(:'ct', :last_id) -> 'messages' -> 0 ->> 'mine')::boolean, 'own message appears in the chat as mine');
reset role;
select pg_temp.ok((select read_at is not null from public.courier_notifications where ticket_id = :'ct'), 'the ticket notification is read once the chat is opened');
select pg_temp.ok((select count(*) from public.notifications_outbox where event_type = 'support_reply' and payload ->> 'ticket_id' = :'ct') = 1,
  'unassigned ticket: the courier''s message reaches the support group');
select pg_temp.login(:super);
select public.admin_update_ticket(:'ct', null, null, false, 'You are welcome.');
reset role;
select pg_temp.ok((select count(*) from public.courier_notifications where ticket_id = :'ct') = 2
                  and (select count(*) from public.courier_notifications where ticket_id = :'ct' and read_at is null) = 1, 'after reading, the next answer is a new notification');

-- staff holding the ticket: alert on the courier's reply; no Telegram for every message
select pg_temp.login(:super);
select public.admin_update_ticket(:'ct', null, :manager, false);
reset role;
-- (one test transaction: now() is fixed, so the assignment is moved a minute back)
update public.support_tickets set assigned_at = now() - interval '1 minute' where id = :'ct';
select pg_temp.login(:staff2);
select public.partner_ticket_reply(:'ct', 'One more question about the bonus');
reset role;
select pg_temp.ok((select count(*) from public.notifications_outbox where event_type = 'support_reply' and payload ->> 'ticket_id' = :'ct') = 1,
  'held ticket: the courier''s messages do not go to the support group again');
select pg_temp.login(:manager);
select pg_temp.ok(public.my_ticket_queue() -> 'latest' ->> 'kind' = 'message' and public.my_ticket_queue() -> 'latest' ->> 'id' = :'ct',
  'the staff member holding the ticket is alerted about the new message');
select pg_temp.ok((select count(*) from jsonb_array_elements(public.admin_ticket_chat(:'ct', 0) -> 'messages') m where (m ->> 'internal')::boolean) = 1,
  'staff chat shows internal notes');
reset role;

-- shop: one email per batch of answers, until the chat is read
select pg_temp.login(:staff);
select (public.partner_ticket_create('order', 'Order question', 'A customer asked about an order', null, null) ->> 'ticket_id') as st \gset
reset role;
select pg_temp.login(:super);
select public.admin_update_ticket(:'st', null, null, false, 'Which order number?');
select public.admin_update_ticket(:'st', null, null, false, 'Also, which day?');
reset role;
select pg_temp.ok((select count(*) from public.notifications_outbox where event_type = 'partner_ticket_update' and payload ->> 'ticket_id' = :'st') = 1,
  'shop: one email for two answers');
select pg_temp.login(:staff);
select public.partner_ticket_chat(:'st', 0);
reset role;
select pg_temp.login(:super);
select public.admin_update_ticket(:'st', null, null, false, 'Thanks, solved.');
reset role;
select pg_temp.ok((select count(*) from public.notifications_outbox where event_type = 'partner_ticket_update' and payload ->> 'ticket_id' = :'st') = 2,
  'shop: after reading the chat, the next answer sends an email again');

-- others cannot read the chat
select pg_temp.login(:staff2);
select pg_temp.throws($$select public.partner_ticket_chat((select id from public.support_tickets where source = 'shop' limit 1), 0)$$, 'not_found', 'a courier cannot read a shop chat');
reset role;
select pg_temp.login(:customer);
select pg_temp.throws(format('select public.admin_ticket_chat(%L, 0)', :'ct'), 'not_found', 'customers cannot read the staff chat');
reset role;
select pg_temp.ok(not has_table_privilege('authenticated', 'private.ticket_reads', 'select'), 'read marks are private');
rollback;
