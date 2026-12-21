-- 0162: Home page hero background video (Admin → Settings → Homepage). The public site-assets bucket also takes short
-- MP4 / WebM videos (up to 30 MB). Pictures stay limited to 5 MB by the website's own check; the website checks each
-- file's real content before it is used (a wrong file is deleted again). Upload still needs settings.manage.
update storage.buckets
   set file_size_limit = 31457280,
       allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml', 'video/mp4', 'video/webm']
 where id = 'site-assets';
