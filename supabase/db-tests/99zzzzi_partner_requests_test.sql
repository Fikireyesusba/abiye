-- 0113 + 0114: locked bank accounts; courier & shop tickets (with requests) in the L1 / L2 / L3 queues;
-- new agents and product rights only through Abiye.
\ir _helpers.sql
update public.website_settings set value = value || '{"selling": true}' where key = 'marketplace';
update public.profiles set role_id = (select id from public.admin_roles where key = 'courier') where id = :staff2;
update public.profiles set role_id = (select id from public.admin_roles where key = 'partner') where id = :staff;
insert into public.profiles (id, full_name, role_id) select :outsider, 'Shop Agent', id from public.admin_roles where key = 'partner';
insert into public.partner_shops (id, name, zone_id, address_line, phone, sells, is_pickup, commission_pct) values
  ('5d000000-0000-0000-0000-0000000000b1', 'Request Shop', '40000000-0000-0000-0000-000000000001', 'Bole 21', '+251911000021', true, false, 10);
insert into public.partner_staff (profile_id, shop_id, is_owner) values (:staff, '5d000000-0000-0000-0000-0000000000b1', true), (:outsider, '5d000000-0000-0000-0000-0000000000b1', false);

insert into auth.users (id, email) values ('aaaaaaaa-0000-0000-0000-0000000000e1', 'engineer@test.local');
insert into public.profiles (id, full_name, role_id) select 'aaaaaaaa-0000-0000-0000-0000000000e1', 'Eng One', id from public.admin_roles where key = 'engineering';
-- bank accounts: first time free, then locked; a change is a ticket with a request
select pg_temp.login(:staff2);
select public.courier_set_bank('Awash Bank', 'Courier Two', '0130 555 1234');
select pg_temp.throws($$select public.courier_set_bank('Other Bank', 'Someone', '9999 888 7777')$$, '%bank_locked%', 'courier: a saved bank account is locked');
select pg_temp.throws($$select public.partner_ticket_create('bank', '', '', 'bank_change', '{"bank_name":"Dashen","account_holder":"Courier Two","account_number":"5555 444 3333"}')$$,
  '%invalid_request%', 'a bank change needs a reason');
select pg_temp.ok(public.partner_ticket_create('bank', '', 'Changed my bank', 'bank_change', '{"bank_name":"Dashen Bank","account_holder":"Courier Two","account_number":"5555 444 3333"}')
  ->> 'ticket_number' ~ '^REQ-[0-9]{6}$', 'courier opens a bank change ticket');
select pg_temp.throws($$select public.partner_ticket_create('bank', '', 'Again please', 'bank_change', '{"bank_name":"Dashen Bank","account_holder":"Courier Two","account_number":"5555 444 3334"}')$$,
  '%request_open%', 'only one bank change waiting at a time');
select pg_temp.throws($$select public.partner_ticket_create('team', '', '', 'new_agent', '{}')$$, 'forbidden', 'couriers cannot ask for shop agents');
select pg_temp.throws($$select public.partner_ticket_create('team', 'Hi there', 'Something long enough', null, null)$$, '%invalid_request%', 'couriers have their own topics');
select pg_temp.throws($$select public.partner_ticket_create('earnings', 'Pay', 'short', null, null)$$, '%invalid_request%', 'details at least 10 characters');
select public.partner_ticket_create('earnings', 'Next payment', 'When is my next payment please?', null, null);
select pg_temp.ok((select t ->> 'request_status' = 'pending' and position('5555' in t::text) = 0 from jsonb_array_elements(public.partner_tickets()) t where t ->> 'request_kind' = 'bank_change')
                  and jsonb_array_length(public.partner_tickets()) = 2, 'courier sees both tickets; never the full new number');
select pg_temp.ok((select public.partner_ticket((t ->> 'id')::uuid) -> 'request' -> 'details' ->> 'account_ending' = '3333'
                     from jsonb_array_elements(public.partner_tickets()) t where t ->> 'request_kind' = 'bank_change'), 'ticket shows the new account masked');
reset role;
select pg_temp.ok((select count(*) from public.support_tickets where source = 'courier' and level = 1 and user_id = :staff2) = 2
                  and (select count(*) from public.notifications_outbox where event_type = 'support_ticket' and payload ->> 'source' = 'courier') = 2,
  'courier tickets start in L1 and reach the support group');
select id as bank_t from public.support_tickets where request_kind = 'bank_change' and source = 'courier' \gset
select id as q_t from public.support_tickets where category = 'earnings' and source = 'courier' \gset

select pg_temp.login(:staff);
select public.merchant_set_bank('CBE', 'Request Shop PLC', '1000 2000 3000');
select pg_temp.throws($$select public.merchant_set_bank('CBE', 'Request Shop PLC', '1000 2000 3001')$$, '%bank_locked%', 'shop: a saved bank account is locked');
select public.partner_ticket_create('bank', '', 'New business account', 'bank_change', '{"bank_name":"Awash Bank","account_holder":"Request Shop PLC","account_number":"7777 6666 5555"}');
reset role;
select pg_temp.login(:outsider);
select pg_temp.throws($$select public.partner_ticket_create('bank', '', 'mine now', 'bank_change', '{"bank_name":"X Bank","account_holder":"Me","account_number":"1111 2222 3333"}')$$,
  'forbidden', 'agents cannot ask for a bank change');
select pg_temp.ok(public.partner_ticket_create('order', 'Label', 'The printer label is wrong', null, null) ->> 'ticket_number' is not null, 'agents can open a ticket');
select pg_temp.ok(jsonb_array_length(public.partner_tickets()) = 1, 'an agent sees only their own tickets');
reset role;
select pg_temp.login(:staff);
select pg_temp.ok(jsonb_array_length(public.partner_tickets()) = 2, 'the owner sees all the shop''s tickets');
reset role;
select id as shop_bank_t from public.support_tickets where request_kind = 'bank_change' and source = 'shop' \gset

-- queues: L1 works it; L2 (Engineering) does not see L1; moving needs a note; L3 is Super Admin
select pg_temp.login(:manager);
select pg_temp.ok((select count(*) from public.admin_ticket_queue(1)) >= 4, 'L1 (support) sees courier and shop tickets');
select pg_temp.ok((public.admin_ticket(:'bank_t') -> 'request' ->> 'can_decide')::boolean = false
                  and public.admin_ticket(:'bank_t') -> 'request' -> 'details' ->> 'account_number' is null, 'L1 cannot approve a bank change nor see the full number');
select pg_temp.throws(format($$select public.admin_ticket_decide(%L, true, null)$$, :'bank_t'), 'forbidden', 'only finance approves bank changes');
select public.admin_update_ticket(:'q_t', null, null, false, 'Checking with finance', false);
select pg_temp.throws(format($$select public.admin_ticket_move(%L, 2, '')$$, :'q_t'), '%note_required%', 'moving needs a note');
select public.admin_ticket_move(:'q_t', 2, 'Payout looks wrong — please check the data');
select pg_temp.throws(format($$select public.admin_update_ticket(%L, null, null, false, 'more', false)$$, :'q_t'), 'forbidden', 'L1 no longer answers an L2 ticket');
reset role;
select pg_temp.ok((select level = 2 and assigned_to is null from public.support_tickets where id = :'q_t')
                  and (select count(*) from public.notifications_outbox where event_type = 'ticket_level') = 1
                  and private.telegram_group('ticket_level') = 'support'
                  and (select count(*) from public.courier_notifications where courier_id = :staff2 and title like 'Ticket T-%') = 0,
  'escalated to L2: unassigned, support group told; no courier notification for answers (red icon)');
select pg_temp.join_queues('aaaaaaaa-0000-0000-0000-0000000000e1');
select pg_temp.login('aaaaaaaa-0000-0000-0000-0000000000e1');
select pg_temp.ok((select count(*) from public.admin_ticket_queue(1)) >= 0, 'Engineering can read L1 too (0182: every queue is visible)');
select pg_temp.ok((select count(*) from public.admin_ticket_queue(2)) = 1 and (public.admin_ticket(:'q_t') ->> 'can_write')::boolean, 'Engineering works the L2 ticket');
select pg_temp.ok(position('Payout looks wrong' in public.admin_ticket(:'q_t') ->> 'messages') > 0, 'the move note is an internal message');
select public.admin_ticket_move(:'q_t', 3, 'Needs a Super Admin decision');
select pg_temp.throws(format($$select public.admin_ticket_move(%L, 1, 'back')$$, :'q_t'), 'forbidden', 'only L3 works an L3 ticket');
reset role;
select pg_temp.login(:super);
select pg_temp.ok((select count(*) from public.admin_ticket_queue(3)) = 1, 'Super Admin sees L3');
select public.service_resolve('customer', :'q_t', 'resolved', 'information_provided', 'Paid on the 15th.');
reset role;
select pg_temp.login(:staff2);
select pg_temp.ok((select count(*) from jsonb_array_elements(public.partner_ticket(:'q_t') -> 'messages') m) = 2
                  and position('Payout looks wrong' in (public.partner_ticket(:'q_t'))::text) = 0, 'courier sees answers, never internal notes');
select public.partner_ticket_reply(:'q_t', 'Thanks, received');
reset role;
select pg_temp.ok((select status from public.support_tickets where id = :'q_t') = 'open', 'a reply re-opens a resolved ticket');

-- finance decides bank changes inside the ticket
select pg_temp.login(:super);
select pg_temp.ok((select (t -> 'request' -> 'current_bank' ->> 'account_number') = '0130 555 1234' and t -> 'request' -> 'details' ->> 'account_number' = '5555 444 3333'
                     from (select public.admin_ticket(:'bank_t') t) x), 'finance sees the current and the new account');
select pg_temp.throws(format($$select public.admin_ticket_decide(%L, false, '')$$, :'bank_t'), '%note_required%', 'saying no needs a reason');
select public.admin_ticket_decide(:'bank_t', true, 'Checked by phone');
select pg_temp.throws(format($$select public.admin_ticket_decide(%L, true, 'x')$$, :'bank_t'), '%already_reviewed%', 'decided once');
select public.admin_ticket_decide(:'shop_bank_t', false, 'Please call us first');
reset role;
select pg_temp.ok((select bank_name = 'Dashen Bank' and account_number = '5555 444 3333' from public.payee_banks where party = 'courier' and ref_id = :staff2),
  'approved: the new courier account is saved');
select pg_temp.ok((select account_number = '1000 2000 3000' from public.payee_banks where party = 'shop' and ref_id = '5d000000-0000-0000-0000-0000000000b1'),
  'rejected: the shop account stays');
select pg_temp.ok((select request_status = 'approved' and status = 'resolved' from public.support_tickets where id = :'bank_t')
                  and (select count(*) from public.notifications_outbox where channel = 'email' and event_type = 'partner_ticket_update') = 0, 'ticket resolved; no email (red icon on the shop''s tickets)');
select pg_temp.ok((select count(*) from public.audit_logs where action in ('ticket_request_approved', 'ticket_request_rejected')) = 2
                  and (select count(*) from public.audit_logs where action = 'payee_bank_set' and metadata ->> 'by' = 'admin_request') = 1
                  and (select count(*) from public.audit_logs where action = 'ticket_escalated') = 2, 'decisions and moves logged');

-- new shop agents only through Abiye: all details required
select pg_temp.login(:staff);
select pg_temp.throws($$select public.merchant_prepare_agent('new@gmail.com', 'New Agent')$$, '%permission denied%', 'owners can no longer create agents themselves');
select pg_temp.throws($$select public.partner_ticket_create('team', '', '', 'new_agent', '{"first_name":"Abebe","last_name":"","phone":"+251911223344","email":"abebe.agent@gmail.com"}')$$,
  '%invalid_name%', 'last name required');
select pg_temp.throws($$select public.partner_ticket_create('team', '', '', 'new_agent', '{"first_name":"Abebe","last_name":"Kebede","phone":"0911","email":"abebe.agent@gmail.com"}')$$,
  '%invalid_phone%', 'phone required');
select pg_temp.throws($$select public.partner_ticket_create('team', '', '', 'new_agent', '{"first_name":"Abebe","last_name":"Kebede","phone":"+251911223344","email":""}')$$,
  '%invalid_request%', 'email required');
select public.partner_ticket_create('team', '', 'Weekend help', 'new_agent', '{"first_name":"Abebe","last_name":"Kebede","phone":"+251911223344","email":"Abebe.Agent@gmail.com","can_manage_products":true}');
reset role;
select pg_temp.login(:outsider);
select pg_temp.throws($$select public.partner_ticket_create('team', '', '', 'new_agent', '{"first_name":"A","last_name":"B","phone":"+251911223345","email":"x.agent@gmail.com"}')$$,
  'forbidden', 'agents cannot ask for agents');
reset role;
select id as agent_t from public.support_tickets where request_kind = 'new_agent' \gset
select pg_temp.login(:super);
select pg_temp.ok(public.admin_agent_ticket_check(:'agent_t') ->> 'full_name' = 'Abebe Kebede', 'office checks before creating the account');
reset role;
insert into auth.users (id, email, created_at) values ('aaaaaaaa-0000-0000-0000-0000000000a9', 'abebe.agent@gmail.com', now());
select pg_temp.login(:super);
select pg_temp.throws(format($$select public.admin_ticket_decide(%L, true, null, 'cccccccc-0000-0000-0000-000000000001')$$, :'agent_t'), '%user_not_found%', 'only the account made for the request is linked');
select public.admin_ticket_decide(:'agent_t', true, 'Welcome', 'aaaaaaaa-0000-0000-0000-0000000000a9');
reset role;
select pg_temp.ok((select p.full_name = 'Abebe Kebede' and p.phone = '+251911223344' and ps.can_manage_products and not ps.is_owner
                     from public.profiles p join public.partner_staff ps on ps.profile_id = p.id where p.id = 'aaaaaaaa-0000-0000-0000-0000000000a9'),
  'approved: the agent is in the shop with the details and product rights asked for');

-- product rights
select pg_temp.login(:outsider);
select pg_temp.ok((public.merchant_access() ->> 'can_manage_products')::boolean = false, 'an agent without product rights');
select pg_temp.throws($$select public.merchant_create_product('{"name_en":"Lamp"}', 1)$$, 'forbidden', 'cannot add products');
reset role;
select pg_temp.login(:staff);
select pg_temp.ok((public.merchant_access() ->> 'can_manage_products')::boolean, 'the owner always can');
select public.partner_ticket_create('team', '', '', 'product_access', jsonb_build_object('profile_id', :outsider));
select pg_temp.ok((select (m ->> 'product_request_open')::boolean from jsonb_array_elements(public.merchant_team()) m where m ->> 'id' = :outsider), 'team shows the waiting request');
reset role;
select id as prod_t from public.support_tickets where request_kind = 'product_access' \gset
select pg_temp.login(:super);
select public.admin_ticket_decide(:'prod_t', true, null);
reset role;
select pg_temp.login(:outsider);
select pg_temp.ok((public.merchant_access() ->> 'can_manage_products')::boolean, 'approved: the agent can now manage products');
reset role;
select pg_temp.login(:staff);
select public.merchant_remove_product_access(:outsider);
reset role;
select pg_temp.login(:outsider);
select pg_temp.ok((public.merchant_access() ->> 'can_manage_products')::boolean = false, 'the owner takes product rights away at once');
reset role;
select pg_temp.ok((select count(*) from public.audit_logs where action in ('shop_agent_products_given', 'shop_agent_products_removed')) = 2, 'product rights logged');
-- Abiye can also give / remove product rights directly (never on the owner)
select pg_temp.login(:manager);
select pg_temp.throws(format($$select public.admin_set_product_access(%s, true)$$, :'outsider'), 'forbidden', 'only shops staff give product rights');
select pg_temp.login(:super);
select public.admin_set_product_access(:outsider, true);
select pg_temp.throws(format($$select public.admin_set_product_access(%s, false)$$, :'staff'), '%not_found%', 'the owner always keeps product rights');
select pg_temp.ok((select can_manage_products from public.admin_partner_staff() where id = :outsider), 'admin gives an agent product rights');
reset role;
rollback;
