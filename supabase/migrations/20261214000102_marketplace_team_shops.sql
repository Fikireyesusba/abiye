-- =============================================================================
-- 0102 Marketplace phase 3: the shop owner adds agent accounts; public shop pages ("Sold by").
--   * partner_staff.is_owner: set by Abiye staff (Partner shops). The owner manages the shop's team
--     in the Business app: add agents (max 10 active), switch them off / on. Agents do everything
--     else in the Business app (orders, products, earnings) like before.
--   * partner_shops.slug: the shop's public address /sellers/<slug> (only while it sells on Abiye).
--   * public_shop(slug), public_shops(ids): name, slug and city only — nothing private.
-- Needs 0101.
-- =============================================================================

alter table public.partner_staff add column if not exists is_owner boolean not null default false;

create or replace function private.shop_slug(p_name text, p_id uuid)
returns text
language sql
immutable
set search_path = ''
as $$
  select coalesce(nullif(btrim(left(btrim(regexp_replace(lower(coalesce(p_name, '')), '[^a-z0-9]+', '-', 'g'), '-'), 50), '-'), ''), 'shop')
         || '-' || substr(replace(p_id::text, '-', ''), 1, 4);
$$;

alter table public.partner_shops add column if not exists slug text;
update public.partner_shops set slug = private.shop_slug(name, id) where slug is null;
alter table public.partner_shops alter column slug set not null;
create unique index if not exists partner_shops_slug_key on public.partner_shops (slug);

create or replace function private.partner_shop_slug()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.slug is null then new.slug := private.shop_slug(new.name, new.id); end if;
  return new;
end;
$$;
drop trigger if exists partner_shops_slug on public.partner_shops;
create trigger partner_shops_slug before insert on public.partner_shops
  for each row execute function private.partner_shop_slug();

-- ------------------------------------------------------------ owner & team
create or replace function private.shop_owner_required()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_shop uuid := private.partner_shop_required();
begin
  if not exists (select 1 from public.partner_staff where profile_id = (select auth.uid()) and shop_id = v_shop and is_owner) then
    perform private.app_error('forbidden', 'owner');
  end if;
  return v_shop;
end;
$$;

create or replace function public.merchant_team()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_shop uuid := private.shop_owner_required();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', p.id, 'member_id', private.member_of(p.id), 'full_name', p.full_name, 'email', u.email,
             'is_owner', ps.is_owner, 'is_active', p.is_active, 'last_sign_in_at', u.last_sign_in_at, 'created_at', ps.created_at,
             'is_me', p.id = (select auth.uid()))
             order by ps.is_owner desc, p.is_active desc, p.full_name)
      from public.partner_staff ps join public.profiles p on p.id = ps.profile_id join auth.users u on u.id = p.id
     where ps.shop_id = v_shop and p.removed_at is null), '[]'::jsonb);
end;
$$;

-- Adding an agent is two steps so that only the account made for it can be linked:
--   1. merchant_prepare_agent(email, name): owner + limits checked, the email is noted (10 minutes);
--   2. the app creates the sign-in account with the secret key (fails if the email is taken);
--   3. merchant_add_agent(invite, user): that account must have this email and be created AFTER step 1.
create table if not exists private.shop_agent_invites (
  id          uuid primary key default gen_random_uuid(),
  shop_id     uuid not null references public.partner_shops(id) on delete cascade,
  email       text not null,
  full_name   text not null,
  created_by  uuid not null,
  created_at  timestamptz not null default now()
);
revoke all on private.shop_agent_invites from public, anon, authenticated;

create or replace function private.shop_team_full(p_shop uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select count(*) from public.partner_staff ps join public.profiles p on p.id = ps.profile_id
           where ps.shop_id = p_shop and p.is_active and p.removed_at is null) >= 10;
$$;

create or replace function public.merchant_prepare_agent(p_email text, p_full_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop uuid := private.shop_owner_required();
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_id uuid;
begin
  if private.shop_team_full(v_shop) then perform private.app_error('invalid_request', 'too many agents'); end if;
  if char_length(btrim(coalesce(p_full_name, ''))) not between 2 and 120 then perform private.app_error('invalid_name'); end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email) > 254 then perform private.app_error('invalid_request', 'email'); end if;
  if exists (select 1 from auth.users where lower(email) = v_email) then perform private.app_error('invalid_request', 'email taken'); end if;
  delete from private.shop_agent_invites where created_at < now() - interval '1 day';
  insert into private.shop_agent_invites (shop_id, email, full_name, created_by)
  values (v_shop, v_email, btrim(p_full_name), (select auth.uid())) returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.merchant_add_agent(p_invite uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop uuid := private.shop_owner_required();
  v private.shop_agent_invites;
begin
  delete from private.shop_agent_invites
   where id = p_invite and shop_id = v_shop and created_by = (select auth.uid()) and created_at > now() - interval '10 minutes'
  returning * into v;
  if v.id is null then perform private.app_error('not_found'); end if;
  if not exists (select 1 from auth.users where id = p_user and lower(email) = v.email and created_at >= v.created_at) then
    perform private.app_error('user_not_found');
  end if;
  if exists (select 1 from public.profiles where id = p_user) then perform private.app_error('invalid_request', 'account in use'); end if;
  if private.shop_team_full(v_shop) then perform private.app_error('invalid_request', 'too many agents'); end if;
  insert into public.profiles (id, full_name, role_id, created_by)
  select p_user, v.full_name, r.id, (select auth.uid()) from public.admin_roles r where r.key = 'partner';
  insert into public.partner_staff (profile_id, shop_id) values (p_user, v_shop);
  perform private.audit('shop_agent_added', 'partner_shop', v_shop::text, null, null,
    jsonb_build_object('agent_user_id', private.member_of(p_user), 'name', v.full_name,
                       'shop', (select name from public.partner_shops where id = v_shop)));
end;
$$;

create or replace function public.merchant_set_agent_active(p_profile uuid, p_active boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop uuid := private.shop_owner_required();
begin
  if p_profile = (select auth.uid()) then perform private.app_error('cannot_modify_self'); end if;
  if not exists (select 1 from public.partner_staff where profile_id = p_profile and shop_id = v_shop and not is_owner) then
    perform private.app_error('not_found');
  end if;
  if coalesce(p_active, false) and private.shop_team_full(v_shop) then
    perform private.app_error('invalid_request', 'too many agents');
  end if;
  update public.profiles set is_active = coalesce(p_active, false) where id = p_profile and removed_at is null;
  if not found then perform private.app_error('not_found'); end if;
  if not coalesce(p_active, false) then delete from auth.sessions where user_id = p_profile; end if;
  perform private.audit(case when p_active then 'shop_agent_reactivated' else 'shop_agent_deactivated' end, 'partner_shop', v_shop::text, null, null,
    jsonb_build_object('agent_user_id', private.member_of(p_profile), 'shop', (select name from public.partner_shops where id = v_shop)));
end;
$$;

-- Abiye staff: who owns the shop (can manage its team).
create or replace function public.admin_set_partner_owner(p_profile uuid, p_owner boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop uuid;
begin
  perform private.require_permission('partners.manage');
  update public.partner_staff set is_owner = coalesce(p_owner, false) where profile_id = p_profile returning shop_id into v_shop;
  if v_shop is null then perform private.app_error('not_found'); end if;
  perform private.audit(case when p_owner then 'shop_owner_set' else 'shop_owner_removed' end, 'partner_shop', v_shop::text, null, null,
    jsonb_build_object('staff_user_id', private.member_of(p_profile), 'shop', (select name from public.partner_shops where id = v_shop)));
end;
$$;

drop function if exists public.admin_partner_staff();
create function public.admin_partner_staff()
returns table (id uuid, member_id text, full_name text, email text, is_active boolean, shop_id uuid, shop text, is_owner boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_permission('partners.manage');
  return query
    select p.id, private.member_of(p.id), p.full_name, u.email::text, p.is_active, ps.shop_id, s.name, coalesce(ps.is_owner, false)
      from public.profiles p
      join public.admin_roles r on r.id = p.role_id and r.key = 'partner'
      join auth.users u on u.id = p.id
      left join public.partner_staff ps on ps.profile_id = p.id
      left join public.partner_shops s on s.id = ps.shop_id
     where p.removed_at is null
     order by s.name nulls first, ps.is_owner desc, p.full_name;
end;
$$;

-- ------------------------------------------------------------ public shop pages
create or replace function public.public_shop(p_slug text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('id', s.id, 'name', s.name, 'slug', s.slug, 'city_en', z.name_en, 'city_am', z.name_am)
    from public.partner_shops s join public.delivery_zones z on z.id = s.zone_id
   where s.slug = left(coalesce(p_slug, ''), 80) and private.shop_sells(s.id);
$$;

create or replace function public.public_shops(p_ids uuid[])
returns table (id uuid, name text, slug text)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.name, s.slug from public.partner_shops s
   where s.id = any((coalesce(p_ids, '{}'::uuid[]))[1:100]) and private.shop_sells(s.id);
$$;

-- ------------------------------------------------------------ Business app: owner flag and the public address
create or replace function public.partner_me()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_shop uuid := private.partner_shop_required();
  v_uid uuid := (select auth.uid());
  v_month timestamptz := date_trunc('month', now() at time zone 'Europe/Warsaw') at time zone 'Europe/Warsaw';
begin
  return (
    select jsonb_build_object(
      'full_name', (select full_name from public.profiles where id = v_uid), 'member_id', private.member_of(v_uid),
      'email', (select email from auth.users where id = v_uid),
      'shop_id', s.id, 'shop', s.name, 'city', z.name_en, 'address_line', s.address_line, 'landmark', s.landmark, 'phone', s.phone,
      'opening_hours', s.opening_hours, 'map_url', s.map_url, 'handling_fee_etb', s.handling_fee_etb,
      'sells', s.sells, 'is_pickup', s.is_pickup,
      'slug', s.slug, 'is_owner', (select ps.is_owner from public.partner_staff ps where ps.profile_id = v_uid),
      'commission_pct', case when s.sells then coalesce(s.commission_pct, (private.setting('marketplace') ->> 'commission_pct')::numeric, 0) end,
      'selling_live', private.marketplace_selling(),
      'to_prepare', (select count(*) from public.order_shop_parts sp where sp.shop_id = s.id and sp.status in ('preparing', 'ready')),
      'month_sales_etb', (select coalesce(sum(amount_etb), 0) from public.partner_earnings e where e.kind = 'sale' and e.shop_id = s.id and e.earned_at >= v_month),
      'products_pending', (select count(*) from public.products p where p.shop_id = s.id and p.review_status = 'pending' and p.status <> 'archived'),
      'incoming', (select count(*) from public.orders o where o.partner_shop_id = s.id and o.status = 'out_for_delivery'),
      'at_shop', (select count(*) from public.orders o where o.partner_shop_id = s.id and o.status = 'ready_for_pickup'),
      'month_orders', (select count(*) from public.partner_earnings e where e.kind = 'delivery' and e.shop_id = s.id and e.earned_at >= v_month),
      'month_etb', (select coalesce(sum(amount_etb), 0) from public.partner_earnings e where e.shop_id = s.id and e.earned_at >= v_month),
      'unpaid_etb', (select coalesce(sum(amount_etb), 0) from public.partner_earnings e where e.shop_id = s.id and e.payout_id is null),
      'total_orders', (select count(*) from public.partner_earnings e where e.kind = 'delivery' and e.shop_id = s.id))
    from public.partner_shops s join public.delivery_zones z on z.id = s.zone_id
    where s.id = v_shop);
end;
$$;

revoke all on function private.shop_owner_required() from public;
revoke all on function public.merchant_team() from public, anon;
revoke all on function private.shop_team_full(uuid) from public;
revoke all on function public.merchant_prepare_agent(text, text) from public, anon;
revoke all on function public.merchant_add_agent(uuid, uuid) from public, anon;
revoke all on function public.merchant_set_agent_active(uuid, boolean) from public, anon;
revoke all on function public.admin_set_partner_owner(uuid, boolean) from public, anon;
revoke all on function public.admin_partner_staff() from public, anon;
revoke all on function public.public_shop(text) from public;
revoke all on function public.public_shops(uuid[]) from public;
grant execute on function public.merchant_team() to authenticated;
grant execute on function public.merchant_prepare_agent(text, text) to authenticated;
grant execute on function public.merchant_add_agent(uuid, uuid) to authenticated;
grant execute on function public.merchant_set_agent_active(uuid, boolean) to authenticated;
grant execute on function public.admin_set_partner_owner(uuid, boolean) to authenticated;
grant execute on function public.admin_partner_staff() to authenticated;
grant execute on function public.public_shop(text) to anon, authenticated;
grant execute on function public.public_shops(uuid[]) to anon, authenticated;
