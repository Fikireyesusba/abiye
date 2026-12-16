-- 0131: shop / courier applications from the public website.
\ir _helpers.sql

-- only the website server can submit
set role anon;
select pg_temp.throws($$select public.submit_partner_application('{"kind":"courier"}')$$, '%permission denied%', 'visitors cannot submit directly');
select pg_temp.throws($$select * from public.partner_applications$$, '%permission denied%', 'visitors cannot read applications');
reset role;
select pg_temp.login(:customer);
select pg_temp.throws($$select public.submit_partner_application('{"kind":"courier"}')$$, '%permission denied%', 'customers cannot submit directly');
select pg_temp.ok((select count(*) from public.partner_applications) = 0, 'customers see no applications');
reset role;

set role service_role;
create temp table t_a as select
  public.submit_partner_application('{"kind":"shop","full_name":"Hana Tesfaye","phone":"+251911000131","email":"Hana@Example.com","city":"Addis Ababa",
    "business_name":"Hana Beauty","products":"Perfumes and skincare","has_licence":true,"message":"We have two shops","locale":"am"}') as shop,
  public.submit_partner_application('{"kind":"courier","full_name":"Abel Girma","phone":"+251911000132","city":"Adama","vehicle":"motorbike","has_licence":true}') as courier;
select pg_temp.throws($$select public.submit_partner_application('{"kind":"shop","full_name":"Hana T","phone":"+251911000131","city":"Addis Ababa","business_name":"Hana 2"}')$$,
  'application_exists', 'one open application per phone and kind');
select public.submit_partner_application('{"kind":"courier","full_name":"Hana Tesfaye","phone":"+251911000131","city":"Addis Ababa","vehicle":"car"}');
select pg_temp.throws($$select public.submit_partner_application('{"kind":"shop","full_name":"No Name","phone":"+251911000133","city":"Adama"}')$$,
  'invalid_request', 'a shop application needs the business name');
select pg_temp.throws($$select public.submit_partner_application('{"kind":"courier","full_name":"No Vehicle","phone":"+251911000134","city":"Adama"}')$$,
  'invalid_request', 'a courier application needs the vehicle');
select pg_temp.throws($$select public.submit_partner_application('{"kind":"courier","full_name":"Bad Vehicle","phone":"+251911000135","city":"Adama","vehicle":"rocket"}')$$,
  'invalid_request', 'only known vehicles');
select pg_temp.throws($$select public.submit_partner_application('{"kind":"courier","full_name":"Bad Phone","phone":"0911","city":"Adama","vehicle":"car"}')$$,
  'invalid_phone', 'Ethiopian mobile number required');
select pg_temp.throws($$select public.submit_partner_application('{"kind":"admin","full_name":"X Y","phone":"+251911000136","city":"Adama"}')$$,
  'invalid_request', 'only shop or courier');
reset role;
select pg_temp.ok((select (shop ->> 'number') ~ '^AP-[0-9]+$' from t_a), 'application numbered AP-…');
create temp table t_ids as select (select a.id from public.partner_applications a, t_a where a.number = t_a.shop ->> 'number') as shop_id,
                                  (select a.id from public.partner_applications a, t_a where a.number = t_a.courier ->> 'number') as courier_id;
grant select on t_ids to authenticated;
select pg_temp.ok((select email = 'hana@example.com' and locale = 'am' and status = 'new' and has_licence from public.partner_applications where phone = '+251911000131' and kind = 'shop'),
  'saved: email in lower case, language, status new');
select pg_temp.ok((select business_name is null and products is null from public.partner_applications where phone = '+251911000131' and kind = 'courier'),
  'shop fields are not stored on a courier application');
select pg_temp.ok((select count(*) from public.notifications_outbox where event_type = 'partner_application') = 3
  and private.telegram_group('partner_application') = 'security', 'each application announced in the Security & admin group');
select pg_temp.ok(not exists (select 1 from public.notifications_outbox where event_type = 'partner_application'
  and (payload::text like '%Hana Tesfaye%' or payload::text like '%+251911000131%')), 'no name or phone in the Telegram message');

-- staff: shop applications need partners.manage, courier applications couriers.manage
select pg_temp.login(:staff);
select pg_temp.ok((select count(*) from public.partner_applications) = 0, 'staff without the permissions see nothing');
select pg_temp.throws(format($$select public.admin_review_application(%L, 'contacted')$$, (select shop_id from t_ids)), 'forbidden', 'and cannot review');
reset role;
insert into public.profile_permissions (profile_id, permission_key) values (:manager, 'couriers.manage');
select pg_temp.login(:manager);
select pg_temp.ok((select count(*) from public.partner_applications) = 2 and not exists (select 1 from public.partner_applications where kind = 'shop'),
  'couriers.manage sees courier applications only');
select pg_temp.throws(format($$select public.admin_review_application(%L, 'contacted')$$, (select shop_id from t_ids)), 'forbidden', 'cannot review a shop application');
reset role;
select pg_temp.login(:manager);
select pg_temp.throws(format($$select public.admin_review_application(%L, 'hired')$$, (select courier_id from t_ids)),
  'invalid_request', 'only known statuses');
select public.admin_review_application((select courier_id from t_ids), 'contacted', 'Called, interview Monday');
reset role;
select pg_temp.ok((select status = 'contacted' and staff_note = 'Called, interview Monday' and reviewed_by = :manager and reviewed_at is not null
  from t_ids, public.partner_applications a where a.id = t_ids.courier_id), 'status and note saved with who reviewed it');
select pg_temp.ok(exists (select 1 from public.audit_logs where action = 'application_reviewed' and entity_type = 'partner_application'), 'review in the activity log');
-- while it is still open, the same phone cannot apply again; once decided, it can
set role service_role;
select pg_temp.throws($$select public.submit_partner_application('{"kind":"courier","full_name":"Abel Girma","phone":"+251911000132","city":"Adama","vehicle":"car"}')$$,
  'application_exists', 'contacted is still open');
reset role;
select pg_temp.login(:super);
select public.admin_review_application((select courier_id from t_ids), 'rejected', null);
reset role;
set role service_role;
select public.submit_partner_application('{"kind":"courier","full_name":"Abel Girma","phone":"+251911000132","city":"Adama","vehicle":"car"}');
reset role;
select pg_temp.ok((select count(*) from public.partner_applications where phone = '+251911000132') = 2, 'a decided application allows a new one');

-- delete (personal data): permission checked, only the number kept in the log
select pg_temp.login(:manager);
select pg_temp.throws(format($$select public.admin_delete_application(%L)$$, (select shop_id from t_ids)), 'forbidden', 'cannot delete a shop application without partners.manage');
reset role;
select pg_temp.login(:super);
select public.admin_delete_application((select shop_id from t_ids));
reset role;
select pg_temp.ok(not exists (select 1 from public.partner_applications a, t_ids where a.id = t_ids.shop_id), 'deleted');
select pg_temp.ok((select after_data is null and before_data = '{"status": "new"}'::jsonb from public.audit_logs where action = 'application_deleted' limit 1), 'deletion logged without personal details');
select pg_temp.login(:customer);
select pg_temp.throws($$update public.partner_applications set status = 'approved'$$, '%permission denied%', 'no direct changes');
reset role;
