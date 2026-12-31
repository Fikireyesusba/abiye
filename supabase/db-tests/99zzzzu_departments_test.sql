-- 0128: departments managed in the admin (Categories → Departments).
\ir _helpers.sql

select pg_temp.ok((select string_agg(key, ',' order by sort_order) from (select key, sort_order from public.departments order by sort_order limit 2) x) = 'cosmetics,electronics', 'the old fixed departments are rows now (printing removed in 0130)');
select pg_temp.ok(to_regtype('public.department') is null, 'the old enum type is gone');
select pg_temp.ok((select data_type from information_schema.columns where table_schema = 'public' and table_name = 'categories' and column_name = 'department') = 'text', 'categories.department is text');

-- staff without Categories: manage cannot add departments
select pg_temp.login(:staff);
select pg_temp.throws($$insert into public.departments (key, name_en, name_am) values ('garden', 'Garden', 'ፋሽን')$$, '%row-level security%', 'staff without Categories: manage cannot add a department');
reset role;

select pg_temp.login(:manager);
insert into public.departments (key, name_en, name_am, description_en, sort_order) values ('garden', 'Garden', 'ፋሽን', 'Plants and tools', 30);
select pg_temp.ok(exists (select 1 from public.departments where key = 'garden' and is_visible and sells_products), 'manager adds the Garden department');
select pg_temp.throws($$insert into public.departments (key, name_en, name_am) values ('cart', 'Cart', 'Cart')$$, '%departments_key_free%', 'a department cannot take the address of a shop page (/cart)');
select pg_temp.throws($$insert into public.departments (key, name_en, name_am) values ('Bad Key', 'X', 'X')$$, '%departments_key_check%', 'web address: lower-case letters, numbers and dashes');
select pg_temp.throws($$insert into public.departments (key, name_en, name_am, sells_products) values ('service-x', 'X', 'X', false)$$, '%row-level security%', 'only product departments can be added');
select pg_temp.throws($$update public.departments set key = 'style' where key = 'garden'$$, 'invalid_request%', 'the web address cannot be changed');
update public.departments set name_en = 'Garden & plants', name_am = 'ፋሽን እና ጫማ' where key = 'garden';
select pg_temp.ok((select name_en from public.departments where key = 'garden') = 'Garden & plants', 'names can be changed');
insert into public.categories (department, slug, name_en, name_am) values ('garden', 'garden-top', 'Garden', 'ፋሽን');
insert into public.categories (parent_id, department, slug, name_en, name_am) select id, 'garden', 'garden-tools', 'Garden tools', 'የአትክልት መሣሪያዎች' from public.categories where slug = 'garden-top';
select pg_temp.ok((select count(*) from public.categories where department = 'garden') = 2, 'categories go under the new department');
select pg_temp.throws($$insert into public.categories (department, slug, name_en, name_am) values ('nope', 'nope', 'X', 'X')$$, '%categories_department_fkey%', 'a category needs an existing department');
select pg_temp.throws($$delete from public.departments where key = 'garden'$$, '%categories_department_fkey%', 'a department with categories cannot be deleted');
reset role;

-- hidden department: its categories (and so its products) disappear from the shop
set role anon;
select pg_temp.ok((select count(*) from public.categories where department = 'garden') = 2, 'visible department: customers see its categories');
reset role;
select pg_temp.login(:manager);
update public.departments set is_visible = false where key = 'garden';
update public.departments set is_visible = false where key = 'cosmetics';
reset role;
set role anon;
select pg_temp.ok((select count(*) from public.categories where department = 'garden') = 0, 'hidden department: its categories are hidden');
select pg_temp.ok(not exists (select 1 from public.products p join public.categories c on c.id = p.category_id where p.id = :perfume), 'hidden department: its products are hidden');
select pg_temp.ok((select count(*) from public.departments where key = 'garden') = 1, 'departments are readable (the shop filters hidden ones)');
reset role;
select pg_temp.login(:manager);
select pg_temp.ok((select count(*) from public.categories where department = 'garden') = 2, 'staff still see the hidden department''s categories');
delete from public.categories where department = 'garden' and parent_id is not null;
delete from public.categories where department = 'garden';
delete from public.departments where key = 'garden';
select pg_temp.ok(not exists (select 1 from public.departments where key = 'garden'), 'an empty department can be deleted');
reset role;

rollback;
