-- 0092: managers, access requests by the manager, templates (Engineering), delivery group, courier trip pay.
\ir _helpers.sql
-- managers: only Manager / Super Admin sets
select pg_temp.throws(format($$update public.profiles set manager_id = %L where id = %L$$, :staff2, :staff), 'invalid_manager', 'a plain staff member cannot be a manager');
select pg_temp.throws(format($$update public.profiles set manager_id = %L where id = %L$$, :manager, :manager), 'invalid_manager', 'nobody manages themselves');
select pg_temp.login(:super);
select public.admin_set_staff_manager(:staff, :manager);
reset role;
select pg_temp.ok((select manager_id from public.profiles where id = :staff) = :manager, 'manager set (Staff → person)');
-- access request: only the manager, for a team member
select pg_temp.login(:staff2);
select pg_temp.throws(format($$select public.staff_create_ticket(jsonb_build_object('kind','access','title','Give access','body','please now','permission','payments.view','for',%L))$$, :staff),
  'not_their_manager', 'someone who is not the manager cannot ask');
reset role;
select pg_temp.login(:manager);
select pg_temp.ok((select count(*) from public.my_team_members() where id = :staff) = 1, 'the manager sees their team members');
select public.staff_create_ticket(jsonb_build_object('kind','access','title','Payments for Saturdays','body','Covers Saturday receipts',
  'permission','payments.view','for',:staff,'template_id',(select id from public.internal_ticket_templates where kind = 'access' limit 1),
  'fields',jsonb_build_object('Reason','Saturday cover'))) as acc \gset
reset role;
select pg_temp.login(:staff);
select pg_temp.ok((select count(*) from public.internal_tickets where id = :'acc'::uuid) = 1, 'the team member sees the request made for them');
reset role;
select pg_temp.login(:super);
select public.admin_decide_ticket(:'acc'::uuid, true, 'ok');
reset role;
select pg_temp.ok(exists (select 1 from public.profile_permissions where profile_id = :staff and permission_key = 'payments.view')
                  and not exists (select 1 from public.profile_permissions where profile_id = :manager and permission_key = 'payments.view'),
  'approved: the permission goes to the team member, not the manager');
-- templates: Engineering edits, others read
select pg_temp.ok((select count(*) from public.internal_ticket_templates where is_active) >= 5, 'starter templates');
select pg_temp.login(:staff);
select pg_temp.throws($$select public.admin_save_ticket_template('{"kind":"engineering","name":"Hack","labels":[]}')$$, 'forbidden', 'only Engineering changes templates');
reset role;
update public.profiles set role_id = (select id from public.admin_roles where key = 'engineering') where id = :staff2;
select pg_temp.login(:staff2);
select public.admin_save_ticket_template('{"kind":"engineering","name":"Printer jam","category":"device","labels":["Printer","Paper size"]}') as tpl \gset
select pg_temp.throws($$select public.admin_save_ticket_template('{"kind":"engineering","name":"Bad","labels":[1,2]}')$$, 'invalid_request', 'labels are text');
reset role;
select pg_temp.ok((select labels from public.internal_ticket_templates where id = :'tpl'::bigint) = '["Printer","Paper size"]'::jsonb, 'Engineering adds a template with labels');
-- delivery group
select pg_temp.ok(private.telegram_group('payment_verified') = 'orders' and private.telegram_group('ops_no_courier') = 'delivery', 'new paid orders → orders group (0141); operations alerts → Deliveries group (0145)');
-- courier trip pay
update public.website_settings set value = value || '{"trip":{"enabled":true,"window_minutes":30,"same_city":true,"extra_pct":40,"min_extra_etb":30}}' where key = 'courier';
set role service_role;
create temp table t_o as select n, public.create_order_for_user(:customer, pg_temp.order_payload(gen_random_uuid(),
  jsonb_build_array(jsonb_build_object('type', 'product', 'product_id', '20000000-0000-0000-0000-000000000007', 'quantity', 1)), 'delivery')) as r
  from generate_series(1, 3) n;
reset role;
create temp table t_id as select n, (r ->> 'order_id')::uuid as id from t_o;
update public.orders set picked_up_at = now() - interval '10 minutes' where id = (select id from t_id where n = 1);
update public.orders set picked_up_at = now() - interval '5 minutes' where id = (select id from t_id where n = 2);
update public.orders set picked_up_at = now() - interval '3 hours' where id = (select id from t_id where n = 3);
insert into public.courier_earnings (courier_id, order_id, order_number, amount_etb)
  select :manager, id, 'T' || n, 200 from t_id order by n;
select pg_temp.ok((select string_agg(e.amount_etb::text || ':' || coalesce(e.full_amount_etb::text, '-'), ',' order by t.n)
                     from public.courier_earnings e join t_id t on t.id = e.order_id) = '200.00:-,80.00:200.00,200.00:-',
  'trip pay: 1st order full, 2nd (same trip) 40%, a later trip full again');
select pg_temp.ok((select trip_note from public.courier_earnings where order_id = (select id from t_id where n = 2)) like 'Same trip as%',
  'the courier sees why (same trip note)');
select pg_temp.ok((select delivery_fee_etb from public.orders where id = (select id from t_id where n = 2)) =
                  (select delivery_fee_etb from public.orders where id = (select id from t_id where n = 1)), 'customers'' delivery fee unchanged');
select pg_temp.login(:manager);
select pg_temp.throws($$select public.admin_set_trip_pay('{"enabled":true,"window_minutes":30,"extra_pct":40}')$$, 'forbidden', 'only the Super Admin sets trip pay');
reset role;
select pg_temp.login(:super);
select pg_temp.throws($$select public.admin_set_trip_pay('{"enabled":true,"window_minutes":1,"extra_pct":40}')$$, 'invalid_request', 'window 5–240 minutes');
select public.admin_set_trip_pay('{"enabled":false,"window_minutes":45,"same_city":false,"extra_pct":60,"min_extra_etb":50}');
reset role;
select pg_temp.ok((select value -> 'trip' ->> 'window_minutes' from public.website_settings where key = 'courier') = '45', 'trip pay rules saved');
rollback;
