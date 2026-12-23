-- 0121: HR and Finance queues, identity details, shop legal details and documents, automatic HR expiry tickets, customer ID switch.
\ir _helpers.sql
update public.profiles set on_duty = false;
delete from public.support_tickets where source = 'system';
delete from private.expiry_tickets;

-- ---------------------------------------------------------------- queues 4 (HR) and 5 (Finance)
select pg_temp.ok(private.queue_name(4) = 'HR' and private.queue_name(5) = 'Finance' and private.queue_name(1) = 'L1', 'queue names');
select pg_temp.login(:customer);
select (public.customer_create_ticket('other', '', 'Salary question', 'Who do I ask about my payment slip?') ->> 'ticket_id') as t \gset
reset role;

select pg_temp.login(:manager);
-- 0182: everyone in the service portal reads every queue; changing an HR / Finance ticket needs membership.
select pg_temp.ok(private.ticket_readable(1::smallint) and private.ticket_readable(4::smallint) and private.ticket_readable(5::smallint),
  'support staff read every queue, HR and Finance included (0182)');
select pg_temp.ok((public.admin_ticket_counts() ->> 'l4') is not null and (public.admin_ticket_counts() ->> 'l1') is not null, 'counts for every queue');
reset role;

select pg_temp.login(:super);
select pg_temp.ok((public.admin_ticket_counts() ->> 'l4') is not null and (public.admin_ticket_counts() ->> 'l5') is not null, 'Super Admin sees HR and Finance');
select pg_temp.throws(format('select public.admin_ticket_move(%L, 6, %L)', :'t', 'no such queue'), 'invalid_request%', 'no queue 6');
select public.admin_ticket_move(:'t', 5, 'Payment slip: for Finance');
reset role;
select pg_temp.ok((select level from public.support_tickets where id = :'t') = 5, 'moved to Finance');
select pg_temp.ok((select body from public.support_ticket_messages where ticket_id = :'t' order by id desc limit 1) like 'Moved from L1 to Finance:%',
  'the note names the queues');
select pg_temp.ok((select action from public.audit_logs where entity_id = :'t' order by id desc limit 1) = 'ticket_moved', 'logged as moved');
select pg_temp.login(:manager);
select pg_temp.ok(not (public.admin_ticket(:'t') ->> 'can_write')::boolean, 'moved to Finance: support staff still read it, but only Finance members change it (0182)');
select pg_temp.throws(format($$select public.admin_update_ticket(%L, null, null, false, 'hello')$$, :'t'), 'forbidden', 'support staff cannot answer a Finance ticket');
reset role;
select pg_temp.login(:customer);
select pg_temp.ok(exists (select 1 from public.support_tickets where id = :'t'), 'the customer still sees their own ticket');
reset role;

-- queue members for HR: needs queue.hr
select pg_temp.login(:super);
select pg_temp.throws(format('select public.admin_queue_member_set(%L, 4, true)', :staff), 'queue_no_access', 'no queue.hr: cannot join HR');
reset role;
insert into public.profile_permissions (profile_id, permission_key) values (:staff, 'queue.hr');
select pg_temp.login(:super);
select public.admin_queue_member_set(:staff, 4, true);
select pg_temp.ok((select 4::smallint = any(allowed) from public.admin_queue_members() where profile_id = :staff), 'members list: HR allowed');
reset role;
select pg_temp.login(:staff);
select public.staff_set_ticket_available(true);
reset role;

-- ---------------------------------------------------------------- identity (HR details)
select pg_temp.login(:super);
select pg_temp.throws(format('select public.admin_save_staff_hr(%L, %L)', :staff2, '{"job_title": "Cashier"}'), 'id_number_required', 'an ID number is needed');
select public.admin_save_staff_hr(:staff2, jsonb_build_object('fayda_number', '123456789012', 'fayda_expiry', (current_date + 10)::text,
  'passport_number', 'ep1234567', 'passport_expiry', (current_date + 400)::text, 'date_of_birth', '1995-05-01', 'nationality', 'Ethiopian'));
reset role;
select pg_temp.ok((select passport_number = 'EP1234567' and fayda_expiry = current_date + 10 and nationality = 'Ethiopian'
                     from public.staff_hr where profile_id = :staff2), 'HR details saved with expiry dates');
select pg_temp.ok((select position('123456789012' in coalesce(before_data::text, '') || coalesce(after_data::text, '') || metadata::text) = 0
                     from public.audit_logs where action = 'staff_hr_updated' order by id desc limit 1), 'ID number not in the Activity log');

-- ---------------------------------------------------------------- shops: legal details + documents
insert into public.partner_shops (id, name, zone_id, address_line, phone) values
  ('5c000000-0000-0000-0000-0000000000c1', 'Bole Gadgets', '40000000-0000-0000-0000-000000000001', 'Bole 1', '+251911000009');
select pg_temp.login(:staff2);
select pg_temp.throws($$select public.admin_save_shop_legal('5c000000-0000-0000-0000-0000000000c1', '{}')$$, 'forbidden%', 'staff without partners.manage cannot');
select pg_temp.ok(not exists (select 1 from public.shop_legal), 'RLS: shop legal details hidden');
reset role;
select pg_temp.login(:super);
select pg_temp.throws($$select public.admin_save_shop_legal('5c000000-0000-0000-0000-0000000000c1', '{"owner_id_type": "fayda", "owner_id_number": "12AB"}')$$,
  'invalid_request%', 'owner Fayda number checked');
select public.admin_save_shop_legal('5c000000-0000-0000-0000-0000000000c1', jsonb_build_object(
  'trade_name', 'Bole Gadgets PLC', 'business_licence_number', 'aa/14/123', 'licence_expiry', (current_date - 3)::text, 'tin_number', '0012345678',
  'owner_full_name', 'Almaz Bekele', 'owner_phone', '+251911223344', 'owner_id_type', 'passport', 'owner_id_number', 'ep7654321',
  'owner_id_expiry', (current_date + 20)::text));
select pg_temp.ok((select business_licence_number = 'AA/14/123' and owner_id_number = 'EP7654321' from public.shop_legal), 'shop legal details saved');
select public.admin_add_document(jsonb_build_object('shop_id', '5c000000-0000-0000-0000-0000000000c1', 'kind', 'business_licence', 'title', 'Trade licence 2026',
  'file_path', 'shop/5c000000-0000-0000-0000-0000000000c1/' || gen_random_uuid() || '.pdf', 'mime', 'application/pdf', 'size_bytes', 2000,
  'expires_on', (current_date + 5)::text)) as doc \gset
select pg_temp.throws($$select public.admin_add_document(jsonb_build_object('shop_id', '5c000000-0000-0000-0000-0000000000c1', 'kind', 'business_licence',
  'title', 'x', 'file_path', 'staff/5c000000-0000-0000-0000-0000000000c1/' || gen_random_uuid() || '.pdf', 'mime', 'application/pdf', 'size_bytes', 1))$$,
  'invalid_request%', 'shop document must be stored under shop/');
reset role;
select pg_temp.ok((select count(*) from private.expiring_items(30) where item in ('fayda', 'shop_licence', 'shop_owner_id')
                   or (item = 'document' and ref_id = :'doc')) = 4, 'expiring: Fayda, shop licence, owner ID and the shop document');

-- ---------------------------------------------------------------- automatic HR tickets
select private.expiry_ticket_scan() as opened \gset
select pg_temp.ok(:opened >= 4, 'tickets opened for what expires');
select pg_temp.ok(private.expiry_ticket_scan() = 0, 'once per item and date');
select pg_temp.ok((select count(*) from public.support_tickets where source = 'system' and level = 4 and user_id is null and category = 'documents') = :opened,
  'all in the HR queue, no requester');
select id as fayda_t from public.support_tickets where source = 'system' and about_profile = :staff2 and subject like 'Expiring: Fayda%' \gset
select pg_temp.ok((select details like '%Fayda (national ID) of staff2@test.local%expires on%(in 10 days)%' and priority = 3
                     from public.support_tickets where id = :'fayda_t'), 'description: which document, whose, when');
select pg_temp.ok((select subject like 'Expired: Business licence — Bole Gadgets' and priority = 2 and about_shop = '5c000000-0000-0000-0000-0000000000c1'
                     from public.support_tickets where source = 'system' and subject like 'Expired: Business licence%'), 'expired licence: higher priority, about the shop');
select pg_temp.ok((select assigned_to from public.support_tickets where id = :'fayda_t') is null, 'stays in the HR queue even with an HR member available (0124: picked up by hand)');
select private.assign_waiting_tickets();
select pg_temp.ok((select assigned_to from public.support_tickets where id = :'fayda_t') is null, 'waiting-ticket sweep leaves HR tickets in the queue');
select pg_temp.login(:staff);
select public.admin_update_ticket(:'fayda_t', null, :staff);
reset role;
select pg_temp.ok((select assigned_to from public.support_tickets where id = :'fayda_t') = :staff, 'the HR member takes the ticket');

-- the person it concerns (and other staff) cannot see it
select pg_temp.login(:staff2);
select pg_temp.ok(not exists (select 1 from public.support_tickets where source = 'system'), 'not visible to the person concerned');
reset role;
select pg_temp.login(:customer);
select pg_temp.ok(not exists (select 1 from public.support_tickets where source = 'system'), 'not visible to customers');
reset role;

-- staff answers stay internal; the ticket never waits for a requester
select pg_temp.login(:staff);
select pg_temp.ok((public.admin_ticket(:'fayda_t') -> 'about' ->> 'name') = 'staff2@test.local', 'ticket page: who it is about');
select public.admin_update_ticket(:'fayda_t', null, null, false, 'Asked them to bring the new card');
reset role;
select pg_temp.ok((select internal from public.support_ticket_messages where ticket_id = :'fayda_t' order by id desc limit 1), 'answer kept as internal note');
select pg_temp.ok((select status from public.support_tickets where id = :'fayda_t') = 'in_progress', 'not waiting for a requester');

-- renewed: resolves itself; the new date is far away, so no new ticket
update public.staff_hr set fayda_expiry = current_date + 1000 where profile_id = :staff2;
select pg_temp.ok(private.expiry_ticket_scan() = 0, 'renewed: nothing new');
select pg_temp.ok((select status from public.support_tickets where id = :'fayda_t') = 'resolved', 'renewed: ticket resolved');

-- the monitor runs the scan
select pg_temp.ok(position('private.expiry_ticket_scan()' in pg_get_functiondef('private.delivery_monitor_scan()'::regprocedure)) > 0, 'monitor opens HR tickets');

-- ---------------------------------------------------------------- customers: ID switched off
select pg_temp.ok(not private.customer_id_on(), 'customer ID switched off');
select pg_temp.login(:customer);
select pg_temp.ok((public.customer_identity() ->> 'enabled')::boolean = false, 'customer sees it is off');
select pg_temp.throws($$select public.customer_save_identity('{"id_type": "fayda", "id_number": "123456789012"}')$$, 'service_unavailable%', 'off: cannot save');
reset role;
update public.website_settings set value = value || '{"customer_id": true}' where key = 'services';
select pg_temp.login(:customer);
select pg_temp.throws($$select public.customer_save_identity('{"id_type": "fayda", "id_number": "12"}')$$, 'invalid_request%', 'Fayda number checked');
select public.customer_save_identity('{"id_type": "passport", "id_number": "ep1234567", "id_expiry": "2030-01-01"}');
select pg_temp.ok((public.customer_identity() -> 'identity' ->> 'id_number') = 'EP1234567', 'on: customer saves their ID');
reset role;
select pg_temp.login(:staff2);
select pg_temp.throws(format('select public.customer_save_identity(%L)', '{"id_type": "passport", "id_number": "EP1234567"}'), 'forbidden%', 'staff cannot use it');
reset role;
select pg_temp.login(:super);
select pg_temp.ok((public.admin_customer_identity(:customer) ->> 'id_type') = 'passport', 'staff with customers.view read it');
reset role;
select pg_temp.ok(not has_function_privilege('anon', 'public.customer_save_identity(jsonb)', 'execute'), 'anon cannot');
select pg_temp.ok(not has_table_privilege('authenticated', 'private.customer_identity', 'select'), 'private table closed');
rollback;
