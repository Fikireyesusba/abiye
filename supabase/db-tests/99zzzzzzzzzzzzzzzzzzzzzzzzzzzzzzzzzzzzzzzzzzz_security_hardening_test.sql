-- 0187: wrong-password locks are temporary (15 min → 1 h → 24 h); staff locks from All employees stay;
-- banner / ad links can't be "//other-site"; no SVG in site images.
\ir _helpers.sql
select lower(email) as cmail from auth.users where id = :customer \gset
select lower(email) as smail from auth.users where id = :staff2 \gset

-- ---- first lock: 15 minutes
select public.login_record_failure(:'cmail', 'customer_login'), public.login_record_failure(:'cmail', 'customer_login');
select public.login_record_failure(:'cmail', 'customer_login') as locked1 \gset
select pg_temp.ok(:'locked1'::boolean and public.login_is_locked(:'cmail')
                  and (select locked_until between now() + interval '14 minutes' and now() + interval '16 minutes' and lock_count = 1
                         from public.login_lockouts where email = :'cmail'), 'third wrong password: locked for 15 minutes');
select pg_temp.ok((select (payload ->> 'minutes')::int = 15 from public.notifications_outbox where event_type = 'account_locked' order by id desc limit 1),
  'the Telegram alert says for how long');
select public.login_record_success(:'cmail');
select pg_temp.ok(public.login_is_locked(:'cmail'), 'the right password does not open a running lock');

-- ---- the lock runs out by itself
update public.login_lockouts set locked_until = now() - interval '1 second' where email = :'cmail';
select pg_temp.ok(not public.login_is_locked(:'cmail'), 'after 15 minutes the account opens again');
select pg_temp.ok(exists (select 1 from public.login_lockouts where email = :'cmail'), 'the row is kept (lock steps)');

-- ---- second lock: 1 hour, third: 24 hours
select public.login_record_failure(:'cmail', 'customer_login') as f1 \gset
select pg_temp.ok(not :'f1'::boolean and (select failures = 1 and locked_at is null from public.login_lockouts where email = :'cmail'),
  'after a lock ends the count starts again');
select public.login_record_failure(:'cmail', 'customer_login'), public.login_record_failure(:'cmail', 'customer_login');
select pg_temp.ok((select locked_until between now() + interval '59 minutes' and now() + interval '61 minutes' and lock_count = 2
                     from public.login_lockouts where email = :'cmail'), 'second lock: 1 hour');
update public.login_lockouts set locked_until = now() - interval '1 second' where email = :'cmail';
select public.login_record_failure(:'cmail', 'customer_login'), public.login_record_failure(:'cmail', 'customer_login'),
       public.login_record_failure(:'cmail', 'customer_login');
select pg_temp.ok((select locked_until between now() + interval '23 hours' and now() + interval '25 hours'
                     from public.login_lockouts where email = :'cmail'), 'third lock: 24 hours');

-- ---- a right password after a lock ends: the steps start again
update public.login_lockouts set locked_until = now() - interval '1 second' where email = :'cmail';
select public.login_record_success(:'cmail');
select pg_temp.ok(not exists (select 1 from public.login_lockouts where email = :'cmail'), 'right password after the lock: steps forgotten');
select public.login_record_failure(:'cmail', 'customer_login'), public.login_record_failure(:'cmail', 'customer_login'),
       public.login_record_failure(:'cmail', 'customer_login');
select pg_temp.ok((select lock_count = 1 and locked_until < now() + interval '16 minutes' from public.login_lockouts where email = :'cmail'),
  'and the next lock is 15 minutes again');

-- ---- Security page: running locks only, with the end time
update public.login_lockouts set locked_at = now() - interval '2 hours', locked_until = now() - interval '1 hour' where email = :'cmail';
select pg_temp.login(:super);
select pg_temp.ok(not exists (select 1 from public.admin_locked_accounts() where email = :'cmail'), 'a lock that ran out is not listed');
reset role;
update public.login_lockouts set locked_at = now(), locked_until = now() + interval '10 minutes' where email = :'cmail';
select pg_temp.login(:super);
select pg_temp.ok((select locked_until > now() from public.admin_locked_accounts() where email = :'cmail'), 'a running lock is listed with its end time');

-- ---- staff lock from All employees: no end time
select public.admin_lock_staff(:staff, true);
reset role;
select pg_temp.ok((select locked_until is null from public.login_lockouts l join auth.users u on lower(u.email) = l.email where u.id = :staff),
  'a staff lock has no end time');
select pg_temp.ok(public.login_is_locked((select email from auth.users where id = :staff)), 'and stays locked');

-- ---- links and storage
select pg_temp.ok(not '//evil.example' ~ (select substring(pg_get_constraintdef(oid) from '''(.*)''') from pg_constraint where conname = 'site_ads_link_href_check') and not '//evil.example' ~ (select substring(pg_get_constraintdef(oid) from '''(.*)''') from pg_constraint where conname = 'homepage_banners_link_href_check'),
  'ad and banner links "//other-site" refused');
select pg_temp.ok('/shop' ~ (select substring(pg_get_constraintdef(oid) from '''(.*)''') from pg_constraint where conname = 'site_ads_link_href_check') and 'https://example.com/x' ~ (select substring(pg_get_constraintdef(oid) from '''(.*)''') from pg_constraint where conname = 'site_ads_link_href_check')
                  and '/shop' ~ (select substring(pg_get_constraintdef(oid) from '''(.*)''') from pg_constraint where conname = 'homepage_banners_link_href_check') and '/' ~ (select substring(pg_get_constraintdef(oid) from '''(.*)''') from pg_constraint where conname = 'homepage_banners_link_href_check'),
  'links to pages of this website (and https:// for ads) still work');
select pg_temp.ok(not exists (select 1 from storage.buckets where id = 'site-assets' and 'image/svg+xml' = any(allowed_mime_types)), 'no SVG in site images');
rollback;
