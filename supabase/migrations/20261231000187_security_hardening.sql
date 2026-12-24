-- 0187: security fixes from the 24.12.2026 review.
--
--   * Wrong-password locks are temporary, so nobody can lock someone else out for good by typing their sign-in
--     name with wrong passwords: 3 wrong passwords lock for 15 minutes, the next lock 1 hour, then 24 hours each
--     time (the steps start again after a right password, or 24 hours without a lock). A password-reset link or
--     staff (Admin → Security → Locked accounts) still unlock at once. Staff locks set from All employees stay
--     until unlocked (locked_until null).
--   * Links on banners and ads: "//other-site" (which opens another website) is refused; "/page" and https:// stay.
--   * Site images storage: SVG files are no longer accepted (they can carry scripts).
-- Re-runnable.

-- ---- temporary locks
alter table public.login_lockouts add column if not exists locked_until timestamptz;
alter table public.login_lockouts add column if not exists lock_count integer not null default 0;

create or replace function private.login_locked_now(l public.login_lockouts)
returns boolean
language sql
stable
set search_path = ''
as $$
  select l.locked_at is not null and (l.locked_until is null or l.locked_until > now())
$$;

create or replace function public.login_is_locked(p_email text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.login_lockouts l where l.email = lower(btrim(p_email)) and private.login_locked_now(l))
$$;

create or replace function public.login_record_failure(p_email text, p_where text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_user uuid;
  r public.login_lockouts;
  v_minutes integer;
begin
  if char_length(v_email) < 3 or char_length(v_email) > 254 then return false; end if;
  select id into v_user from auth.users where lower(email) = v_email limit 1;
  -- A lock that has run out: the count starts again (the lock steps are kept for 24 hours).
  update public.login_lockouts l
     set locked_at = null, locked_until = null, failures = 0,
         lock_count = case when l.locked_until < now() - interval '24 hours' then 0 else l.lock_count end
   where l.email = v_email and l.locked_at is not null and l.locked_until is not null and l.locked_until <= now();
  insert into public.login_lockouts as l (email, user_id, failures, last_failed_at, last_where)
  values (v_email, v_user, 1, now(), left(p_where, 40))
  on conflict (email) do update set
    user_id = coalesce(excluded.user_id, l.user_id),
    failures = case when l.locked_at is not null then l.failures
                    when l.last_failed_at < now() - interval '24 hours' then 1 else l.failures + 1 end,
    lock_count = case when l.locked_at is null and l.last_failed_at < now() - interval '24 hours' then 0 else l.lock_count end,
    last_failed_at = now(), last_where = excluded.last_where
  returning * into r;
  if r.locked_at is null and r.failures >= 3 then
    v_minutes := case r.lock_count when 0 then 15 when 1 then 60 else 1440 end;
    update public.login_lockouts
       set locked_at = now(), locked_until = now() + make_interval(mins => v_minutes), lock_count = r.lock_count + 1
     where email = v_email;
    -- Unknown sign-in names are locked too (same answer), but only real accounts are reported.
    if v_user is not null then
      perform private.enqueue_notification('account_locked', 'account_locked:' || v_email || ':' || extract(epoch from now())::bigint,
        jsonb_strip_nulls(jsonb_build_object('user_id', private.member_of(v_user), 'account', private.account_kind(v_user),
          'email', case when private.account_kind(v_user) = 'customer' then null else v_email end,
          'where', p_where, 'failures', r.failures, 'minutes', v_minutes)));
      perform private.audit('account_locked', 'account', v_user::text, null, null,
        jsonb_build_object('user_id', private.member_of(v_user), 'account', private.account_kind(v_user), 'where', p_where,
                           'minutes', v_minutes));
    end if;
    return true;
  end if;
  return false;
end;
$$;

-- The right password: the count and the lock steps start again (a lock that is still running is kept).
create or replace function public.login_record_success(p_email text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.login_lockouts l where l.email = lower(btrim(p_email)) and not private.login_locked_now(l)
$$;

revoke all on function public.login_is_locked(text) from public, anon, authenticated;
revoke all on function public.login_record_failure(text, text) from public, anon, authenticated;
revoke all on function public.login_record_success(text) from public, anon, authenticated;
grant execute on function public.login_is_locked(text) to service_role;
grant execute on function public.login_record_failure(text, text) to service_role;
grant execute on function public.login_record_success(text) to service_role;
revoke all on function private.login_locked_now(public.login_lockouts) from public, anon, authenticated;

-- Locked accounts (Admin → Security): only locks still running, with the time they open again.
drop function if exists public.admin_locked_accounts();
create function public.admin_locked_accounts()
returns table (email text, user_id uuid, member_id text, full_name text, account text, failures integer,
               locked_at timestamptz, last_failed_at timestamptz, last_where text, locked_until timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_view('security.manage');
  return query
    select l.email, l.user_id, private.member_of(l.user_id)::text,
           coalesce((select pr.full_name from public.profiles pr where pr.id = l.user_id),
                    (select ca.full_name from public.customer_accounts ca where ca.id = l.user_id)),
           coalesce(private.account_kind(l.user_id), 'unknown'), l.failures, l.locked_at, l.last_failed_at, l.last_where,
           l.locked_until
      from public.login_lockouts l
     where private.login_locked_now(l)
     order by l.locked_at desc
     limit 500;
end;
$$;
revoke all on function public.admin_locked_accounts() from public, anon;
grant execute on function public.admin_locked_accounts() to authenticated, service_role;

-- Staff locked from All employees: only locks still running.
create or replace function public.admin_staff_locks()
returns table (user_id uuid, locked_at timestamptz, last_where text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_permission('staff.manage');
  return query
    select u.id, l.locked_at, l.last_where
      from public.login_lockouts l join auth.users u on lower(u.email) = l.email
      join public.profiles p on p.id = u.id
     where private.login_locked_now(l) and private.account_kind(u.id) = 'staff';
end;
$$;

-- A staff lock from All employees has no end time.
create or replace function private.login_lockouts_staff_lock_forever()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.last_where = 'staff' and new.locked_at is not null then new.locked_until := null; end if;
  return new;
end;
$$;
drop trigger if exists login_lockouts_staff_lock_forever on public.login_lockouts;
create trigger login_lockouts_staff_lock_forever before insert or update on public.login_lockouts
  for each row execute function private.login_lockouts_staff_lock_forever();

-- ---- links: no "//other-site"
update public.site_ads set link_href = null where link_href like '//%';
alter table public.site_ads drop constraint if exists site_ads_link_href_check;
alter table public.site_ads add constraint site_ads_link_href_check check (link_href is null or link_href ~
  '^(/([A-Za-z0-9_?=&.%-][A-Za-z0-9/_?=&.%-]*)?|https://[A-Za-z0-9.-]+\.[A-Za-z]{2,}(/[A-Za-z0-9/_?=&.%+~#-]*)?)$');

update public.homepage_banners set link_href = '/' where link_href like '//%';
alter table public.homepage_banners drop constraint if exists homepage_banners_link_href_check;
alter table public.homepage_banners add constraint homepage_banners_link_href_check check (link_href ~ '^/([A-Za-z0-9_?=&.-][A-Za-z0-9/_?=&.-]*)?$');

-- ---- site images: no SVG
update storage.buckets
   set allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm']
 where id = 'site-assets';

-- CHECK: should return true
-- select exists (select 1 from information_schema.columns where table_name = 'login_lockouts' and column_name = 'locked_until')
--    and not exists (select 1 from storage.buckets where id = 'site-assets' and 'image/svg+xml' = any(allowed_mime_types))
--    and pg_get_functiondef('public.login_is_locked(text)'::regprocedure) like '%login_locked_now%';
