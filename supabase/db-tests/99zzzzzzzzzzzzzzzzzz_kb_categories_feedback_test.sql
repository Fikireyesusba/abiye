-- 0147: knowledge base categories; order feedback (customer → Abiye, shop sees its own); no new in-store sales.
\ir _helpers.sql
alter table public.notifications_outbox disable trigger notifications_outbox_customer_email_filter;

-- ------------------------------------------------------------ KB categories
set role anon;
select pg_temp.ok((select count(*) from public.kb_categories where app = 'customer' and name_en = 'General') = 1, 'anyone can read the category list (General in every app)');
select pg_temp.throws($$insert into public.kb_categories (app, name_en) values ('customer', 'Hack')$$, '%permission denied%', 'visitors cannot add categories');
reset role;
select pg_temp.login(:customer);
select pg_temp.throws($$insert into public.kb_categories (app, name_en) values ('customer', 'Hack')$$, '%row-level security%', 'customers cannot add categories');
reset role;
select pg_temp.ok(not exists (select 1 from public.kb_articles a where not exists (select 1 from public.kb_categories c where c.app = a.app and c.name_en = a.category)),
                  'every article is in a listed category');

select pg_temp.login(:super);
insert into public.kb_categories (app, name_en, name_am, sort_order) values ('customer', 'Returns', 'መመለስ', 5);
insert into public.kb_articles (app, slug, category, title_en, body_en, status) values ('customer', 'how-to-return', 'Returns', 'How to return', 'Bring it back within 7 days.', 'published');
select pg_temp.throws($$insert into public.kb_articles (app, slug, category, title_en, body_en) values ('customer', 'x-cat', 'Nope', 'Unknown', 'Unknown category body')$$,
                      '%kb_articles_category_fk%', 'an article needs a listed category');
select pg_temp.throws($$insert into public.kb_articles (app, slug, category, title_en, body_en) values ('courier', 'x-cat', 'Returns', 'Other app', 'Category of another app')$$,
                      '%kb_articles_category_fk%', 'a category belongs to one app');
update public.kb_categories set name_en = 'Returns & refunds' where app = 'customer' and name_en = 'Returns';
select pg_temp.ok((select category from public.kb_articles where app = 'customer' and slug = 'how-to-return') = 'Returns & refunds', 'renaming a category renames it on its articles');
select pg_temp.throws($$delete from public.kb_categories where app = 'customer' and name_en = 'Returns & refunds'$$, '%kb_articles_category_fk%', 'a category with articles cannot be deleted');
delete from public.kb_articles where app = 'customer' and slug = 'how-to-return';
delete from public.kb_categories where app = 'customer' and name_en = 'Returns & refunds';
select pg_temp.ok(not exists (select 1 from public.kb_categories where name_en like 'Returns%'), 'an empty category can be deleted');
reset role;

-- ------------------------------------------------------------ order feedback
update public.website_settings set value = value || '{"selling": true}' where key = 'marketplace';
update public.profiles set role_id = (select id from public.admin_roles where key = 'partner') where id = :staff;
insert into public.profiles (id, full_name, role_id) select :outsider, 'Shop B Clerk', id from public.admin_roles where key = 'partner';
insert into public.partner_shops (id, name, zone_id, address_line, phone, sells, is_pickup, commission_pct) values
  ('5c000000-0000-0000-0000-0000000000fa', 'Feedback Shop A', '40000000-0000-0000-0000-000000000001', 'Bole 1', '+251911000001', true, false, 10),
  ('5c000000-0000-0000-0000-0000000000fb', 'Feedback Shop B', '40000000-0000-0000-0000-000000000001', 'Piassa 2', '+251911000002', true, false, 10);
insert into public.partner_staff (profile_id, shop_id) values (:staff, '5c000000-0000-0000-0000-0000000000fa'), (:outsider, '5c000000-0000-0000-0000-0000000000fb');
insert into public.products (id, slug, sku, name_en, name_am, category_id, price_etb, stock_quantity, status, shop_id, review_status, approved_at)
select '5d000000-0000-0000-0000-0000000000fa', 'feedback-a', 'FB-A1', 'Case A', 'Case A', category_id, 200, 10, 'active', '5c000000-0000-0000-0000-0000000000fa', 'approved', now() from public.products where id = :charger;

set role service_role;
create temp table t_o as select public.create_order_for_user(:customer, pg_temp.order_payload(gen_random_uuid(),
  '[{"type":"product","product_id":"5d000000-0000-0000-0000-0000000000fa","quantity":1}]'::jsonb)) as r;
reset role;
select r ->> 'order_id' as oid, r ->> 'order_number' as onum from t_o \gset
select pg_temp.ok(exists (select 1 from public.order_shop_parts where order_id = :'oid'::uuid and shop_id = '5c000000-0000-0000-0000-0000000000fa'), 'the order has a part for Shop A');

-- not before the order is completed; only the customer who placed it
select pg_temp.login(:customer);
select pg_temp.throws(format($$select public.submit_order_feedback(%L, 5, 'Great')$$, :'oid'), 'feedback_not_allowed', 'no feedback before the order is completed');
reset role;
update public.orders set status = 'completed', payment_status = 'verified', payment_verified_at = now() where id = :'oid'::uuid;
select pg_temp.login(:customer2);
select pg_temp.throws(format($$select public.submit_order_feedback(%L, 5, 'Not mine')$$, :'oid'), 'order_not_found', 'another customer cannot send feedback on it');
reset role;
set role anon;
select pg_temp.throws(format($$select public.submit_order_feedback(%L, 5, 'x')$$, :'oid'), '%permission denied%', 'signed-out visitors cannot send feedback');
reset role;
select pg_temp.login(:customer);
select pg_temp.throws(format($$select public.submit_order_feedback(%L, 6, 'x')$$, :'oid'), 'invalid_request', 'stars are 1 to 5');
select pg_temp.throws(format($$select public.submit_order_feedback(%L, 4, %L)$$, :'oid', repeat('a', 1001)), 'invalid_request', 'comment at most 1000 characters');
select pg_temp.ok(not (public.submit_order_feedback(:'oid'::uuid, 4, '  Good, packing could be better  ') ->> 'updated')::boolean, 'feedback sent');
select pg_temp.ok((select rating = 4 and comment = 'Good, packing could be better' from public.order_feedback where order_id = :'oid'::uuid), 'the customer reads their own feedback (trimmed)');
select pg_temp.ok((public.submit_order_feedback(:'oid'::uuid, 5, 'Changed my mind') ->> 'updated')::boolean, 'changed within 7 days');
select pg_temp.throws($$update public.order_feedback set rating = 1$$, '%permission denied%', 'the table cannot be written directly');
reset role;
select pg_temp.login(:customer2);
select pg_temp.ok(not exists (select 1 from public.order_feedback), 'other customers do not see it');
reset role;
update public.order_feedback set created_at = now() - interval '8 days' where order_id = :'oid'::uuid;
select pg_temp.login(:customer);
select pg_temp.throws(format($$select public.submit_order_feedback(%L, 1, 'Too late')$$, :'oid'), 'feedback_closed', 'not changed after 7 days');
reset role;

-- staff with Reviews read it (with the customer and the shops); others cannot
select pg_temp.login(:super);
select pg_temp.ok((select rating = 5 and comment = 'Changed my mind' and shops = 'Feedback Shop A' and customer_name is not null
                     from public.admin_order_feedback() where order_id = :'oid'::uuid), 'staff with Reviews see the feedback, the customer and the shop');
select pg_temp.ok((select count(*) from public.admin_order_feedback(1)) = 0, 'filter by stars');
reset role;
select pg_temp.login(:customer);
select pg_temp.throws($$select * from public.admin_order_feedback()$$, 'forbidden', 'customers cannot read all feedback');
reset role;

-- the shop sees feedback on its sales, without the customer's name; another shop does not
select pg_temp.login(:staff);
select pg_temp.ok((select (x ->> 'rating')::int = 5 and x ->> 'comment' = 'Changed my mind' and not x ? 'customer_name' and x -> 'items' -> 0 ->> 'name' = 'Case A'
                     from jsonb_array_elements(public.merchant_order_feedback()) x where x ->> 'order_number' = :'onum'),
                  'Shop A sees the feedback on its order (no customer name)');
reset role;
select pg_temp.login(:outsider);
select pg_temp.ok(jsonb_array_length(public.merchant_order_feedback()) = 0, 'Shop B does not see it');
reset role;
select pg_temp.login(:customer);
select pg_temp.throws($$select public.merchant_order_feedback()$$, '%', 'customers have no shop feedback');
reset role;

-- ------------------------------------------------------------ in-store sales: switched off
select pg_temp.ok(not has_function_privilege('authenticated', 'public.admin_create_instore_sale(jsonb,text,text,text,numeric,text,uuid)', 'execute'),
                  'nobody signed in can record an in-store sale');
select pg_temp.ok(has_function_privilege('authenticated', 'public.admin_void_instore_sale(uuid,text)', 'execute'), 'a past in-store sale can still be voided');

rollback;
