-- 0115: shop user licences and Billing (requested 2026-12-15).
--   * Each shop has 1 free user (the owner). Every other active user is a paid licence: a monthly price set per shop by
--     finance (billing.manage). Charged by the day for the days the user was active in the month.
--   * Licences follow the team automatically (agent added / switched on → licence starts today; switched off / removed
--     → licence ends today). Users who were already there start being charged on the 1st of next month.
--   * Each month (cron, or finance by hand) last month's licences become a negative earning (kind 'licence') that is
--     taken from the shop's next payment, like commission. One bill per shop and month.
--   * Billing pages: per shop and month — sales, Abiye's commission, licence charge, which user has which licence.
-- Needs 0114.

-- ------------------------------------------------------------ permission
insert into public.admin_permissions (key, description) values
  ('billing.manage', 'Billing: shop licence prices, licences and monthly statements (commission + licences)')
on conflict (key) do nothing;
insert into public.role_permissions (role_id, permission_key)
select distinct rp.role_id, 'billing.manage' from public.role_permissions rp where rp.permission_key = 'finance.payouts'
on conflict do nothing;

-- ------------------------------------------------------------ tables
create table if not exists private.shop_billing (
  shop_id           uuid primary key references public.partner_shops(id) on delete cascade,
  licence_price_etb numeric(10,2) check (licence_price_etb is null or (licence_price_etb >= 0 and licence_price_etb <= 100000)),
  updated_by        uuid references public.profiles(id) on delete set null,
  updated_at        timestamptz not null default now()
);

create table if not exists private.shop_licences (
  id          bigint generated always as identity primary key,
  shop_id     uuid not null references public.partner_shops(id) on delete cascade,
  profile_id  uuid not null references public.profiles(id) on delete cascade,
  kind        text not null check (kind in ('free', 'paid')),
  starts_on   date not null,
  ends_on     date,                -- last day it counts; null = still running
  note        text check (char_length(note) <= 300),
  created_at  timestamptz not null default now(),
  check (ends_on is null or ends_on >= starts_on - 1)
);
create unique index if not exists shop_licences_open_person on private.shop_licences (profile_id) where ends_on is null;
create unique index if not exists shop_licences_open_free on private.shop_licences (shop_id) where ends_on is null and kind = 'free';
create index if not exists shop_licences_shop_idx on private.shop_licences (shop_id, starts_on);

create table if not exists private.shop_licence_bills (
  shop_id     uuid not null references public.partner_shops(id) on delete cascade,
  month       date not null check (extract(day from month) = 1),
  price_etb   numeric(10,2) not null,
  amount_etb  numeric(12,2) not null,
  lines       jsonb not null,
  earning_id  bigint references public.partner_earnings(id) on delete set null,
  billed_by   uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  primary key (shop_id, month)
);
alter table private.shop_billing enable row level security;
alter table private.shop_licences enable row level security;
alter table private.shop_licence_bills enable row level security;
revoke all on private.shop_billing, private.shop_licences, private.shop_licence_bills from public, anon, authenticated;

-- Licence charges are earnings too (negative, settled with the next payment).
alter table public.partner_earnings drop constraint if exists partner_earnings_kind_check;
alter table public.partner_earnings add constraint partner_earnings_kind_check check (kind in ('delivery', 'adjustment', 'sale', 'licence'));
alter table public.partner_earnings drop constraint if exists partner_earnings_amount_etb_check;
alter table public.partner_earnings add constraint partner_earnings_amount_etb_check check (
  (kind in ('delivery', 'sale') and amount_etb >= 0 and order_id is not null)
  or (kind in ('adjustment', 'licence') and amount_etb <> 0 and order_id is null and reason is not null));

create or replace function private.today_local()
returns date
language sql
stable
set search_path = ''
as $$ select (now() at time zone 'Europe/Warsaw')::date $$;

-- ------------------------------------------------------------ keeping licences in line with the team
create or replace function private.licence_sync(p_shop uuid, p_paid_from date default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := private.today_local();
  r record;
  v_free bigint;
begin
  if p_shop is null then return; end if;
  -- people no longer active (or no longer in this shop): their licence ends today
  update private.shop_licences l set ends_on = greatest(v_today, l.starts_on - 1)
   where l.shop_id = p_shop and l.ends_on is null
     and not exists (select 1 from public.partner_staff ps join public.profiles p on p.id = ps.profile_id
                      where ps.profile_id = l.profile_id and ps.shop_id = p_shop and p.is_active and p.removed_at is null);
  -- the free licence: keep it with an active person, preferring the owner
  if not exists (select 1 from private.shop_licences where shop_id = p_shop and ends_on is null and kind = 'free') then
    select l.id into v_free from private.shop_licences l join public.partner_staff ps on ps.profile_id = l.profile_id
     where l.shop_id = p_shop and l.ends_on is null order by ps.is_owner desc, l.starts_on, l.id limit 1;
    if v_free is not null then
      -- that person's paid licence ends yesterday and a free one starts today
      update private.shop_licences set ends_on = greatest(v_today - 1, starts_on - 1) where id = v_free;
      insert into private.shop_licences (shop_id, profile_id, kind, starts_on, note)
      select shop_id, profile_id, 'free', v_today, 'free user (moved)' from private.shop_licences where id = v_free;
    end if;
  end if;
  -- everyone active without a licence gets one: the first is free, the rest are paid
  for r in select ps.profile_id, ps.is_owner from public.partner_staff ps join public.profiles p on p.id = ps.profile_id
            where ps.shop_id = p_shop and p.is_active and p.removed_at is null
              and not exists (select 1 from private.shop_licences l where l.profile_id = ps.profile_id and l.ends_on is null)
            order by ps.is_owner desc, ps.created_at loop
    if not exists (select 1 from private.shop_licences where shop_id = p_shop and ends_on is null and kind = 'free') then
      insert into private.shop_licences (shop_id, profile_id, kind, starts_on, note) values (p_shop, r.profile_id, 'free', v_today, 'free user');
    else
      insert into private.shop_licences (shop_id, profile_id, kind, starts_on, note)
      values (p_shop, r.profile_id, 'paid', greatest(v_today, coalesce(p_paid_from, v_today)), 'extra user');
      perform private.audit('shop_licence_added', 'partner_shop', p_shop::text, null, null,
        jsonb_build_object('user_id', private.member_of(r.profile_id), 'name', (select full_name from public.profiles where id = r.profile_id),
                           'shop', (select name from public.partner_shops where id = p_shop),
                           'from', greatest(v_today, coalesce(p_paid_from, v_today)),
                           'price_etb', (select licence_price_etb from private.shop_billing where shop_id = p_shop)));
    end if;
  end loop;
end;
$$;
revoke all on function private.licence_sync(uuid, date) from public;

create or replace function private.licence_sync_staff()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then perform private.licence_sync(old.shop_id); end if;
  if tg_op in ('INSERT', 'UPDATE') and (tg_op = 'INSERT' or new.shop_id is distinct from old.shop_id or new.is_owner is distinct from old.is_owner) then
    perform private.licence_sync(new.shop_id);
  end if;
  return null;
end;
$$;
drop trigger if exists partner_staff_licences on public.partner_staff;
create trigger partner_staff_licences after insert or update or delete on public.partner_staff
  for each row execute function private.licence_sync_staff();

create or replace function private.licence_sync_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.is_active is distinct from old.is_active or new.removed_at is distinct from old.removed_at then
    perform private.licence_sync(ps.shop_id) from public.partner_staff ps where ps.profile_id = new.id;
  end if;
  return null;
end;
$$;
drop trigger if exists profiles_shop_licences on public.profiles;
create trigger profiles_shop_licences after update of is_active, removed_at on public.profiles
  for each row execute function private.licence_sync_profile();

-- ------------------------------------------------------------ charges
-- Licence charge of one shop for one month: price × days active ÷ days in the month, per paid licence.
create or replace function private.licence_month(p_shop uuid, p_month date)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with m as (select date_trunc('month', p_month)::date as s, (date_trunc('month', p_month) + interval '1 month - 1 day')::date as e),
  price as (select coalesce((select licence_price_etb from private.shop_billing where shop_id = p_shop), 0)::numeric as p,
                   (select licence_price_etb from private.shop_billing where shop_id = p_shop) is null as unset),
  lines as (
    select l.profile_id, l.kind, greatest(l.starts_on, m.s) as d_from, least(coalesce(l.ends_on, m.e), m.e) as d_to,
           (least(coalesce(l.ends_on, m.e), m.e) - greatest(l.starts_on, m.s) + 1) as days, (m.e - m.s + 1) as month_days
      from private.shop_licences l, m
     where l.shop_id = p_shop and l.starts_on <= m.e and coalesce(l.ends_on, m.e) >= m.s
       and least(coalesce(l.ends_on, m.e), m.e) >= greatest(l.starts_on, m.s))
  select jsonb_build_object(
    'price_etb', (select p from price), 'price_unset', (select unset from price),
    'amount_etb', coalesce((select sum(round((select p from price) * days / month_days, 2)) from lines where kind = 'paid'), 0),
    'lines', coalesce((select jsonb_agg(jsonb_build_object('user_id', private.member_of(x.profile_id), 'name', pr.full_name, 'kind', x.kind,
                         'from', x.d_from, 'to', x.d_to, 'days', x.days,
                         'amount_etb', case when x.kind = 'paid' then round((select p from price) * x.days / x.month_days, 2) else 0 end)
                         order by x.kind, x.d_from)
                       from lines x join public.profiles pr on pr.id = x.profile_id), '[]'::jsonb))
$$;
revoke all on function private.licence_month(uuid, date) from public;

-- Bill one shop for one finished month (once). Returns the amount charged (0 = nothing to charge).
create or replace function private.bill_shop_month(p_shop uuid, p_month date, p_by uuid)
returns numeric
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_month date := date_trunc('month', p_month)::date;
  v jsonb;
  v_amount numeric;
  v_earning bigint;
  v_paid integer;
begin
  if v_month >= date_trunc('month', private.today_local())::date then perform private.app_error('invalid_request', 'month not finished'); end if;
  if exists (select 1 from private.shop_licence_bills where shop_id = p_shop and month = v_month) then return 0; end if;
  v := private.licence_month(p_shop, v_month);
  v_amount := (v ->> 'amount_etb')::numeric;
  v_paid := (select count(distinct x ->> 'user_id') from jsonb_array_elements(v -> 'lines') x where x ->> 'kind' = 'paid');
  if v_amount > 0 then
    insert into public.partner_earnings (shop_id, order_number, amount_etb, kind, reason, created_by, earned_at)
    values (p_shop, 'LICENCES', -v_amount, 'licence',
            'User licences ' || to_char(v_month, 'Mon YYYY') || ': ' || v_paid || ' extra user(s) × ' || (v ->> 'price_etb') || ' ETB / month',
            p_by, ((v_month + interval '1 month')::timestamp at time zone 'Europe/Warsaw'))
    returning id into v_earning;
  end if;
  insert into private.shop_licence_bills (shop_id, month, price_etb, amount_etb, lines, earning_id, billed_by)
  values (p_shop, v_month, (v ->> 'price_etb')::numeric, v_amount, v -> 'lines', v_earning, p_by);
  perform private.audit('shop_licences_billed', 'partner_shop', p_shop::text, null, null,
    jsonb_build_object('shop', (select name from public.partner_shops where id = p_shop), 'month', to_char(v_month, 'YYYY-MM'),
                       'amount_etb', v_amount, 'extra_users', v_paid));
  return v_amount;
end;
$$;
revoke all on function private.bill_shop_month(uuid, date, uuid) from public;

-- Cron (service role): bill last month for every shop not billed yet.
create or replace function public.bill_shop_licences()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_last date := (date_trunc('month', private.today_local()) - interval '1 month')::date;
  n integer := 0;
  s record;
begin
  for s in select distinct l.shop_id from private.shop_licences l
            where l.starts_on <= (v_last + interval '1 month - 1 day')::date and coalesce(l.ends_on, v_last) >= v_last
              and not exists (select 1 from private.shop_licence_bills b where b.shop_id = l.shop_id and b.month = v_last) loop
    perform private.bill_shop_month(s.shop_id, v_last, null);
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- ------------------------------------------------------------ finance (billing.manage)
create or replace function public.admin_set_licence_price(p_shop uuid, p_price numeric)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old numeric;
begin
  perform private.require_permission('billing.manage');
  if not exists (select 1 from public.partner_shops where id = p_shop) then perform private.app_error('not_found'); end if;
  if p_price is not null and (p_price < 0 or p_price > 100000 or p_price <> round(p_price, 2)) then perform private.app_error('invalid_amount'); end if;
  select licence_price_etb into v_old from private.shop_billing where shop_id = p_shop;
  insert into private.shop_billing (shop_id, licence_price_etb, updated_by) values (p_shop, p_price, (select auth.uid()))
  on conflict (shop_id) do update set licence_price_etb = excluded.licence_price_etb, updated_by = excluded.updated_by, updated_at = now();
  perform private.audit('shop_licence_price_set', 'partner_shop', p_shop::text, jsonb_build_object('price_etb', v_old), jsonb_build_object('price_etb', p_price),
    jsonb_build_object('shop', (select name from public.partner_shops where id = p_shop)));
end;
$$;

-- Bill a finished month by hand (e.g. before the cron ran). Returns the amount.
create or replace function public.admin_bill_shop_month(p_shop uuid, p_month date)
returns numeric
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_permission('billing.manage');
  return private.bill_shop_month(p_shop, p_month, (select auth.uid()));
end;
$$;

-- One shop's statement for a month: sales, commission, licences (billed, or the estimate so far).
create or replace function private.shop_statement(p_shop uuid, p_month date)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with m as (select date_trunc('month', p_month)::date as s),
  r as (select (m.s::timestamp at time zone 'Europe/Warsaw') as a, ((m.s + interval '1 month')::timestamp at time zone 'Europe/Warsaw') as b from m),
  sales as (
    select count(*) as orders, coalesce(sum(p.subtotal_etb), 0) as subtotal, coalesce(sum(p.commission_etb), 0) as commission,
           coalesce(sum(e.amount_etb), 0) as payout
      from public.partner_earnings e join r on e.earned_at >= r.a and e.earned_at < r.b
      left join public.order_shop_parts p on p.order_id = e.order_id and p.shop_id = e.shop_id
     where e.shop_id = p_shop and e.kind = 'sale'),
  bill as (select * from private.shop_licence_bills b, m where b.shop_id = p_shop and b.month = m.s)
  select jsonb_build_object(
    'month', to_char((select s from m), 'YYYY-MM'),
    'orders', (select orders from sales), 'sales_etb', (select subtotal from sales), 'commission_etb', (select commission from sales),
    'shop_share_etb', (select payout from sales),
    'licence_billed', exists (select 1 from bill),
    'licence_etb', coalesce((select amount_etb from bill), (private.licence_month(p_shop, (select s from m)) ->> 'amount_etb')::numeric),
    'licence_lines', coalesce((select lines from bill), private.licence_month(p_shop, (select s from m)) -> 'lines'))
$$;
revoke all on function private.shop_statement(uuid, date) from public;

create or replace function private.shop_licence_people(p_shop uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'user_id', private.member_of(l.profile_id), 'name', p.full_name, 'kind', l.kind,
           'starts_on', l.starts_on, 'ends_on', l.ends_on, 'is_owner', coalesce(ps.is_owner, false), 'note', l.note)
           order by l.ends_on is not null, l.kind, l.starts_on), '[]'::jsonb)
    from private.shop_licences l join public.profiles p on p.id = l.profile_id
    left join public.partner_staff ps on ps.profile_id = l.profile_id and ps.shop_id = l.shop_id
   where l.shop_id = p_shop and (l.ends_on is null or l.ends_on >= private.today_local() - 400)
$$;
revoke all on function private.shop_licence_people(uuid) from public;

-- Billing overview: every shop with users, licence price, this month so far and last month.
create or replace function public.admin_billing(p_month date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_month date := date_trunc('month', coalesce(p_month, private.today_local()))::date;
begin
  perform private.require_permission('billing.manage');
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'sells', s.sells, 'commission_pct', s.commission_pct,
             'price_etb', b.licence_price_etb,
             'active_users', (select count(*) from private.shop_licences l where l.shop_id = s.id and l.ends_on is null),
             'paid_users', (select count(*) from private.shop_licences l where l.shop_id = s.id and l.ends_on is null and l.kind = 'paid'),
             'statement', private.shop_statement(s.id, v_month)) order by s.name)
      from public.partner_shops s left join private.shop_billing b on b.shop_id = s.id
     where exists (select 1 from public.partner_staff ps where ps.shop_id = s.id) or s.sells), '[]'::jsonb);
end;
$$;

create or replace function public.admin_shop_billing(p_shop uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_month date := date_trunc('month', private.today_local())::date;
begin
  perform private.require_permission('billing.manage');
  if not exists (select 1 from public.partner_shops where id = p_shop) then perform private.app_error('not_found'); end if;
  return jsonb_build_object(
    'price_etb', (select licence_price_etb from private.shop_billing where shop_id = p_shop),
    'price_updated_at', (select updated_at from private.shop_billing where shop_id = p_shop),
    'people', private.shop_licence_people(p_shop),
    'months', (select jsonb_agg(private.shop_statement(p_shop, (v_month - make_interval(months => g))::date) order by g) from generate_series(0, 11) g));
end;
$$;

-- The shop owner's Billing page.
create or replace function public.merchant_billing()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_shop uuid := private.shop_owner_required();
  v_month date := date_trunc('month', private.today_local())::date;
begin
  return jsonb_build_object(
    'price_etb', (select licence_price_etb from private.shop_billing where shop_id = v_shop),
    'commission_pct', (select coalesce(s.commission_pct, (select (value ->> 'commission_pct')::numeric from public.website_settings where key = 'marketplace'))
                         from public.partner_shops s where s.id = v_shop),
    'people', private.shop_licence_people(v_shop),
    'months', (select jsonb_agg(private.shop_statement(v_shop, (v_month - make_interval(months => g))::date) order by g) from generate_series(0, 11) g));
end;
$$;

-- Team list: who is the free user and who is a paid licence (+ the price), for the owner's Team page.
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
    select jsonb_agg(jsonb_build_object('id', p.id, 'member_id', private.member_of(p.id), 'full_name', p.full_name, 'email', u.email, 'phone', p.phone,
             'is_owner', ps.is_owner, 'is_active', p.is_active, 'last_sign_in_at', u.last_sign_in_at, 'created_at', ps.created_at,
             'is_me', p.id = (select auth.uid()), 'can_manage_products', ps.is_owner or ps.can_manage_products,
             'product_request_open', exists (select 1 from private.ticket_requests r join public.support_tickets t on t.id = r.ticket_id
                                              where r.kind = 'product_access' and t.request_status = 'pending' and r.details ->> 'profile_id' = p.id::text),
             'licence', (select jsonb_build_object('kind', l.kind, 'starts_on', l.starts_on) from private.shop_licences l where l.profile_id = p.id and l.ends_on is null))
             order by ps.is_owner desc, p.is_active desc, p.full_name)
      from public.partner_staff ps join public.profiles p on p.id = ps.profile_id join auth.users u on u.id = p.id
     where ps.shop_id = v_shop and p.removed_at is null), '[]'::jsonb);
end;
$$;

create or replace function public.merchant_licence_price()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('price_etb', (select licence_price_etb from private.shop_billing where shop_id = private.partner_shop_required()))
$$;

-- ------------------------------------------------------------ product ID: every shop product has its own random code
-- (S-XXXXXXXXXX, set when the shop adds it, tied to that shop); the Business app shows it.
create or replace function public.merchant_products()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_shop uuid := private.selling_shop_required();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', p.id, 'sku', p.sku, 'slug', p.slug, 'name_en', p.name_en, 'name_am', p.name_am, 'description_en', p.description_en,
      'description_am', p.description_am, 'brand', p.brand, 'category_id', p.category_id, 'category', c.name_en,
      'price_etb', p.price_etb, 'sale_price_etb', p.sale_price_etb, 'stock_quantity', p.stock_quantity, 'status', p.status,
      'review_status', p.review_status, 'review_note', p.review_note, 'submitted_at', p.submitted_at, 'approved_at', p.approved_at,
      'change', (select jsonb_build_object('changes', r.changes, 'created_at', r.created_at) from public.product_change_requests r
                  where r.product_id = p.id and r.status = 'pending'),
      'last_rejected_change', (select jsonb_build_object('note', r.review_note, 'at', r.reviewed_at) from public.product_change_requests r
                  where r.product_id = p.id and r.status = 'rejected' order by r.reviewed_at desc nulls last limit 1),
      'images', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'path', i.storage_path, 'is_primary', i.is_primary, 'approved', i.approved)
                                           order by i.sort_order) from public.product_images i where i.product_id = p.id), '[]'::jsonb))
      order by p.created_at desc)
    from public.products p join public.categories c on c.id = p.category_id
    where p.shop_id = v_shop and p.status <> 'archived'), '[]'::jsonb);
end;
$$;

-- ------------------------------------------------------------ licences for the people already there
-- The owner (or the first person) is free; everyone else is charged from the 1st of next month.
do $$
declare
  s record;
begin
  for s in select distinct shop_id from public.partner_staff loop
    perform private.licence_sync(s.shop_id, (date_trunc('month', private.today_local()) + interval '1 month')::date);
  end loop;
end;
$$;

-- ------------------------------------------------------------ grants
revoke all on function public.bill_shop_licences() from public, anon, authenticated;
grant execute on function public.bill_shop_licences() to service_role;
revoke all on function public.admin_set_licence_price(uuid, numeric) from public, anon;
revoke all on function public.admin_bill_shop_month(uuid, date) from public, anon;
revoke all on function public.admin_billing(date) from public, anon;
revoke all on function public.admin_shop_billing(uuid) from public, anon;
revoke all on function public.merchant_billing() from public, anon;
revoke all on function public.merchant_team() from public, anon;
revoke all on function public.merchant_licence_price() from public, anon;
revoke all on function private.licence_sync_staff() from public;
revoke all on function private.licence_sync_profile() from public;
grant execute on function public.admin_set_licence_price(uuid, numeric) to authenticated;
grant execute on function public.admin_bill_shop_month(uuid, date) to authenticated;
grant execute on function public.admin_billing(date) to authenticated;
grant execute on function public.admin_shop_billing(uuid) to authenticated;
grant execute on function public.merchant_billing() to authenticated;
grant execute on function public.merchant_team() to authenticated;
grant execute on function public.merchant_licence_price() to authenticated;
revoke all on function public.merchant_products() from public, anon;
grant execute on function public.merchant_products() to authenticated;
