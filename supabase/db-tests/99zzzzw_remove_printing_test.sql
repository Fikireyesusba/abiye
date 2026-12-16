-- 0130: the printing service is removed from the database.
\ir _helpers.sql

select pg_temp.ok(to_regclass('public.printing_jobs') is null and to_regclass('public.printing_files') is null
                  and to_regclass('public.printing_job_history') is null and to_regclass('public.printing_price_rules') is null
                  and to_regclass('public.print_job_number_seq') is null, 'printing tables and the job number sequence are gone');
select pg_temp.ok(to_regtype('public.print_job_status') is null and to_regtype('public.print_color_mode') is null and to_regtype('public.print_sides') is null,
                  'printing types are gone');
select pg_temp.ok(not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                              where n.nspname in ('public', 'private') and (p.proname ilike '%print%' or p.prosrc ilike '%printing%' or p.prosrc ilike '%print_job%')),
                  'no function mentions printing');
select pg_temp.ok((select array_agg(e.enumlabel::text) from pg_enum e where e.enumtypid = 'public.order_item_type'::regtype) = array['product'],
                  'order items are products only');
select pg_temp.ok(not exists (select 1 from information_schema.columns where table_schema = 'public' and column_name ilike '%print%'), 'no printing columns');
select pg_temp.ok(not exists (select 1 from public.admin_permissions where key like 'printing.%'), 'printing permissions removed');
select pg_temp.ok(not exists (select 1 from public.departments where key = 'printing') and not exists (select 1 from public.categories where department = 'printing'),
                  'printing department and its categories removed');
select pg_temp.ok(not exists (select 1 from public.website_settings where key = 'printing')
                  and not (select value ? 'printing' from public.website_settings where key = 'services'), 'printing settings and switch removed');
select pg_temp.ok(not exists (select 1 from public.kb_articles where slug = 'printing'), 'printing help article removed');
select pg_temp.ok(not exists (select 1 from private.ticket_priority_rules where category = 'printing'), 'no printing ticket priority rules');
select pg_temp.ok(not exists (select 1 from public.admin_roles where description ~* 'print') and not exists (select 1 from public.staff_teams where description ~* 'print'),
                  'role and team descriptions no longer mention printing');

-- a printing line is refused; a support ticket cannot use the printing topic
set role service_role;
select pg_temp.throws(format($$select public.create_order_for_user(%L, %L)$$, :customer, pg_temp.order_payload('dd130000-0000-0000-0000-000000000001',
  jsonb_build_array(jsonb_build_object('type', 'printing', 'printing_job_id', gen_random_uuid())))), '%', 'an order with a printing line is refused');
reset role;
select pg_temp.login(:customer);
select pg_temp.throws($$select public.customer_create_ticket('printing', '', 'Print', 'Please print my file')$$, '%', 'no printing ticket topic');
reset role;
