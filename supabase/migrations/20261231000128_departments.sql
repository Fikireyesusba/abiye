-- 0128: departments are managed in the admin (Categories → Departments) instead of being fixed in the code.
--   * public.departments: key (the web address, e.g. /cosmetics; fixed once created), English/Amharic name and short
--     text, order, visible in the shop. Cosmetics, Electronics and Printing are created from the old fixed list.
--   * categories.department becomes text with a foreign key to departments (a department with categories cannot be
--     deleted). The old enum type public.department is dropped.
--   * A hidden department hides its categories, and with them its products, from the shop.
-- Re-runnable.

create table if not exists public.departments (
  key            text primary key check (key ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(key) between 2 and 40),
  name_en        text not null check (char_length(name_en) between 1 and 60),
  name_am        text not null check (char_length(name_am) between 1 and 60),
  description_en text not null default '' check (char_length(description_en) <= 300),
  description_am text not null default '' check (char_length(description_am) <= 300),
  sort_order     integer not null default 0 check (sort_order between 0 and 1000),
  is_visible     boolean not null default true,
  sells_products boolean not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  -- The key is a page address on the shop: it must not take the address of an existing page.
  constraint departments_key_free check (key in ('cosmetics', 'electronics', 'printing') or key not in (
    'about', 'account', 'admin', 'api', 'app-icon', 'auth', 'business', 'cart', 'categories', 'checkout', 'contact',
    'courier', 'departments', 'favicon', 'help', 'icon', 'login', 'manifest', 'offline', 'order-success', 'privacy',
    'products', 'robots', 'search', 'sellers', 'shop', 'sitemap', 'support', 'sw', 'terms', 'track-order'))
);
drop trigger if exists departments_updated_at on public.departments;
create trigger departments_updated_at before update on public.departments
  for each row execute function private.set_updated_at();

insert into public.departments (key, name_en, name_am, description_en, description_am, sort_order, sells_products) values
  ('cosmetics', 'Cosmetics', 'የውበት ምርቶች', 'Perfumes, skincare, makeup and haircare from trusted brands.', 'ሽቶዎች፣ የቆዳ እንክብካቤ፣ ሜካፕ እና የፀጉር እንክብካቤ ከታማኝ ብራንዶች።', 10, true),
  ('electronics', 'Electronics', 'ኤሌክትሮኒክስ', 'Phones, chargers, earphones, power banks and accessories.', 'ስልኮች፣ ቻርጀሮች፣ የጆሮ ማዳመጫዎች፣ ፓወር ባንኮች እና መለዋወጫዎች።', 20, true),
  ('printing', 'Printing', 'ህትመት', '', '', 900, false)
on conflict (key) do nothing;

alter table public.departments enable row level security;
revoke all on public.departments from anon, authenticated;
grant select on public.departments to anon, authenticated;
grant insert, update, delete on public.departments to authenticated;
drop policy if exists departments_public_read on public.departments;
create policy departments_public_read on public.departments for select to anon, authenticated using (true);
drop policy if exists departments_admin_insert on public.departments;
create policy departments_admin_insert on public.departments for insert to authenticated
  with check ((select private.has_permission('categories.manage')) and sells_products);
drop policy if exists departments_admin_update on public.departments;
create policy departments_admin_update on public.departments for update to authenticated
  using ((select private.has_permission('categories.manage')))
  with check ((select private.has_permission('categories.manage')));
drop policy if exists departments_admin_delete on public.departments;
create policy departments_admin_delete on public.departments for delete to authenticated
  using ((select private.has_permission('categories.manage')) and sells_products);

-- The key and the kind (product department or the printing service) never change after creation.
create or replace function private.departments_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.key <> old.key or new.sells_products <> old.sells_products then
    perform private.app_error('invalid_request', 'department_key');
  end if;
  return new;
end;
$$;
drop trigger if exists departments_guard on public.departments;
create trigger departments_guard before update on public.departments
  for each row execute function private.departments_guard();

-- categories.department: enum → text with a foreign key.
do $$
begin
  if (select atttypid from pg_attribute where attrelid = 'public.categories'::regclass and attname = 'department') = to_regtype('public.department') then
    alter table public.categories alter column department type text using department::text;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'categories_department_fkey') then
    alter table public.categories add constraint categories_department_fkey
      foreign key (department) references public.departments (key) on update restrict on delete restrict;
  end if;
end;
$$;
drop type if exists public.department;

-- Departments that are visible in the shop (used by the public read rule of categories).
create or replace function private.department_visible(p_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select is_visible from public.departments where key = p_key), false)
$$;
revoke all on function private.department_visible(text) from public;
grant execute on function private.department_visible(text) to anon, authenticated, service_role;

drop policy if exists categories_public_read on public.categories;
create policy categories_public_read on public.categories for select to anon, authenticated
  using (is_active and private.department_visible(department));
