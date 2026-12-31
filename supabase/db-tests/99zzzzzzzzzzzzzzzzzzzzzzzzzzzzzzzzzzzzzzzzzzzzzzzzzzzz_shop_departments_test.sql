-- 0199: the shop's departments and categories (8 new departments, hidden until switched on).
\ir _helpers.sql

select pg_temp.ok((select count(*) from public.departments where key in ('fashion', 'home-kitchen', 'groceries', 'baby-kids', 'health', 'sports', 'books-stationery', 'auto-moto') and not is_visible and sells_products) = 8,
  '8 new departments, hidden, selling products');
select pg_temp.ok((select bool_and(is_visible) from public.departments where key in ('cosmetics', 'electronics')), 'Cosmetics and Electronics stay visible');
select pg_temp.ok(not exists (select 1 from public.departments d where not exists (select 1 from public.categories c where c.department = d.key and c.parent_id is null)),
  'every department has a top category');
select pg_temp.ok((select count(*) from public.categories c join public.categories p on p.id = c.parent_id where c.department = 'fashion' and p.department = 'fashion') = 8
                  and (select count(*) from public.categories where department = 'groceries' and parent_id is not null) = 8, 'sub-categories sit under their department''s top category');
select pg_temp.ok((select count(*) from public.categories where slug in ('nail-care', 'bath-body', 'mens-grooming') and department = 'cosmetics') = 3
                  and (select count(*) from public.categories where slug in ('tablets', 'laptops-computers', 'tv-audio') and department = 'electronics') = 3, 'missing Cosmetics and Electronics categories added');
select pg_temp.ok(not exists (select 1 from public.categories where name_am is null or btrim(name_am) = '' or name_en = name_am and department in ('fashion', 'groceries')), 'English and Amharic names');
-- shoppers do not see hidden departments' categories
set role anon;
select pg_temp.ok(not exists (select 1 from public.categories where department = 'fashion'), 'hidden department: its categories are not shown to shoppers');
reset role;
rollback;
