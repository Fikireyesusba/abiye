-- 0135: Advertisements on the home page (the right side of the top banner that visitors see).
--   * public.site_ads: one row per ad — a picture (JPG/PNG/WebP), an animated GIF or a video (MP4/WebM, with sound).
--     Visitors see only active ads inside their start/end dates, in sort order.
--   * Storage bucket site-ads (public, up to 50 MB per file): files under ads/<uuid>.<ext>.
--   * Permission ads.manage: add, change and remove ads (the Super Admin has it; give it to others in Permissions).
-- Re-runnable.

insert into public.admin_permissions (key, description) values
  ('ads.manage', 'Advertisements: add, change and remove the ads on the home page (pictures, GIFs, videos)')
on conflict (key) do update set description = excluded.description;
insert into public.role_permissions (role_id, permission_key)
select r.id, 'ads.manage' from public.admin_roles r where r.key = 'super_admin'
on conflict do nothing;

create table if not exists public.site_ads (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null check (kind in ('image', 'gif', 'video')),
  media_path  text not null unique check (media_path ~ '^ads/[0-9a-f-]{36}\.(jpg|png|webp|gif|mp4|webm)$'),
  title       text not null check (char_length(btrim(title)) between 2 and 120),
  -- A page on this website (/…) or another website (https://…).
  link_href   text check (link_href is null or link_href ~ '^(/[A-Za-z0-9/_?=&.%-]*|https://[A-Za-z0-9.-]+\.[A-Za-z]{2,}(/[A-Za-z0-9/_?=&.%+~#-]*)?)$'),
  sort_order  integer not null default 0 check (sort_order between 0 and 1000),
  is_active   boolean not null default true,
  starts_at   timestamptz,
  ends_at     timestamptz,
  created_by  uuid default auth.uid() references auth.users(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint site_ads_dates check (ends_at is null or starts_at is null or ends_at > starts_at),
  -- The kind matches the file: videos are .mp4/.webm, GIFs .gif, pictures the rest.
  constraint site_ads_kind_file check (
    (kind = 'video') = (media_path ~ '\.(mp4|webm)$') and (kind = 'gif') = (media_path ~ '\.gif$'))
);
create index if not exists site_ads_order_idx on public.site_ads (sort_order, created_at);

drop trigger if exists site_ads_updated_at on public.site_ads;
create trigger site_ads_updated_at before update on public.site_ads
  for each row execute function private.set_updated_at();

alter table public.site_ads enable row level security;
revoke all on public.site_ads from anon, authenticated;
grant select on public.site_ads to anon, authenticated;
grant insert, update, delete on public.site_ads to authenticated;

drop policy if exists site_ads_public_read on public.site_ads;
create policy site_ads_public_read on public.site_ads for select to anon, authenticated
  using (is_active and (starts_at is null or starts_at <= now()) and (ends_at is null or ends_at > now()));
drop policy if exists site_ads_manage on public.site_ads;
create policy site_ads_manage on public.site_ads for all to authenticated
  using ((select private.has_permission('ads.manage')))
  with check ((select private.has_permission('ads.manage')));

-- ---- Storage: public reads through the CDN URL; uploads and deletes with ads.manage, only under ads/.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('site-ads', 'site-ads', true, 52428800, array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/webm'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "site ads: admin write" on storage.objects;
create policy "site ads: admin write" on storage.objects for insert to authenticated
  with check (bucket_id = 'site-ads' and name like 'ads/%' and (select private.has_permission('ads.manage')));
-- Deleting a file also needs to see it (select).
drop policy if exists "site ads: admin read" on storage.objects;
create policy "site ads: admin read" on storage.objects for select to authenticated
  using (bucket_id = 'site-ads' and (select private.has_permission('ads.manage')));
drop policy if exists "site ads: admin delete" on storage.objects;
create policy "site ads: admin delete" on storage.objects for delete to authenticated
  using (bucket_id = 'site-ads' and (select private.has_permission('ads.manage')));
