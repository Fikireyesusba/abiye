-- 0135: home page advertisements (site_ads) — only ads.manage writes; visitors read only live ads.
\ir _helpers.sql

select pg_temp.ok((select relrowsecurity from pg_class where oid = 'public.site_ads'::regclass), 'site_ads has RLS');
select pg_temp.ok(exists (select 1 from public.role_permissions rp join public.admin_roles r on r.id = rp.role_id
                           where r.key = 'super_admin' and rp.permission_key = 'ads.manage'), 'Super Admin has ads.manage');
select pg_temp.ok((select public and file_size_limit = 52428800 and 'video/mp4' = any(allowed_mime_types) and 'image/gif' = any(allowed_mime_types)
                     from storage.buckets where id = 'site-ads'), 'public site-ads bucket: 50 MB, GIF and MP4 allowed');

select pg_temp.login(:super);
insert into public.site_ads (kind, media_path, title, link_href, sort_order)
values ('video', 'ads/11111111-1111-1111-1111-111111111111.mp4', 'Holiday video', '/shop', 1),
       ('gif', 'ads/22222222-2222-2222-2222-222222222222.gif', 'Moving ad', 'https://example.com/sale', 2),
       ('image', 'ads/33333333-3333-3333-3333-333333333333.jpg', 'Hidden ad', null, 3);
update public.site_ads set is_active = false where title = 'Hidden ad';
insert into public.site_ads (kind, media_path, title, starts_at)
values ('image', 'ads/44444444-4444-4444-4444-444444444444.png', 'Future ad', now() + interval '1 day');
select pg_temp.throws($$insert into public.site_ads (kind, media_path, title) values ('image', 'ads/55555555-5555-5555-5555-555555555555.mp4', 'Wrong kind')$$,
  '%site_ads_kind_file%', 'a video file cannot be a picture ad');
select pg_temp.throws($$insert into public.site_ads (kind, media_path, title) values ('image', '../etc/passwd.jpg', 'Bad path')$$,
  '%site_ads_media_path_check%', 'only ads/<uuid>.<ext> paths');
select pg_temp.throws($$insert into public.site_ads (kind, media_path, title, link_href) values ('image', 'ads/66666666-6666-6666-6666-666666666666.jpg', 'Bad link', 'javascript:alert(1)')$$,
  '%site_ads_link_href_check%', 'links: only /… or https://…');
select pg_temp.ok((select count(*) = 4 from public.site_ads), 'admin sees every ad');
reset role;

set role anon;
select pg_temp.ok((select array_agg(title order by sort_order) = array['Holiday video', 'Moving ad'] from public.site_ads), 'visitors see only live ads');
select pg_temp.throws($$insert into public.site_ads (kind, media_path, title) values ('image', 'ads/77777777-7777-7777-7777-777777777777.jpg', 'Anon ad')$$,
  'permission denied%', 'visitors cannot add ads (no grant)');
reset role;

-- Staff without ads.manage: read like visitors, cannot change anything.
select pg_temp.login(:staff);
select pg_temp.ok((select count(*) = 2 from public.site_ads), 'staff without ads.manage see only live ads');
update public.site_ads set title = 'Hacked' where title = 'Holiday video';
delete from public.site_ads where title = 'Moving ad';
select pg_temp.throws($$insert into public.site_ads (kind, media_path, title) values ('image', 'ads/88888888-8888-8888-8888-888888888888.jpg', 'Staff ad')$$,
  '%row-level security%', 'staff without ads.manage cannot add ads');
reset role;
select pg_temp.ok((select count(*) = 4 and bool_and(title <> 'Hacked') from public.site_ads), 'staff without ads.manage changed nothing');
select pg_temp.ok((select count(*) = 3 from pg_policies where tablename = 'objects' and policyname in ('site ads: admin write', 'site ads: admin read', 'site ads: admin delete')),
  'storage policies: upload, see and delete (ads.manage)');

delete from public.site_ads;
