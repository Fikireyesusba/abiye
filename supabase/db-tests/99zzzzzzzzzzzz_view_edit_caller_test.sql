-- 0142: every permission can be given as View (see only) or Edit (see and change);
-- Operations open Engineering tickets for a customer, courier or shop who phoned in.
\ir _helpers.sql
alter table public.notifications_outbox enable trigger notifications_outbox_telegram_filter;

-- ---- View / Edit
select pg_temp.ok(private.permission_is_read_only('dashboard.view') and private.permission_is_read_only('orders.view_all')
                  and not private.permission_is_read_only('staff.manage'), 'permissions that only show things have one level');

insert into public.profile_permissions (profile_id, permission_key, access) values (:staff2, 'staff.manage', 'view');
select pg_temp.login(:staff2);
select pg_temp.ok(private.can_view('staff.manage') and not private.has_permission('staff.manage'), 'view only: can see, cannot change');
select pg_temp.ok((select count(*) from public.admin_permission_holders()) > 0, 'view only: the list of permission holders opens');
select pg_temp.throws($$select public.admin_save_role(null, 'Hackers', 'x', array['staff.manage'], array[]::text[])$$, 'forbidden%', 'view only: cannot save a permission set');
select pg_temp.ok(not (public.my_admin_context() -> 'edit_permissions') ? 'staff.manage' and (public.my_admin_context() -> 'permissions') ? 'staff.manage',
  'my_admin_context: seen in permissions, not in edit_permissions');
reset role;

-- partner shops read policy: view is enough to read
insert into public.partner_shops (id, name, zone_id, address_line, phone, sells, is_pickup) values
  ('5e000000-0000-0000-0000-00000000000a', 'Caller Test Shop', '40000000-0000-0000-0000-000000000001', 'Bole 1', '+251911000099', true, false);
insert into public.profile_permissions (profile_id, permission_key, access) values (:staff2, 'partners.manage', 'view');
select pg_temp.login(:staff2);
select pg_temp.ok(exists (select 1 from public.partner_shops where id = '5e000000-0000-0000-0000-00000000000a'), 'view only: shop list is visible');
reset role;
delete from public.profile_permissions where profile_id = :staff2 and permission_key = 'partners.manage';

-- saving a set: View and Edit; permissions that only show things are stored as Edit
select pg_temp.login(:super);
create temp table r1 as select public.admin_save_role(null, 'Auditors', 'Looks only', array['dashboard.view'], array['orders.manage', 'products.manage', 'dashboard.view']) as id;
reset role;
select id as rid from r1 \gset
select pg_temp.ok((select jsonb_object_agg(permission_key, access) from public.role_permissions where role_id = :rid)
                  = '{"dashboard.view": "edit", "orders.manage": "view", "products.manage": "view"}'::jsonb, 'set saved with View and Edit levels');
select pg_temp.login(:super);
select public.admin_save_role(:rid::smallint, 'Auditors', 'Looks only', array['dashboard.view', 'orders.manage']);
reset role;
select pg_temp.ok((select jsonb_object_agg(permission_key, access) from public.role_permissions where role_id = :rid)
                  = '{"dashboard.view": "edit", "orders.manage": "edit", "products.manage": "view"}'::jsonb, 'old 4-argument save keeps View grants');

-- personal permissions
select pg_temp.login(:super);
select public.admin_set_member_permissions(:staff2, array['kpi.view'], array['customers.manage', 'promotions.manage']);
reset role;
select pg_temp.ok((select jsonb_object_agg(permission_key, access) from public.profile_permissions where profile_id = :staff2)
                  = '{"kpi.view": "edit", "customers.manage": "view", "promotions.manage": "view"}'::jsonb, 'personal permissions: View and Edit');

-- an approved access request gives Edit (also when they could already see it)
update public.profiles set manager_id = :manager where id = :staff2;
select pg_temp.login(:manager);
create temp table a1 as select public.staff_create_ticket(jsonb_build_object('kind', 'access', 'title', 'Needs promotions', 'body', 'To change promotions',
  'permission', 'promotions.manage', 'for', :staff2)) as id;
reset role;
select id as aid from a1 \gset
select pg_temp.login(:super);
select public.admin_decide_ticket(:'aid', true, 'ok');
reset role;
select pg_temp.ok((select access from public.profile_permissions where profile_id = :staff2 and permission_key = 'promotions.manage') = 'edit',
  'approved access request: View becomes Edit');

-- ---- Engineering ticket for a caller
insert into public.profiles (id, full_name, role_id, phone) select :outsider, 'Caller Courier', id, '+251922334455' from public.admin_roles where key = 'courier';
create temp table t1 as select public.create_order_for_user(:customer, pg_temp.order_payload(gen_random_uuid(), jsonb_build_array(
  jsonb_build_object('type', 'product', 'product_id', :charger::uuid, 'quantity', 1)))) as r;
select (select order_number from public.orders where id = (r ->> 'order_id')::uuid) as ono, r ->> 'order_id' as oid from t1 \gset
select member_id as cmember from public.customer_accounts where id = :customer \gset
select member_id as kmember from public.customer_accounts where id = :outsider \gset

create function pg_temp.eng(p_caller jsonb) returns uuid language sql as $$
  select public.staff_create_ticket(jsonb_build_object('kind', 'engineering', 'category', 'bug', 'title', 'App problem', 'body', 'Phoned in', 'caller', p_caller)) $$;

select pg_temp.login(:manager);
create temp table e1 as select pg_temp.eng(jsonb_build_object('kind', 'customer', 'order_number', lower(:'ono'))) as id;
select pg_temp.throws($$select pg_temp.eng('{"kind":"customer","user_id":"12"}')$$, 'user_not_found%', 'User ID must be 6 digits');
select pg_temp.throws($$select pg_temp.eng('{"kind":"customer","phone":"0911"}')$$, 'invalid_phone%', 'phone must be +251…');
select pg_temp.throws($$select pg_temp.eng('{"kind":"customer","order_number":"ET-NOPE"}')$$, 'order_not_found%', 'unknown order');
select pg_temp.throws($$select pg_temp.eng('{"kind":"customer"}')$$, 'invalid_request%', 'at least one detail of the caller');
select pg_temp.throws($$select pg_temp.eng('{"kind":"robot","user_id":"123456"}')$$, 'invalid_request%', 'caller kind must be customer, courier or shop');
select pg_temp.throws(format($$select pg_temp.eng('{"kind":"courier","user_id":"%s"}')$$, :'cmember'), 'invalid_request%', 'a customer is not a courier');
select pg_temp.throws(format($$select public.staff_create_ticket(jsonb_build_object('kind', 'approval', 'category', 'other', 'title', 'Money', 'body', 'please',
  'caller', jsonb_build_object('kind', 'customer', 'user_id', %L)))$$, :'cmember'), 'invalid_request%', 'callers only on Engineering tickets');
create temp table e2 as select pg_temp.eng(jsonb_build_object('kind', 'courier', 'phone', '+251922334455')) as id;
create temp table e3 as select pg_temp.eng(jsonb_build_object('kind', 'courier', 'user_id', :'kmember')) as id;
reset role;
select id as e1 from e1 \gset
select id as e2 from e2 \gset
select pg_temp.ok((select caller_kind = 'customer' and caller_profile_id = :customer and caller_order_id = :'oid'::uuid from public.internal_tickets where id = :'e1'),
  'customer found from the order number');
select pg_temp.ok((select caller_kind = 'courier' and caller_profile_id = :outsider and caller_phone = '+251922334455' from public.internal_tickets where id = :'e2'),
  'courier found from the phone number');
select pg_temp.ok((select caller_profile_id = :outsider from public.internal_tickets t join e3 on e3.id = t.id), 'courier found from the User ID');

-- shop: an agent of a shop
insert into public.partner_staff (profile_id, shop_id) values (:staff, '5e000000-0000-0000-0000-00000000000a');
select member_id as smember from public.customer_accounts where id = :staff \gset
select pg_temp.login(:manager);
create temp table e4 as select pg_temp.eng(jsonb_build_object('kind', 'shop', 'user_id', :'smember')) as id;
reset role;
select pg_temp.ok((select caller_shop_id = '5e000000-0000-0000-0000-00000000000a' from public.internal_tickets t join e4 on e4.id = t.id), 'shop caller: the shop is on the ticket');

-- Telegram: kind, User ID and order — never the phone or the name
select pg_temp.ok((select payload ->> 'caller' = 'courier' and payload ->> 'caller_user_id' = :'kmember' and not payload::text like '%+251922334455%'
                          and not payload::text like '%Caller Courier%'
                     from public.notifications_outbox where event_type = 'internal_ticket' and payload ->> 'ticket_id' = :'e2' order by id limit 1),
  'Telegram: the caller by User ID, no phone or name');
select pg_temp.ok((select payload ->> 'order_number' = :'ono' from public.notifications_outbox
                    where event_type = 'internal_ticket' and payload ->> 'ticket_id' = :'e1' order by id limit 1), 'Telegram: the order number');

-- who can see the caller's details: the requester and Engineering; not other staff
select pg_temp.login(:manager);
select pg_temp.ok((public.internal_ticket_caller(:'e2') ->> 'phone') = '+251922334455' and (public.internal_ticket_caller(:'e2') ->> 'name') = 'Caller Courier'
                  and (public.internal_ticket_caller(:'e1') ->> 'order_number') = :'ono', 'requester sees who called');
reset role;
select pg_temp.login(:staff);
select pg_temp.throws(format($$select public.internal_ticket_caller(%L)$$, :'e2'), '%', 'other staff do not see it');
reset role;

rollback;
