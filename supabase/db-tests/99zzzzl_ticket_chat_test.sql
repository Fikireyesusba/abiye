-- 0118: one chat per courier / shop ticket — unread counts (0119: no notification / email), staff alert on replies.
\ir _helpers.sql
update public.website_settings set value = value || '{"selling": true}' where key = 'marketplace';
update public.profiles set role_id = (select id from public.admin_roles where key = 'courier') where id = :staff2;
update public.profiles set role_id = (select id from public.admin_roles where key = 'partner') where id = :staff;
insert into public.partner_shops (id, name, zone_id, address_line, phone, sells, is_pickup, commission_pct) values
  ('5d000000-0000-0000-0000-0000000000c1', 'Chat Shop', '40000000-0000-0000-0000-000000000001', 'Bole 22', '+251911000022', true, false, 10);
insert into public.partner_staff (profile_id, shop_id, is_owner) values (:staff, '5d000000-0000-0000-0000-0000000000c1', true);

-- courier opens a ticket; staff answer twice → no notification (0119: red icon only), 2 unread
select pg_temp.login(:staff2);
select (public.partner_ticket_create('earnings', 'Next payment', 'When is my next payment please?', null, null) ->> 'ticket_id') as ct \gset
reset role;
select pg_temp.login(:super);
select public.admin_update_ticket(:'ct', null, null, false, 'Hello, I am checking it now.');
select public.admin_update_ticket(:'ct', null, null, false, 'It will be paid on Friday.');
select public.admin_update_ticket(:'ct', null, null, false, 'Checked with finance', true);
reset role;
select pg_temp.ok((select count(*) from public.courier_notifications where ticket_id = :'ct') = 0,
  'courier: no notification for ticket answers');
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
select pg_temp.ok((select count(*) from public.notifications_outbox where event_type = 'support_reply' and payload ->> 'ticket_id' = :'ct') = 1,
  'unassigned ticket: the courier''s message reaches the support group');
select pg_temp.login(:super);
select public.admin_update_ticket(:'ct', null, null, false, 'You are welcome.');
reset role;
select pg_temp.login(:staff2);
select pg_temp.ok(public.partner_ticket_unread() = 1, 'the next answer shows as unread again (red icon)');
reset role;
select pg_temp.ok((select count(*) from public.courier_notifications where ticket_id = :'ct') = 0, 'still no notification');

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

-- shop: no email for answers; unread count instead
select pg_temp.login(:staff);
select (public.partner_ticket_create('order', 'Order question', 'A customer asked about an order', null, null) ->> 'ticket_id') as st \gset
reset role;
select pg_temp.login(:super);
select public.admin_update_ticket(:'st', null, null, false, 'Which order number?');
select public.admin_update_ticket(:'st', null, null, false, 'Also, which day?');
reset role;
select pg_temp.ok((select count(*) from public.notifications_outbox where event_type = 'partner_ticket_update' and payload ->> 'ticket_id' = :'st') = 0,
  'shop: no email for answers');
select pg_temp.login(:staff);
select pg_temp.ok(public.partner_ticket_unread() = 2, 'shop: 2 unread answers (red icon)');
select public.partner_ticket_chat(:'st', 0);
select pg_temp.ok(public.partner_ticket_unread() = 0, 'shop: read after opening the chat');
reset role;

-- others cannot read the chat
select pg_temp.login(:staff2);
select pg_temp.throws($$select public.partner_ticket_chat((select id from public.support_tickets where source = 'shop' limit 1), 0)$$, 'not_found', 'a courier cannot read a shop chat');
reset role;
select pg_temp.login(:customer);
select pg_temp.throws(format('select public.admin_ticket_chat(%L, 0)', :'ct'), 'not_found', 'customers cannot read the staff chat');
reset role;
select pg_temp.ok(not has_table_privilege('authenticated', 'private.ticket_reads', 'select'), 'read marks are private');

-- 0165: once closed, a courier / shop ticket and its chat are gone from the app; the database keeps everything
update public.support_tickets set status = 'closed', closed_at = now() where id in (:'ct', :'st');
select pg_temp.login(:staff2);
select pg_temp.ok(jsonb_array_length(public.partner_tickets()) = 0 and public.partner_ticket_unread() = 0, 'courier: closed ticket gone from Help & tickets');
select pg_temp.throws(format('select public.partner_ticket(%L)', :'ct'), 'not_found', 'courier: closed ticket page gone');
select pg_temp.throws(format('select public.partner_ticket_chat(%L, 0)', :'ct'), 'not_found', 'courier: closed chat gone');
reset role;
select pg_temp.login(:staff);
select pg_temp.ok(jsonb_array_length(public.partner_tickets()) = 0, 'shop: closed ticket gone from the Business app');
select pg_temp.throws(format('select public.partner_ticket_chat(%L, 0)', :'st'), 'not_found', 'shop: closed chat gone');
reset role;
select count(*) as msgs from public.support_ticket_messages where ticket_id in (:'ct', :'st') \gset
select pg_temp.ok(:msgs >= 5 and exists (select 1 from public.support_ticket_messages where ticket_id = :'ct' and internal), 'all messages kept in the database (internal note too)');
select pg_temp.login(:super);
select pg_temp.ok((select count(*) = 2 and bool_and(app in ('courier', 'shop') and status = 'closed') from public.admin_support_tickets_export(now() - interval '1 day', now() + interval '1 day')),
  'export: the closed courier and shop tickets, with their app');
select pg_temp.ok((select count(*) = :msgs and count(*) filter (where sender = 'Staff note') >= 1 and count(*) filter (where sender = 'Abiye staff') >= 4
                     and bool_and(author_member_id is not null or sender <> 'Abiye staff')
                     from public.admin_support_ticket_messages(now() - interval '1 day', now() + interval '1 day')), 'export: every message, internal notes marked, with User IDs');
reset role;
select pg_temp.login(:staff2);
select pg_temp.throws($$select public.admin_support_ticket_messages(now() - interval '1 day', now())$$, 'forbidden%', 'couriers cannot export conversations');
reset role;
rollback;
