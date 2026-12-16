-- 0122: hr.manage guards HR details and people's documents; start / end dates; people / shops who left get no expiry tickets.
\ir _helpers.sql
update public.profiles set on_duty = false;
update public.profiles set role_id = (select id from public.admin_roles where key = 'courier') where id = :staff2;
delete from public.support_tickets where source = 'system';
delete from private.expiry_tickets;
-- manager: staff.manage + documents.manage, but no hr.manage
insert into public.profile_permissions (profile_id, permission_key) values (:manager, 'staff.manage'), (:manager, 'documents.manage'), (:manager, 'app_users.manage')
on conflict do nothing;
delete from public.role_permissions where permission_key = 'hr.manage' and role_id = (select id from public.admin_roles where key = 'manager');

select pg_temp.ok(exists (select 1 from public.role_permissions rp join public.admin_roles r on r.id = rp.role_id where r.key = 'super_admin' and rp.permission_key = 'hr.manage'),
  'Super Admin has hr.manage');
select pg_temp.login(:super);
select public.admin_save_staff_hr(:staff2, jsonb_build_object('fayda_number', '123456789012', 'fayda_expiry', (current_date + 5)::text, 'start_date', '2026-01-10'));
select public.admin_add_document(jsonb_build_object('profile_id', :staff2, 'kind', 'fayda', 'title', 'Fayda card',
  'file_path', 'staff/' || :staff2 || '/' || gen_random_uuid() || '.pdf', 'mime', 'application/pdf', 'size_bytes', 100, 'expires_on', (current_date + 7)::text)) as doc \gset
select pg_temp.ok(exists (select 1 from public.staff_hr where profile_id = :staff2) and exists (select 1 from public.documents where id = :'doc'), 'HR: sees details and documents');
select pg_temp.throws(format('select public.admin_save_staff_hr(%L, %L)', :staff2, jsonb_build_object('fayda_number', '123456789012', 'start_date', '2026-02-01', 'end_date', '2026-01-01')),
  'invalid_request%', 'end date before start date refused');
reset role;

select pg_temp.login(:manager);
select pg_temp.ok(not exists (select 1 from public.staff_hr), 'staff.manage without HR: no HR details');
select pg_temp.ok(not exists (select 1 from public.documents where profile_id is not null), 'documents.manage without HR: no people''s documents');
select pg_temp.throws(format('select public.admin_save_staff_hr(%L, %L)', :staff2, '{"fayda_number": "123456789012"}'), 'forbidden%', 'cannot save HR details');
select pg_temp.throws(format('select public.admin_delete_document(%L)', :'doc'), 'forbidden%', 'cannot delete a person''s document');
select pg_temp.throws(format('select public.admin_add_document(%L)', jsonb_build_object('profile_id', :staff2, 'kind', 'cv', 'title', 'CV',
  'file_path', 'staff/' || :staff2 || '/' || gen_random_uuid() || '.pdf', 'mime', 'application/pdf', 'size_bytes', 1)), 'forbidden%', 'cannot upload a person''s document');
select pg_temp.ok(not exists (select 1 from public.admin_expiring(60) where item in ('fayda', 'document')), 'Expiring list: no people''s items without HR');
select pg_temp.ok((public.admin_app_user(:staff2) -> 'hr') = 'null'::jsonb or (public.admin_app_user(:staff2) -> 'hr') is null, 'App users: no HR details without HR');
reset role;
select pg_temp.login(:staff2);
select pg_temp.ok(not exists (select 1 from public.staff_hr), 'the person cannot read their own HR record');
reset role;

-- left: no more expiry tickets, open ones resolve
select private.expiry_ticket_scan();
select id as t from public.support_tickets where source = 'system' and about_profile = :staff2 and subject like '%Fayda (national ID)%' limit 1 \gset
select pg_temp.login(:super);
select public.admin_save_staff_hr(:staff2, jsonb_build_object('fayda_number', '123456789012', 'fayda_expiry', (current_date + 5)::text,
  'start_date', '2026-01-10', 'end_date', current_date::text, 'end_reason', 'Resigned'));
reset role;
select pg_temp.ok((select end_reason from public.staff_hr where profile_id = :staff2) = 'Resigned', 'end date and reason saved');
select pg_temp.ok(not exists (select 1 from private.expiring_items(30) where ref_id = :staff2 or ref_id = :'doc'), 'left: nothing of theirs expires any more');
select private.expiry_ticket_scan();
select pg_temp.ok((select status from public.support_tickets where id = :'t') = 'resolved', 'left: open HR ticket resolved');

-- shops: start / end
insert into public.partner_shops (id, name, zone_id, address_line, phone) values
  ('5c000000-0000-0000-0000-0000000000d1', 'Ended Shop', '40000000-0000-0000-0000-000000000001', 'Piassa 1', '+251911000019');
select pg_temp.login(:super);
select public.admin_save_shop_legal('5c000000-0000-0000-0000-0000000000d1', jsonb_build_object('business_licence_number', 'X1', 'licence_expiry', (current_date + 3)::text,
  'start_date', '2025-01-01', 'end_date', (current_date - 1)::text, 'end_reason', 'Contract ended'));
reset role;
select pg_temp.ok((select start_date = '2025-01-01' and end_reason = 'Contract ended' from public.shop_legal where shop_id = '5c000000-0000-0000-0000-0000000000d1'), 'shop start / end saved');
select pg_temp.ok(not exists (select 1 from private.expiring_items(30) where ref_id = '5c000000-0000-0000-0000-0000000000d1'), 'ended shop: no licence expiry');
rollback;
