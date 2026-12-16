-- 0128: departments managed in the admin (Categories → Departments).
\ir _helpers.sql

select pg_temp.ok((select string_agg(key, ',' order by sort_order) from public.departments) = 'cosmetics,electronics,printing', 'the old fixed departments are rows now');
select pg_temp.ok(to_regtype('public.department') is null, 'the old enum type is gone');
select pg_temp.ok((select data_type from information_schema.columns where table_schema = 'public' and table_name = 'categories' and column_name = 'department') = 'text', 'categories.department is text');

-- staff without Categories: manage cannot add departments
select pg_temp.login(:staff);
select pg_temp.throws($$insert into public.departments (key, name_en, name_am) values ('fashion', 'Fashion', 'ፋሽን')$$, '%row-level security%', 'staff without Categories: manage cannot add a department');
reset role;

select pg_temp.login(:manager);
insert into public.departments (key, name_en, name_am, description_en, sort_order) values ('fashion', 'Fashion', 'ፋሽን', 'Clothes and shoes', 30);
select pg_temp.ok(exists (select 1 from public.departments where key = 'fashion' and is_visible and sells_products), 'manager adds the Fashion department');
select pg_temp.throws($$insert into public.departments (key, name_en, name_am) values ('cart', 'Cart', 'Cart')$$, '%departments_key_free%', 'a department cannot take the address of a shop page (/cart)');
select pg_temp.throws($$insert into public.departments (key, name_en, name_am) values ('Bad Key', 'X', 'X')$$, '%departments_key_check%', 'web address: lower-case letters, numbers and dashes');
select pg_temp.throws($$insert into public.departments (key, name_en, name_am, sells_products) values ('service-x', 'X', 'X', false)$$, '%row-level security%', 'only product departments can be added');
select pg_temp.throws($$update public.departments set key = 'style' where key = 'fashion'$$, 'invalid_request%', 'the web address cannot be changed');
update public.departments set name_en = 'Fashion & shoes', name_am = 'ፋሽን እና ጫማ' where key = 'fashion';
select pg_temp.ok((select name_en from public.departments where key = 'fashion') = 'Fashion & shoes', 'names can be changed');
insert into public.categories (department, slug, name_en, name_am) values ('fashion', 'fashion-top', 'Fashion', 'ፋሽን');
insert into public.categories (parent_id, department, slug, name_en, name_am) select id, 'fashion', 'dresses', 'Dresses', 'ቀሚሶች' from public.categories where slug = 'fashion-top';
select pg_temp.ok((select count(*) from public.categories where department = 'fashion') = 2, 'categories go under the new department');
select pg_temp.throws($$insert into public.categories (department, slug, name_en, name_am) values ('nope', 'nope', 'X', 'X')$$, '%categories_department_fkey%', 'a category needs an existing department');
select pg_temp.throws($$delete from public.departments where key = 'fashion'$$, '%categories_department_fkey%', 'a department with categories cannot be deleted');
delete from public.departments where key = 'printing';
reset role;
select pg_temp.ok(exists (select 1 from public.departments where key = 'printing'), 'the printing service department cannot be deleted');

-- hidden department: its categories (and so its products) disappear from the shop
set role anon;
select pg_temp.ok((select count(*) from public.categories where department = 'fashion') = 2, 'visible department: customers see its categories');
reset role;
select pg_temp.login(:manager);
update public.departments set is_visible = false where key = 'fashion';
update public.departments set is_visible = false where key = 'cosmetics';
reset role;
set role anon;
select pg_temp.ok((select count(*) from public.categories where department = 'fashion') = 0, 'hidden department: its categories are hidden');
select pg_temp.ok(not exists (select 1 from public.products p join public.categories c on c.id = p.category_id where p.id = :perfume), 'hidden department: its products are hidden');
select pg_temp.ok((select count(*) from public.departments where key = 'fashion') = 1, 'departments are readable (the shop filters hidden ones)');
reset role;
select pg_temp.login(:manager);
select pg_temp.ok((select count(*) from public.categories where department = 'fashion') = 2, 'staff still see the hidden department''s categories');
delete from public.categories where department = 'fashion' and parent_id is not null;
delete from public.categories where department = 'fashion';
delete from public.departments where key = 'fashion';
select pg_temp.ok(not exists (select 1 from public.departments where key = 'fashion'), 'an empty department can be deleted');
reset role;

rollback;
