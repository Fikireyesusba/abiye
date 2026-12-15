-- 0113: courier & shop requests; locked bank accounts; new agents and product rights only through Abiye.
\ir _helpers.sql
update public.website_settings set value = value || '{"selling": true}' where key = 'marketplace';
update public.profiles set role_id = (select id from public.admin_roles where key = 'courier') where id = :staff2;
update public.profiles set role_id = (select id from public.admin_roles where key = 'partner') where id = :staff;
insert into public.profiles (id, full_name, role_id) select :outsider, 'Shop Agent', id from public.admin_roles where key = 'partner';
insert into public.partner_shops (id, name, zone_id, address_line, phone, sells, is_pickup, commission_pct) values
  ('5d000000-0000-0000-0000-0000000000b1', 'Request Shop', '40000000-0000-0000-0000-000000000001', 'Bole 21', '+251911000021', true, false, 10);
insert into public.partner_staff (profile_id, shop_id, is_owner) values (:staff, '5d000000-0000-0000-0000-0000000000b1', true), (:outsider, '5d000000-0000-0000-0000-0000000000b1', false);

-- bank accounts: first time free, then locked
select pg_temp.login(:staff2);
select public.courier_set_bank('Awash Bank', 'Courier Two', '0130 555 1234');
select pg_temp.throws($$select public.courier_set_bank('Other Bank', 'Someone', '9999 888 7777')$$, '%bank_locked%', 'courier: a saved bank account is locked');
select pg_temp.throws($$select public.partner_request_create('bank_change', '{"bank_name":"Dashen","account_holder":"Courier Two","account_number":"5555 444 3333"}', null)$$,
  '%invalid_request%', 'a bank change needs a reason');
select pg_temp.ok(public.partner_request_create('bank_change', '{"bank_name":"Dashen Bank","account_holder":"Courier Two","account_number":"5555 444 3333"}', 'Changed my bank')
  ->> 'number' ~ '^RQ-[0-9]+$', 'courier asks Abiye to change the bank account');
select pg_temp.throws($$select public.partner_request_create('bank_change', '{"bank_name":"Dashen Bank","account_holder":"Courier Two","account_number":"5555 444 3334"}', 'Again please')$$,
  '%request_open%', 'only one bank change waiting at a time');
select pg_temp.throws($$select public.partner_request_create('new_agent', '{}', null)$$, 'forbidden', 'couriers cannot ask for shop agents');
select pg_temp.ok((select r ->> 'status' = 'open' and r -> 'details' ->> 'account_ending' = '3333' and position('5555' in r::text) = 0
                     from jsonb_array_elements(public.my_partner_requests()) r where r ->> 'kind' = 'bank_change'), 'courier sees the request; never the full number');
select public.partner_request_create('other', '{}', 'When is my next payment?');
reset role;
select pg_temp.ok((select count(*) from public.notifications_outbox where event_type = 'partner_request') = 2
                  and private.telegram_group('partner_request') = 'security', 'Abiye is told on Telegram (security & admin group)');

select pg_temp.login(:staff);
select public.merchant_set_bank('CBE', 'Request Shop PLC', '1000 2000 3000');
select pg_temp.throws($$select public.merchant_set_bank('CBE', 'Request Shop PLC', '1000 2000 3001')$$, '%bank_locked%', 'shop: a saved bank account is locked');
select public.partner_request_create('bank_change', '{"bank_name":"Awash Bank","account_holder":"Request Shop PLC","account_number":"7777 6666 5555"}', 'New business account');
reset role;
select pg_temp.login(:outsider);
select pg_temp.throws($$select public.partner_request_create('bank_change', '{"bank_name":"X Bank","account_holder":"Me","account_number":"1111 2222 3333"}', 'mine now')$$,
  'forbidden', 'agents cannot ask for a bank change');
select pg_temp.ok(public.partner_request_create('other', '{}', 'The printer label is wrong') ->> 'number' is not null, 'agents can ask a question');
select pg_temp.ok(jsonb_array_length(public.my_partner_requests()) = 1, 'an agent sees only their own requests');
reset role;
select pg_temp.login(:staff);
select pg_temp.ok(jsonb_array_length(public.my_partner_requests()) = 2, 'the owner sees all the shop''s requests');
reset role;

-- the office: bank changes need finance, decisions are logged, the requester hears back
select pg_temp.login(:manager);
select pg_temp.throws($$select public.admin_partner_requests()$$, 'forbidden', 'only finance / shops / couriers staff see requests');
reset role;
select id as bank_rq from private.partner_requests where kind = 'bank_change' and party = 'courier' \gset
select id as q_rq from private.partner_requests where kind = 'other' and party = 'courier' \gset
select id as shop_bank_rq from private.partner_requests where kind = 'bank_change' and party = 'shop' \gset
select pg_temp.login(:super);
select pg_temp.ok((select (r -> 'current_bank' ->> 'account_number') = '0130 555 1234' and r -> 'details' ->> 'account_number' = '5555 444 3333'
                     from jsonb_array_elements(public.admin_partner_requests()) r where r ->> 'id' = :'bank_rq'), 'office sees the current and the new account');
select pg_temp.throws(format($$select public.admin_partner_request_decide(%L, false, '')$$, :'bank_rq'), '%note_required%', 'saying no needs a reason');
select public.admin_partner_request_decide(:'bank_rq', true, 'Checked by phone');
select pg_temp.throws(format($$select public.admin_partner_request_decide(%L, true, 'x')$$, :'bank_rq'), '%already_reviewed%', 'decided once');
select pg_temp.throws(format($$select public.admin_partner_request_decide(%L, true, '')$$, :'q_rq'), '%note_required%', 'a question needs an answer');
select public.admin_partner_request_decide(:'q_rq', true, 'On the 15th.');
select public.admin_partner_request_decide(:'shop_bank_rq', false, 'Please call us first');
reset role;
select pg_temp.ok((select bank_name = 'Dashen Bank' and account_number = '5555 444 3333' from public.payee_banks where party = 'courier' and ref_id = :staff2),
  'approved: the new courier account is saved');
select pg_temp.ok((select account_number = '1000 2000 3000' from public.payee_banks where party = 'shop' and ref_id = '5d000000-0000-0000-0000-0000000000b1'),
  'rejected: the shop account stays');
select pg_temp.ok((select count(*) from public.courier_notifications where courier_id = :staff2 and title like 'Request RQ-%') = 2, 'courier told of both answers in the app');
select pg_temp.ok((select count(*) from public.notifications_outbox where channel = 'email' and event_type = 'partner_request_decided') = 1, 'shop owner emailed the answer');
select pg_temp.ok((select count(*) from public.audit_logs where action in ('partner_request_approved', 'partner_request_closed', 'partner_request_rejected')) = 3
                  and (select count(*) from public.audit_logs where action = 'payee_bank_set' and metadata ->> 'by' = 'admin_request') = 1, 'decisions logged');

-- new shop agents only through Abiye: all details required
select pg_temp.login(:staff);
select pg_temp.throws($$select public.merchant_prepare_agent('new@gmail.com', 'New Agent')$$, '%permission denied%', 'owners can no longer create agents themselves');
select pg_temp.throws($$select public.partner_request_create('new_agent', '{"first_name":"Abebe","last_name":"","phone":"+251911223344","email":"abebe.agent@gmail.com"}', null)$$,
  '%invalid_name%', 'last name required');
select pg_temp.throws($$select public.partner_request_create('new_agent', '{"first_name":"Abebe","last_name":"Kebede","phone":"0911","email":"abebe.agent@gmail.com"}', null)$$,
  '%invalid_phone%', 'phone required');
select pg_temp.throws($$select public.partner_request_create('new_agent', '{"first_name":"Abebe","last_name":"Kebede","phone":"+251911223344","email":""}', null)$$,
  '%invalid_request%', 'email required');
select public.partner_request_create('new_agent', '{"first_name":"Abebe","last_name":"Kebede","phone":"+251911223344","email":"Abebe.Agent@gmail.com","can_manage_products":true}', 'Weekend help');
reset role;
select pg_temp.login(:outsider);
select pg_temp.throws($$select public.partner_request_create('new_agent', '{"first_name":"A","last_name":"B","phone":"+251911223345","email":"x.agent@gmail.com"}', null)$$,
  'forbidden', 'agents cannot ask for agents');
reset role;
select id as agent_rq from private.partner_requests where kind = 'new_agent' \gset
select pg_temp.login(:super);
select pg_temp.ok(public.admin_agent_request_check(:'agent_rq') ->> 'full_name' = 'Abebe Kebede', 'office checks before creating the account');
reset role;
insert into auth.users (id, email, created_at) values ('aaaaaaaa-0000-0000-0000-0000000000a9', 'abebe.agent@gmail.com', now());
select pg_temp.login(:super);
select pg_temp.throws(format($$select public.admin_partner_request_decide(%L, true, null, 'cccccccc-0000-0000-0000-000000000001')$$, :'agent_rq'), '%user_not_found%', 'only the account made for the request is linked');
select public.admin_partner_request_decide(:'agent_rq', true, 'Welcome', 'aaaaaaaa-0000-0000-0000-0000000000a9');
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
select public.partner_request_create('product_access', jsonb_build_object('profile_id', :outsider), null);
select pg_temp.ok((select (m ->> 'product_request_open')::boolean from jsonb_array_elements(public.merchant_team()) m where m ->> 'id' = :outsider), 'team shows the waiting request');
reset role;
select id as prod_rq from private.partner_requests where kind = 'product_access' \gset
select pg_temp.login(:super);
select public.admin_partner_request_decide(:'prod_rq', true, null);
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
