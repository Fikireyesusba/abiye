-- 0129: knowledge base (customer / courier / shop) and Fikir chats.
\ir _helpers.sql

select pg_temp.ok((select count(*) from public.kb_articles where status = 'published' and app = 'customer') >= 10, 'customer starter articles exist');
select pg_temp.ok((select count(*) from public.kb_articles where status = 'published' and app = 'courier') >= 5, 'courier starter articles exist');
select pg_temp.ok((select count(*) from public.kb_articles where status = 'published' and app = 'shop') >= 5, 'shop starter articles exist');
select pg_temp.ok((select enabled and name = 'Fiki' from public.fikir_settings), 'the assistant is on by default and called Fiki (0134)');
select pg_temp.ok(exists (select 1 from public.role_permissions rp join public.admin_roles r on r.id = rp.role_id
  where r.key = 'super_admin' and rp.permission_key = 'kb.manage'), 'Super Admin has Knowledge base & Fikir');
select pg_temp.ok((select count(*) from public.role_permissions rp join public.admin_roles r on r.id = rp.role_id
  where r.key = 'super_admin' and rp.permission_key in ('fikir.settings', 'fikir.rules', 'fikir.insights', 'fikir.conversations')) = 4, 'Super Admin has every Fikir permission');
select pg_temp.ok(not exists (select 1 from public.role_permissions a where a.permission_key = 'kb.manage'
  and not exists (select 1 from public.role_permissions b where b.role_id = a.role_id and b.permission_key = 'fikir.settings')), 'sets with Knowledge base kept Fikir settings (0132)');

insert into public.kb_articles (app, slug, title_en, body_en, status) values
  ('customer', 'draft-x', 'Draft article', 'Not ready yet for customers.', 'draft'),
  ('customer', 'archived-x', 'Archived article', 'Old text for customers.', 'archived');

-- visitors: published articles of every app (help center in the browser, 0157)
set role anon;
select pg_temp.ok((select count(*) from public.kb_articles where app = 'courier') >= 5 and (select count(*) from public.kb_articles where app = 'shop') >= 5, 'visitors read the courier and shop help center (0157)');
select pg_temp.ok(not exists (select 1 from public.kb_articles where status <> 'published'), 'visitors do not see drafts or archived articles');
select pg_temp.ok((select count(*) from public.kb_articles where app = 'customer') >= 10, 'visitors read the customer knowledge base');
select pg_temp.throws($$select * from public.fikir_settings$$, '%permission denied%', 'visitors cannot read Fikir settings');
select pg_temp.throws($$select * from public.fikir_messages$$, '%permission denied%', 'visitors cannot read chats');
reset role;

-- a customer: same as a visitor, never other apps, never chats
select pg_temp.login(:customer);
select pg_temp.ok(not exists (select 1 from public.kb_articles where status <> 'published'), 'a customer does not see drafts');
select pg_temp.ok((select count(*) from public.fikir_settings) = 0, 'a customer does not read Fikir settings');
select pg_temp.throws($$insert into public.kb_articles (app, slug, title_en, body_en) values ('customer', 'hack', 'Hack', 'Hacked article body')$$, '%row-level security%', 'a customer cannot add articles');
select pg_temp.throws($$insert into public.fikir_conversations (user_id, app) values ('cccccccc-0000-0000-0000-000000000001', 'customer')$$, '%permission denied%', 'a customer cannot write chats directly');
reset role;

-- a courier: courier + customer articles, not shop articles
update public.profiles set role_id = (select id from public.admin_roles where key = 'courier') where id = :staff;
select pg_temp.login(:staff);
select pg_temp.ok((select count(*) from public.kb_articles where app = 'courier') >= 5, 'a courier reads the courier knowledge base');
select pg_temp.ok(not exists (select 1 from public.kb_articles where status <> 'published'), 'a courier does not see drafts');
reset role;

-- a shop user: shop articles, not courier articles
update public.profiles set role_id = (select id from public.admin_roles where key = 'partner') where id = :staff;
select pg_temp.login(:staff);
select pg_temp.ok((select count(*) from public.kb_articles where app = 'shop') >= 5, 'a shop user reads the shop knowledge base');
select pg_temp.ok(not exists (select 1 from public.kb_articles where status <> 'published'), 'a shop user does not see drafts');
reset role;

-- staff without the permission: nothing extra
select pg_temp.login(:staff2);
select pg_temp.ok((select count(*) from public.kb_articles where status <> 'published') = 0, 'staff without Knowledge base do not see drafts');
update public.fikir_settings set name = 'Bot';
reset role;
select pg_temp.ok((select name from public.fikir_settings) = 'Fiki', 'staff without Knowledge base cannot rename Fiki');

-- Knowledge base articles (kb.manage) given to a staff member: articles only (0132)
insert into public.profile_permissions (profile_id, permission_key) values (:staff2, 'kb.manage') on conflict do nothing;
select pg_temp.login(:staff2);
select pg_temp.ok((select count(*) from public.kb_articles where status <> 'published') = 2, 'Knowledge base: sees drafts and archived articles');
insert into public.kb_articles (app, slug, title_en, body_en, status) values ('shop', 'new-guide', 'New guide', 'How to do something new.', 'published');
update public.fikir_settings set welcome_en = 'Hello from Fikir';
select pg_temp.throws($$insert into public.fikir_synonyms (app, term, synonyms) values ('shop', 'parcel', array['package'])$$, '%row-level security%', 'articles only: no synonyms');
select pg_temp.throws($$select public.admin_fikir_activity('customer')$$, '%forbidden%', 'articles only: no Fikir statistics');
reset role;
select pg_temp.ok((select welcome_en from public.fikir_settings) <> 'Hello from Fikir', 'articles only: cannot change Fikir settings');

-- Fikir settings (fikir.settings) and synonyms / intents (fikir.rules)
insert into public.profile_permissions (profile_id, permission_key) values (:staff2, 'fikir.settings'), (:staff2, 'fikir.rules') on conflict do nothing;
select pg_temp.login(:staff2);
update public.fikir_settings set welcome_en = 'Hello from Fikir';
insert into public.fikir_synonyms (app, term, synonyms) values ('shop', 'parcel', array['package']);
insert into public.fikir_intents (app, name, phrases, reply_en) values ('shop', 'Opening hours', array['opening hours'], 'See Shop settings.');
select pg_temp.ok((select welcome_en from public.fikir_settings) = 'Hello from Fikir', 'Fikir settings: changes Fikir settings');
select pg_temp.throws($$insert into public.fikir_synonyms (app, term, synonyms) values ('shop', 'PARCEL', array['box'])$$, '%fikir_synonyms_term_key%', 'one synonym entry per word and app');
select pg_temp.throws($$update public.fikir_settings set min_score = 2$$, '%fikir_settings_min_score_check%', 'thresholds stay between 0 and 1');
select pg_temp.throws($$insert into public.kb_articles (app, slug, title_en, body_en) values ('shop', 'new-guide', 'Again', 'Same address twice.')$$, '%kb_articles_app_slug_key%', 'one address per article and app');
select pg_temp.ok((select count(*) from public.fikir_messages) = 0, 'Knowledge base and Fikir settings do not read chats');
reset role;

-- chats: only the server writes them; only Fikir: read chats sees them
insert into auth.users (id, email) values ('dddddddd-0000-0000-0000-000000000029', 'fikir-user@test.local');
insert into public.fikir_conversations (id, user_id, app) values ('f1000000-0000-0000-0000-000000000001', 'dddddddd-0000-0000-0000-000000000029', 'customer');
insert into public.fikir_messages (conversation_id, role, body) values ('f1000000-0000-0000-0000-000000000001', 'user', 'How do I pay?');
select pg_temp.login(:customer);
select pg_temp.ok((select count(*) from public.fikir_messages) = 0, 'a customer does not read chats through the database');
reset role;
-- statistics (fikir.insights): counts and questions through admin_fikir_activity, never the chats themselves
insert into public.profile_permissions (profile_id, permission_key) values (:staff2, 'fikir.insights') on conflict do nothing;
select pg_temp.login(:staff2);
select pg_temp.ok(jsonb_array_length(public.admin_fikir_activity('customer') -> 'messages') = 1, 'Fikir statistics: sees the question');
select pg_temp.ok(not (public.admin_fikir_activity('customer') -> 'messages' -> 0 ? 'user_id'), 'Fikir statistics: not who asked');
select pg_temp.ok((select count(*) from public.fikir_messages) = 0 and (select count(*) from public.fikir_conversations) = 0, 'Fikir statistics alone does not read chats');
select pg_temp.throws($$select public.admin_fikir_activity('admin')$$, '%invalid_request%', 'statistics: known apps only');
reset role;
insert into public.profile_permissions (profile_id, permission_key) values (:staff2, 'fikir.conversations') on conflict do nothing;
select pg_temp.login(:staff2);
select pg_temp.ok((select count(*) from public.fikir_messages) = 1, 'Fikir: read chats sees the chat');
select pg_temp.throws($$delete from public.fikir_messages$$, '%permission denied%', 'chats cannot be changed through the database');
reset role;
delete from auth.users where id = 'dddddddd-0000-0000-0000-000000000029';
select pg_temp.ok(not exists (select 1 from public.fikir_conversations where id = 'f1000000-0000-0000-0000-000000000001'), 'a deleted user''s chats are deleted');

-- 0134: renamed to Fiki (descriptions too); internal keys unchanged.
select pg_temp.ok(not exists (select 1 from public.admin_permissions where description like '%Fikir%')
                  and exists (select 1 from public.admin_permissions where key = 'fikir.settings' and description like 'Fiki:%'), 'permission descriptions say Fiki');

rollback;
