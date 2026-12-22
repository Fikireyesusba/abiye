-- 0173: Terms drafts — only the Super Admin saves / reads / discards a draft; publishing clears it; nobody reads the table directly.
\ir _helpers.sql

select pg_temp.ok((select relrowsecurity from pg_class where oid = 'public.app_terms_drafts'::regclass), 'app_terms_drafts has RLS');

select pg_temp.login(:super);
select public.admin_save_terms_draft('courier', 'Courier terms', '', 'Draft text for couriers, not published yet.', '');
select pg_temp.ok((select body_en from public.admin_terms_draft('courier')) = 'Draft text for couriers, not published yet.', 'Super Admin saves and reads a draft');
select public.admin_save_terms_draft('courier', 'Courier terms', '', 'Edited draft text for couriers.', 'አማርኛ');
select pg_temp.ok((select body_en || '|' || body_am from public.admin_terms_draft('courier')) = 'Edited draft text for couriers.|አማርኛ', 'saving again edits the same draft');
select pg_temp.ok((select count(*) from public.app_terms where app = 'courier' and body_en like 'Edited draft%') = 0, 'a draft is not a published version');
select public.admin_discard_terms_draft('courier');
select pg_temp.ok((select count(*) from public.admin_terms_draft('courier')) = 0, 'Discard removes the draft');
select public.admin_save_terms_draft('shop', '', '', 'Shop draft that will be published now.', '');
select public.admin_publish_terms('shop', 'Shop terms', '', 'Shop draft that will be published now.', '', true);
select pg_temp.ok((select count(*) from public.admin_terms_draft('shop')) = 0, 'publishing clears the draft');
select pg_temp.throws($$select public.admin_save_terms_draft('nope', '', '', 'x', '')$$, '%invalid_request%', 'unknown app refused');
reset role;

select pg_temp.login(:manager);
select pg_temp.throws($$select public.admin_save_terms_draft('customer', '', '', 'Manager draft text', '')$$, '%forbidden%', 'not Super Admin: cannot save a draft');
select pg_temp.throws($$select * from public.admin_terms_draft('customer')$$, '%forbidden%', 'not Super Admin: cannot read a draft');
select pg_temp.throws($$select * from public.app_terms_drafts$$, 'permission denied%', 'no direct reading of the table');
reset role;

set role anon;
select pg_temp.throws($$select public.admin_save_terms_draft('customer', '', '', 'Visitor draft', '')$$, 'permission denied%', 'visitors cannot call it');
reset role;
