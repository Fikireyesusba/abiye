-- 0172: Careers for website visitors (Admin → Careers, permission careers.manage; the Super Admin has it).
--   * public.job_posts: one job opening — title, department, location, job type, description, "About us",
--     how to apply (an email address or an application link; empty = the shop's contact email), an optional closing day.
--     Visitors see published jobs whose publish time has come and whose closing day has not passed.
--   * public.careers_page: the Careers page's heading, intro and background (a picture or a looping video).
--   * Storage bucket site-careers (public, up to 50 MB per file): files under careers/<uuid>.<ext>.
-- Re-runnable.

insert into public.admin_permissions (key, description) values
  ('careers.manage', 'Careers: write, publish and delete job openings and design the Careers page (background picture or video)')
on conflict (key) do update set description = excluded.description;
insert into public.role_permissions (role_id, permission_key)
select r.id, 'careers.manage' from public.admin_roles r where r.key = 'super_admin'
on conflict do nothing;

create table if not exists public.job_posts (
  id              uuid primary key default gen_random_uuid(),
  slug            text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 3 and 100),
  title           text not null check (char_length(btrim(title)) between 3 and 120),
  department      text not null check (char_length(btrim(department)) between 2 and 60),
  location        text not null check (char_length(btrim(location)) between 2 and 80),
  employment_type text not null default 'full_time' check (employment_type in ('full_time', 'part_time', 'contract', 'internship')),
  description     text not null check (char_length(btrim(description)) between 20 and 20000),
  about_us        text check (about_us is null or char_length(btrim(about_us)) between 10 and 5000),
  apply_email     text check (apply_email is null or (char_length(apply_email) <= 254 and apply_email ~ '^[^@\s<>"]+@[^@\s<>"]+\.[A-Za-z]{2,}$')),
  apply_url       text check (apply_url is null or (char_length(apply_url) <= 500 and apply_url ~ '^https://[^\s<>"]+$')),
  closes_on       date,
  is_published    boolean not null default false,
  published_at    timestamptz not null default now(),
  created_by      uuid default auth.uid() references auth.users(id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists job_posts_list_idx on public.job_posts (published_at desc) where is_published;

drop trigger if exists job_posts_updated_at on public.job_posts;
create trigger job_posts_updated_at before update on public.job_posts
  for each row execute function private.set_updated_at();

alter table public.job_posts enable row level security;
revoke all on public.job_posts from anon, authenticated;
grant select on public.job_posts to anon, authenticated;
grant insert, update, delete on public.job_posts to authenticated;

drop policy if exists job_posts_public_read on public.job_posts;
create policy job_posts_public_read on public.job_posts for select to anon, authenticated
  using (is_published and published_at <= now()
         and (closes_on is null or closes_on >= (now() at time zone 'Europe/Warsaw')::date));
drop policy if exists job_posts_manage on public.job_posts;
create policy job_posts_manage on public.job_posts for all to authenticated
  using ((select private.has_permission('careers.manage')))
  with check ((select private.has_permission('careers.manage')));

-- ---- The Careers page (one row).
create table if not exists public.careers_page (
  id          boolean primary key default true check (id),
  heading     text not null default 'Join our team' check (char_length(btrim(heading)) between 3 and 80),
  intro       text check (intro is null or char_length(btrim(intro)) between 10 and 400),
  hero_path   text check (hero_path is null or hero_path ~ '^careers/[0-9a-f-]{36}\.(jpg|png|webp|mp4|webm)$'),
  hero_poster text check (hero_poster is null or hero_poster ~ '^careers/[0-9a-f-]{36}\.(jpg|png|webp)$'),
  updated_at  timestamptz not null default now()
);
insert into public.careers_page (id, intro) values
  (true, 'Help us bring great products to every door in Addis Ababa. Find a role that fits you.')
on conflict (id) do nothing;

drop trigger if exists careers_page_updated_at on public.careers_page;
create trigger careers_page_updated_at before update on public.careers_page
  for each row execute function private.set_updated_at();

alter table public.careers_page enable row level security;
revoke all on public.careers_page from anon, authenticated;
grant select on public.careers_page to anon, authenticated;
grant update on public.careers_page to authenticated;

drop policy if exists careers_page_public_read on public.careers_page;
create policy careers_page_public_read on public.careers_page for select to anon, authenticated using (true);
drop policy if exists careers_page_manage on public.careers_page;
create policy careers_page_manage on public.careers_page for update to authenticated
  using ((select private.has_permission('careers.manage')))
  with check ((select private.has_permission('careers.manage')));

-- ---- Storage: public reads through the CDN URL; uploads and deletes with careers.manage, only under careers/.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('site-careers', 'site-careers', true, 52428800, array['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "site careers: admin write" on storage.objects;
create policy "site careers: admin write" on storage.objects for insert to authenticated
  with check (bucket_id = 'site-careers' and name like 'careers/%' and (select private.has_permission('careers.manage')));
-- Deleting a file also needs to see it (select).
drop policy if exists "site careers: admin read" on storage.objects;
create policy "site careers: admin read" on storage.objects for select to authenticated
  using (bucket_id = 'site-careers' and (select private.has_permission('careers.manage')));
drop policy if exists "site careers: admin delete" on storage.objects;
create policy "site careers: admin delete" on storage.objects for delete to authenticated
  using (bucket_id = 'site-careers' and (select private.has_permission('careers.manage')));
