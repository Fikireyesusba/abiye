-- 0127:
--   1. New product: staff pick the shop. Products: manage + Products: approve may create a product for a partner shop
--      (it is approved at once); after that only the shop changes it (Business app → Product approvals). The staff
--      member who created it may add its photos for 24 hours.
--   2. Terms & Agreement per app (customers, couriers, shops): versions written by the Super Admin; people accept the
--      current version before using the app; publishing a new version asks everyone again.
--   3. Ticket chats: screenshots (JPEG / PNG) — private bucket ticket-images, uploaded by the server after checks.
-- Re-runnable.

-- ============================================================ 1. staff pick the shop
grant insert (shop_id) on public.products to authenticated;

drop policy if exists products_admin_insert on public.products;
create policy products_admin_insert on public.products for insert to authenticated
  with check ((select private.has_permission('products.manage')) and (
    shop_id = (select private.house_shop_id())
    or ((select private.has_permission('products.approve'))
        and exists (select 1 from public.partner_shops s where s.id = shop_id and not s.is_house and s.is_active))));

drop policy if exists product_images_admin_write on public.product_images;
create policy product_images_admin_write on public.product_images for all to authenticated
  using ((select private.has_permission('products.manage'))
         and exists (select 1 from public.products p where p.id = product_images.product_id
                      and (p.shop_id = (select private.house_shop_id())
                           or (p.created_by = (select auth.uid()) and p.created_at > now() - interval '24 hours'))))
  with check ((select private.has_permission('products.manage'))
         and exists (select 1 from public.products p where p.id = product_images.product_id
                      and (p.shop_id = (select private.house_shop_id())
                           or (p.created_by = (select auth.uid()) and p.created_at > now() - interval '24 hours'))));

-- ============================================================ 2. Terms & Agreement
create table if not exists public.app_terms (
  id bigint generated always as identity primary key,
  app text not null check (app in ('customer', 'courier', 'shop')),
  version integer not null check (version > 0),
  title_en text not null default 'Terms & Agreement' check (char_length(title_en) between 1 and 160),
  title_am text not null default 'ውሎች እና ስምምነት' check (char_length(title_am) <= 160),
  body_en text not null check (char_length(body_en) between 1 and 100000),
  body_am text not null default '' check (char_length(body_am) <= 100000),
  published_at timestamptz not null default now(),
  published_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz,
  unique (app, version)
);
alter table public.app_terms enable row level security;
revoke all on public.app_terms from anon, authenticated;
grant select on public.app_terms to anon, authenticated;
drop policy if exists app_terms_read on public.app_terms;
create policy app_terms_read on public.app_terms for select to anon, authenticated using (true);

create table if not exists public.terms_acceptances (
  user_id uuid not null references auth.users (id) on delete cascade,
  app text not null check (app in ('customer', 'courier', 'shop')),
  version integer not null,
  accepted_at timestamptz not null default now(),
  primary key (user_id, app, version)
);
alter table public.terms_acceptances enable row level security;
revoke all on public.terms_acceptances from anon, authenticated;
grant select on public.terms_acceptances to authenticated;
drop policy if exists terms_acceptances_own_read on public.terms_acceptances;
create policy terms_acceptances_own_read on public.terms_acceptances for select to authenticated
  using (user_id = (select auth.uid()) or coalesce((select private.current_role_key()), '') = 'super_admin');

-- The current terms of an app, and whether the caller still has to accept them (null = nothing to accept).
create or replace function public.terms_to_accept(p_app text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('version', t.version, 'title_en', t.title_en, 'title_am', t.title_am,
                            'body_en', t.body_en, 'body_am', t.body_am, 'published_at', t.published_at)
    from public.app_terms t
   where t.app = p_app and (select auth.uid()) is not null
     and t.version = (select max(version) from public.app_terms where app = p_app)
     and not exists (select 1 from public.terms_acceptances a
                      where a.user_id = (select auth.uid()) and a.app = p_app and a.version = t.version)
$$;
revoke all on function public.terms_to_accept(text) from public, anon;
grant execute on function public.terms_to_accept(text) to authenticated, service_role;

create or replace function public.accept_terms(p_app text, p_version integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then perform private.app_error('login_required'); end if;
  if p_version is null or p_version <> (select max(version) from public.app_terms where app = p_app) then
    perform private.app_error('invalid_request', 'version');
  end if;
  insert into public.terms_acceptances (user_id, app, version) values ((select auth.uid()), p_app, p_version)
  on conflict do nothing;
end;
$$;
revoke all on function public.accept_terms(text, integer) from public, anon;
grant execute on function public.accept_terms(text, integer) to authenticated, service_role;

-- Super Admin: publish a new version (everyone accepts again) or correct the current one.
create or replace function public.admin_publish_terms(p_app text, p_title_en text, p_title_am text, p_body_en text, p_body_am text, p_new_version boolean)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_last integer;
  v_version integer;
begin
  if coalesce(private.current_role_key(), '') <> 'super_admin' then perform private.app_error('forbidden'); end if;
  if p_app not in ('customer', 'courier', 'shop') then perform private.app_error('invalid_request', 'app'); end if;
  if char_length(btrim(coalesce(p_body_en, ''))) < 1 then perform private.app_error('invalid_request', 'body'); end if;
  select max(version) into v_last from public.app_terms where app = p_app;
  if v_last is null or p_new_version then
    v_version := coalesce(v_last, 0) + 1;
    insert into public.app_terms (app, version, title_en, title_am, body_en, body_am, published_by)
    values (p_app, v_version, coalesce(nullif(btrim(p_title_en), ''), 'Terms & Agreement'), coalesce(nullif(btrim(p_title_am), ''), 'ውሎች እና ስምምነት'),
            btrim(p_body_en), btrim(coalesce(p_body_am, '')), (select auth.uid()));
  else
    v_version := v_last;
    update public.app_terms
       set title_en = coalesce(nullif(btrim(p_title_en), ''), title_en), title_am = coalesce(nullif(btrim(p_title_am), ''), title_am),
           body_en = btrim(p_body_en), body_am = btrim(coalesce(p_body_am, '')), updated_at = now()
     where app = p_app and version = v_last;
  end if;
  perform private.audit(case when v_last is null or p_new_version then 'terms_published' else 'terms_corrected' end, 'app_terms', p_app,
    null, jsonb_build_object('version', v_version), jsonb_build_object('app', p_app));
  return v_version;
end;
$$;
revoke all on function public.admin_publish_terms(text, text, text, text, text, boolean) from public, anon;
grant execute on function public.admin_publish_terms(text, text, text, text, text, boolean) to authenticated, service_role;

-- Super Admin: how many accepted each version.
create or replace function public.admin_terms_acceptances()
returns table (app text, version integer, accepted bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if coalesce(private.current_role_key(), '') <> 'super_admin' then perform private.app_error('forbidden'); end if;
  return query select t.app, t.version, (select count(*) from public.terms_acceptances a where a.app = t.app and a.version = t.version)
                 from public.app_terms t order by t.app, t.version desc;
end;
$$;
revoke all on function public.admin_terms_acceptances() from public, anon;
grant execute on function public.admin_terms_acceptances() to authenticated, service_role;

-- ============================================================ 3. chat screenshots
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ticket-images', 'ticket-images', false, 4194304, array['image/jpeg', 'image/png'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

alter table public.support_ticket_messages add column if not exists image_path text;
alter table public.support_ticket_messages drop constraint if exists support_ticket_messages_body_check;
alter table public.support_ticket_messages add constraint support_ticket_messages_body_check
  check (char_length(body) <= 3000 and (char_length(body) >= 1 or image_path is not null));

-- A screenshot the server uploaded for this ticket (ticket-images/<ticket>/<uuid>.jpg|png), not used yet.
create or replace function private.ticket_image_ok(p_ticket uuid, p_path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_path ~ ('^' || p_ticket::text || '/[0-9a-f-]{36}\.(jpg|png)$')
     and exists (select 1 from storage.objects where bucket_id = 'ticket-images' and name = p_path)
     and not exists (select 1 from public.support_ticket_messages where image_path = p_path)
$$;
revoke all on function private.ticket_image_ok(uuid, text) from public, anon;
grant execute on function private.ticket_image_ok(uuid, text) to authenticated, service_role;

-- Screenshots of tickets that were cleared (the server removes the files).
create or replace function public.orphan_ticket_images()
returns setof text
language sql
stable
security definer
set search_path = ''
as $$
  select o.name from storage.objects o
   where o.bucket_id = 'ticket-images'
     and not exists (select 1 from public.support_ticket_messages m where m.image_path = o.name)
     and o.created_at < now() - interval '1 hour'
$$;
revoke all on function public.orphan_ticket_images() from public, anon, authenticated;
grant execute on function public.orphan_ticket_images() to service_role;

-- Replies take an optional screenshot (exact text patches, re-runnable).
do $$
declare
  r record;
  v_def text;
  v_old_sig text;
  v_new_sig text;
  p record;
begin
  for r in select * from (values
    ('customer_reply_ticket', 'public.customer_reply_ticket(uuid,text)', 'public.customer_reply_ticket(uuid,text,text)', '(p_ticket_id uuid, p_body text)', '(p_ticket_id uuid, p_body text, p_image text DEFAULT NULL::text)'),
    ('partner_ticket_reply', 'public.partner_ticket_reply(uuid,text)', 'public.partner_ticket_reply(uuid,text,text)', '(p_ticket_id uuid, p_body text)', '(p_ticket_id uuid, p_body text, p_image text DEFAULT NULL::text)')
  ) as t(fn, old_sig, new_sig, old_head, new_head) loop
    continue when to_regprocedure(r.new_sig) is not null;
    v_def := pg_get_functiondef(r.old_sig::regprocedure);
    for p in select * from (values
      (r.old_head, r.new_head),
      ('if char_length(v_body) < 1 or char_length(v_body) > 3000 then perform private.app_error(''invalid_request'', ''message''); end if;',
       'if (char_length(v_body) < 1 and p_image is null) or char_length(v_body) > 3000 then perform private.app_error(''invalid_request'', ''message''); end if;
  if p_image is not null and not private.ticket_image_ok(v_t.id, p_image) then perform private.app_error(''invalid_request'', ''image''); end if;'),
      ('insert into public.support_ticket_messages (ticket_id, author_id, from_staff, body) values (v_t.id, (select auth.uid()), false, v_body);',
       'insert into public.support_ticket_messages (ticket_id, author_id, from_staff, body, image_path) values (v_t.id, (select auth.uid()), false, v_body, p_image);'),
      ('''message'', left(v_body, 1500)', '''message'', left(coalesce(nullif(v_body, ''''), ''[screenshot]''), 1500)')
    ) as x(old_text, new_text) loop
      if position(p.old_text in v_def) = 0 then raise exception '0127: text not found in %: %', r.fn, p.old_text; end if;
      v_def := replace(v_def, p.old_text, p.new_text);
    end loop;
    execute 'drop function ' || r.old_sig;
    execute v_def;
    execute 'revoke all on function ' || r.new_sig || ' from public, anon';
    execute 'grant execute on function ' || r.new_sig || ' to authenticated, service_role';
  end loop;

  if to_regprocedure('public.admin_update_ticket(uuid,text,uuid,boolean,text,boolean,text)') is null then
    v_def := pg_get_functiondef('public.admin_update_ticket(uuid,text,uuid,boolean,text,boolean)'::regprocedure);
    for p in select * from (values
      ('p_internal boolean DEFAULT false)', 'p_internal boolean DEFAULT false, p_image text DEFAULT NULL::text)'),
      ('  if v_msg is not null and char_length(v_msg) > 3000 then perform private.app_error(''invalid_request'', ''message''); end if;',
       '  if v_msg is not null and char_length(v_msg) > 3000 then perform private.app_error(''invalid_request'', ''message''); end if;
  if p_image is not null and not private.ticket_image_ok(v_t.id, p_image) then perform private.app_error(''invalid_request'', ''image''); end if;
  if v_msg is null and p_image is not null then v_msg := ''''; end if;'),
      ('insert into public.support_ticket_messages (ticket_id, author_id, from_staff, internal, body)',
       'insert into public.support_ticket_messages (ticket_id, author_id, from_staff, internal, body, image_path)'),
      ('values (v_t.id, (select auth.uid()), true, coalesce(p_internal, false), v_msg);',
       'values (v_t.id, (select auth.uid()), true, coalesce(p_internal, false), v_msg, p_image);'),
      ('case when p_internal then null else v_msg end', 'case when p_internal then null else coalesce(nullif(v_msg, ''''), ''[screenshot]'') end')
    ) as x(old_text, new_text) loop
      if position(p.old_text in v_def) = 0 then raise exception '0127: text not found in admin_update_ticket: %', p.old_text; end if;
      v_def := replace(v_def, p.old_text, p.new_text);
    end loop;
    drop function public.admin_update_ticket(uuid, text, uuid, boolean, text, boolean);
    execute v_def;
    revoke all on function public.admin_update_ticket(uuid, text, uuid, boolean, text, boolean, text) from public, anon;
    grant execute on function public.admin_update_ticket(uuid, text, uuid, boolean, text, boolean, text) to authenticated, service_role;
  end if;

  -- The chats return the screenshot path (the server turns it into a short-lived link).
  for r in select * from (values ('public.admin_ticket_chat(uuid,bigint)'), ('public.partner_ticket_chat(uuid,bigint)'), ('public.customer_ticket_chat(uuid,bigint)')) as t(fn) loop
    v_def := pg_get_functiondef(r.fn::regprocedure);
    continue when position('''image'', m.image_path' in v_def) > 0;
    if position('''body'', m.body, ''created_at''' in v_def) = 0 then raise exception '0127: text not found in %', r.fn; end if;
    execute replace(v_def, '''body'', m.body, ''created_at''', '''body'', m.body, ''image'', m.image_path, ''created_at''');
  end loop;
end;
$$;
