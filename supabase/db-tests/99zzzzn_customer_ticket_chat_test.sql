-- 0120: customer tickets work like courier / shop tickets — one live chat, read marks, Telegram only while unassigned.
\ir _helpers.sql
select pg_temp.login(:customer);
select (public.customer_create_ticket('app', '', 'App crashes', 'The app closes when I open my orders') ->> 'ticket_id') as t \gset
reset role;
update public.support_tickets set assigned_to = null where id = :'t';
select pg_temp.login(:super);
select public.admin_update_ticket(:'t', null, null, false, 'Which phone do you use?');
select public.admin_update_ticket(:'t', null, null, false, 'Checking logs', true);
reset role;

select pg_temp.login(:customer);
select public.customer_ticket_chat(:'t', 0) as chat \gset
select pg_temp.ok((:'chat'::jsonb ->> 'status') = 'waiting_customer' and (:'chat'::jsonb ->> 'priority')::int = 3
                  and jsonb_array_length(:'chat'::jsonb -> 'messages') = 1
                  and (:'chat'::jsonb -> 'messages' -> 0 ->> 'author') like 'Abiye%'
                  and position('Checking logs' in :'chat') = 0, 'customer chat: the answer from Abiye, no internal note');
select pg_temp.ok((public.customer_ticket_unread() ->> 'total')::int = 0, 'opening the chat clears the red dot');
select (:'chat'::jsonb -> 'messages' -> 0 ->> 'id') as last_id \gset
select pg_temp.ok(jsonb_array_length(public.customer_ticket_chat(:'t', :last_id) -> 'messages') = 0, 'polling after the last message: nothing new');
select public.customer_reply_ticket(:'t', 'An Android phone');
select pg_temp.ok((public.customer_ticket_chat(:'t', :last_id) -> 'messages' -> 0 ->> 'mine')::boolean, 'own message appears as mine');
reset role;
select pg_temp.ok((select status from public.support_tickets where id = :'t') = 'open', 'customer answer: back to open');
select pg_temp.ok((select count(*) from public.notifications_outbox where event_type = 'support_reply' and payload ->> 'ticket_id' = :'t') = 1,
  'unassigned: the support group hears the message');

-- held ticket: no Telegram per message; staff chat shows the customer's name
update public.support_tickets set assigned_to = :manager where id = :'t';
select pg_temp.login(:customer);
select public.customer_reply_ticket(:'t', 'Version 2.1');
reset role;
select pg_temp.ok((select count(*) from public.notifications_outbox where event_type = 'support_reply' and payload ->> 'ticket_id' = :'t') = 1,
  'held ticket: no Telegram for every message');
select pg_temp.login(:super);
select pg_temp.ok((select count(*) from jsonb_array_elements(public.admin_ticket_chat(:'t', 0) -> 'messages') m
                    where not (m ->> 'from_staff')::boolean and m ->> 'author' = (select full_name from public.customer_accounts where id = :customer)) = 2,
  'staff chat: the customer''s messages carry their name');
reset role;

-- others
select pg_temp.login(:customer2);
select pg_temp.throws(format('select public.customer_ticket_chat(%L, 0)', :'t'), 'not_found', 'another customer cannot read the chat');
reset role;
select pg_temp.login(:staff2);
select pg_temp.throws(format('select public.customer_ticket_chat(%L, 0)', :'t'), 'not_found', 'staff cannot use the customer chat');
reset role;
select pg_temp.ok(not has_function_privilege('anon', 'public.customer_ticket_chat(uuid,bigint)', 'execute'), 'anon cannot');
rollback;
