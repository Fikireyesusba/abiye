-- 0171: News for website visitors (Admin → News, permission news.manage).
--   * public.news_posts: title, short summary and full text (English, Amharic optional), a cover picture, an optional
--     uploaded video and / or YouTube link, and up to 12 more photos. Visitors see published posts whose publish time
--     has come (a later time = scheduled); pinned posts first, then the newest.
--   * Storage bucket site-news (public, up to 50 MB per file): files under news/<uuid>.<ext>.
--   * Permission news.manage (the Super Admin has it; give it to others in Permissions).
-- Re-runnable.

insert into public.admin_permissions (key, description) values
  ('news.manage', 'News: write, publish, pin and delete news posts on the website (text, pictures, videos)')
on conflict (key) do update set description = excluded.description;
insert into public.role_permissions (role_id, permission_key)
select r.id, 'news.manage' from public.admin_roles r where r.key = 'super_admin'
on conflict do nothing;

create table if not exists public.news_posts (
  id           uuid primary key default gen_random_uuid(),
  slug         text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 3 and 100),
  title_en     text not null check (char_length(btrim(title_en)) between 3 and 160),
  title_am     text check (title_am is null or char_length(btrim(title_am)) between 3 and 160),
  summary_en   text not null check (char_length(btrim(summary_en)) between 10 and 300),
  summary_am   text check (summary_am is null or char_length(btrim(summary_am)) between 10 and 300),
  body_en      text not null check (char_length(btrim(body_en)) between 20 and 20000),
  body_am      text check (body_am is null or char_length(btrim(body_am)) between 20 and 20000),
  cover_path   text not null check (cover_path ~ '^news/[0-9a-f-]{36}\.(jpg|png|webp)$'),
  video_path   text check (video_path is null or video_path ~ '^news/[0-9a-f-]{36}\.(mp4|webm)$'),
  -- A YouTube video (shown with youtube-nocookie.com): watch?v=…, youtu.be/… or shorts/… addresses only.
  video_url    text check (video_url is null or video_url ~ '^https://(www\.|m\.)?(youtube\.com/(watch\?v=|shorts/)|youtu\.be/)[A-Za-z0-9_-]{11}([?&][A-Za-z0-9_=&.-]*)?$'),
  gallery      text[] not null default '{}' check (
                 cardinality(gallery) <= 12
                 and array_to_string(gallery, ',') ~ '^(news/[0-9a-f-]{36}\.(jpg|png|webp)(,news/[0-9a-f-]{36}\.(jpg|png|webp))*)?$'),
  is_published boolean not null default false,
  published_at timestamptz not null default now(),
  is_pinned    boolean not null default false,
  created_by   uuid default auth.uid() references auth.users(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists news_posts_list_idx on public.news_posts (is_pinned desc, published_at desc) where is_published;

drop trigger if exists news_posts_updated_at on public.news_posts;
create trigger news_posts_updated_at before update on public.news_posts
  for each row execute function private.set_updated_at();

alter table public.news_posts enable row level security;
revoke all on public.news_posts from anon, authenticated;
grant select on public.news_posts to anon, authenticated;
grant insert, update, delete on public.news_posts to authenticated;

drop policy if exists news_posts_public_read on public.news_posts;
create policy news_posts_public_read on public.news_posts for select to anon, authenticated
  using (is_published and published_at <= now());
drop policy if exists news_posts_manage on public.news_posts;
create policy news_posts_manage on public.news_posts for all to authenticated
  using ((select private.has_permission('news.manage')))
  with check ((select private.has_permission('news.manage')));

-- ---- Storage: public reads through the CDN URL; uploads and deletes with news.manage, only under news/.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('site-news', 'site-news', true, 52428800, array['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "site news: admin write" on storage.objects;
create policy "site news: admin write" on storage.objects for insert to authenticated
  with check (bucket_id = 'site-news' and name like 'news/%' and (select private.has_permission('news.manage')));
-- Deleting a file also needs to see it (select).
drop policy if exists "site news: admin read" on storage.objects;
create policy "site news: admin read" on storage.objects for select to authenticated
  using (bucket_id = 'site-news' and (select private.has_permission('news.manage')));
drop policy if exists "site news: admin delete" on storage.objects;
create policy "site news: admin delete" on storage.objects for delete to authenticated
  using (bucket_id = 'site-news' and (select private.has_permission('news.manage')));
