-- 0171: News — only news.manage writes; visitors read only published posts whose time has come.
\ir _helpers.sql

select pg_temp.ok((select relrowsecurity from pg_class where oid = 'public.news_posts'::regclass), 'news_posts has RLS');
select pg_temp.ok(exists (select 1 from public.role_permissions rp join public.admin_roles r on r.id = rp.role_id
                           where r.key = 'super_admin' and rp.permission_key = 'news.manage'), 'Super Admin has news.manage');
select pg_temp.ok((select public and file_size_limit = 52428800 and 'video/mp4' = any(allowed_mime_types) and not ('image/gif' = any(allowed_mime_types))
                     from storage.buckets where id = 'site-news'), 'public site-news bucket: 50 MB, pictures and MP4 / WebM');

select pg_temp.login(:super);
insert into public.news_posts (slug, title_en, summary_en, body_en, cover_path, video_path, video_url, gallery, is_published, is_pinned, published_at) values
  ('grand-opening-a1b2c3', 'Grand opening', 'We open our new shop in Bole.', 'Come and visit our new shop in Bole this weekend.',
   'news/11111111-1111-1111-1111-111111111111.jpg', 'news/22222222-2222-2222-2222-222222222222.mp4', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
   array['news/33333333-3333-3333-3333-333333333333.png', 'news/44444444-4444-4444-4444-444444444444.webp'], true, true, now() - interval '1 hour'),
  ('older-news-d4e5f6', 'Older news', 'Something that happened before.', 'A longer story about something that happened before.',
   'news/55555555-5555-5555-5555-555555555555.webp', null, null, '{}', true, false, now() - interval '2 days'),
  ('draft-post-a7b8c9', 'Draft post', 'Not ready to publish yet.', 'This post is still being written by the team.',
   'news/66666666-6666-6666-6666-666666666666.jpg', null, null, '{}', false, false, now() - interval '1 hour'),
  ('scheduled-post-0a1b2c', 'Scheduled post', 'Goes live tomorrow morning.', 'This post is published tomorrow at nine in the morning.',
   'news/77777777-7777-7777-7777-777777777777.jpg', null, null, '{}', true, false, now() + interval '1 day');
select pg_temp.throws($$insert into public.news_posts (slug, title_en, summary_en, body_en, cover_path) values ('bad-path', 'Bad path', 'A bad cover path.', 'The cover path points outside news.', '../etc/passwd.jpg')$$,
  '%news_posts_cover_path_check%', 'cover: only news/<uuid>.jpg|png|webp');
select pg_temp.throws($$insert into public.news_posts (slug, title_en, summary_en, body_en, cover_path, video_url) values ('bad-video', 'Bad video', 'Not a YouTube link.', 'The video link points to another site.', 'news/88888888-8888-8888-8888-888888888888.jpg', 'https://evil.example.com/watch?v=dQw4w9WgXcQ')$$,
  '%news_posts_video_url_check%', 'video link: YouTube only');
select pg_temp.throws($$insert into public.news_posts (slug, title_en, summary_en, body_en, cover_path, gallery) values ('bad-gallery', 'Bad gallery', 'A photo outside news.', 'One of the photos points outside news.', 'news/99999999-9999-9999-9999-999999999999.jpg', array['news/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa.jpg', 'other/x.jpg'])$$,
  '%news_posts_gallery_check%', 'photos: only news/<uuid> pictures');
select pg_temp.throws($$insert into public.news_posts (slug, title_en, summary_en, body_en, cover_path) values ('Bad Slug!', 'Bad slug', 'The address is not valid.', 'The address has capitals and signs.', 'news/bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb.jpg')$$,
  '%news_posts_slug_check%', 'address: lower-case words joined by dashes');
select pg_temp.ok((select count(*) = 4 from public.news_posts), 'admin sees every post (drafts and scheduled too)');
reset role;

set role anon;
select pg_temp.ok((select array_agg(title_en order by is_pinned desc, published_at desc) = array['Grand opening', 'Older news'] from public.news_posts),
  'visitors see only published posts whose time has come (no draft, no scheduled)');
select pg_temp.throws($$insert into public.news_posts (slug, title_en, summary_en, body_en, cover_path) values ('anon-post', 'Anon post', 'Written by a visitor.', 'A visitor tries to write news.', 'news/cccccccc-cccc-cccc-cccc-cccccccccccc.jpg')$$,
  'permission denied%', 'visitors cannot write news (no grant)');
reset role;

-- Staff without news.manage: read like visitors, cannot change anything.
select pg_temp.login(:staff);
select pg_temp.ok((select count(*) = 2 from public.news_posts), 'staff without news.manage see only live posts');
update public.news_posts set title_en = 'Hacked' where slug = 'grand-opening-a1b2c3';
delete from public.news_posts where slug = 'older-news-d4e5f6';
select pg_temp.throws($$insert into public.news_posts (slug, title_en, summary_en, body_en, cover_path) values ('staff-post', 'Staff post', 'Written by staff.', 'Staff without the permission try.', 'news/dddddddd-dddd-dddd-dddd-dddddddddddd.jpg')$$,
  '%row-level security%', 'staff without news.manage cannot write news');
reset role;
select pg_temp.ok((select title_en from public.news_posts where slug = 'grand-opening-a1b2c3') = 'Grand opening'
                  and exists (select 1 from public.news_posts where slug = 'older-news-d4e5f6'), 'their changes did nothing');
rollback;
