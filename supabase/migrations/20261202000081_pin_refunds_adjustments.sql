-- =============================================================================
-- 0081 DELIVERY PIN AT PAYMENT, REFUNDS, EARNING ADJUSTMENTS
--   * The customer's delivery / pickup PIN is made as soon as the payment is verified (not only when a courier
--     is assigned), so the customer always has it before the courier asks for it.
--   * Refunds (Super Admin, permission refunds.manage): full or partial money back on a paid order — wrong item,
--     damaged, missing item, not delivered, late, cancelled, other — paid by bank transfer, cash, to the customer's
--     balance (credited at once) or other. The order keeps refunded_etb (it stays "paid");
--     revenue figures show refunds and net revenue (paid − refunds). Customer email, Telegram, Activity log, Excel.
--   * Courier / partner-shop earning adjustments (Super Admin): a + bonus or − deduction with a reason (optionally
--     about an order). Counted in "to pay" and settled with the next payout; not counted as deliveries.
-- =============================================================================

-- ------------------------------------------------------------ PIN at payment
create or replace function private.delivery_pin_at_payment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.payment_status = 'verified' and new.delivery_code is null
     and (new.fulfillment_method = 'delivery' or new.partner_shop_id is not null) then
    new.delivery_code := lpad((floor(random() * 10000))::int::text, 4, '0');
  end if;
  return new;
end;
$$;
revoke all on function private.delivery_pin_at_payment() from public;
create trigger orders_delivery_pin before update of payment_status on public.orders
  for each row execute function private.delivery_pin_at_payment();
update public.orders set delivery_code = lpad((floor(random() * 10000))::int::text, 4, '0')
 where delivery_code is null and payment_status = 'verified' and status in ('confirmed', 'processing', 'out_for_delivery', 'ready_for_pickup')
   and (fulfillment_method = 'delivery' or partner_shop_id is not null);

-- ------------------------------------------------------------ refunds
insert into public.admin_permissions (key, description) values ('refunds.manage', 'Refund customers (money back on paid orders); adjust courier / shop earnings')
on conflict (key) do nothing;
insert into public.role_permissions (role_id, permission_key)
select r.id, 'refunds.manage' from public.admin_roles r where r.key = 'super_admin' on conflict do nothing;

alter table public.orders add column if not exists refunded_etb numeric(12,2) not null default 0 check (refunded_etb >= 0);

create table public.order_refunds (
  id          uuid primary key default gen_random_uuid(),
  order_id    uuid not null references public.orders(id) on delete restrict,
  amount_etb  numeric(12,2) not null check (amount_etb > 0),
  method      text not null check (method in ('bank_transfer', 'cash', 'wallet', 'other')),
  reason_kind text not null check (reason_kind in ('wrong_item', 'damaged', 'missing_item', 'not_delivered', 'late', 'cancelled', 'other')),
  reason      text not null check (char_length(reason) between 3 and 500),
  reference   text check (char_length(reference) <= 80),
  created_by  uuid references auth.users(id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now()
);
create index order_refunds_order_idx on public.order_refunds (order_id);
create index order_refunds_created_idx on public.order_refunds (created_at desc);
alter table public.order_refunds enable row level security;
revoke all on public.order_refunds from anon, authenticated;
grant select on public.order_refunds to authenticated;
create policy order_refunds_read on public.order_refunds for select to authenticated
  using ((select private.has_permission('refunds.manage')) or (select private.has_permission('payments.view'))
         or exists (select 1 from public.orders o where o.id = order_id and o.user_id = (select auth.uid())));

create or replace function public.admin_refund_order(p_order_id uuid, p_amount numeric, p_method text, p_reason_kind text, p_reason text, p_reference text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.orders;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_left numeric;
  v_id uuid;
  v_bal numeric;
begin
  perform private.require_permission('refunds.manage');
  if coalesce(private.current_role_key(), '') <> 'super_admin' or not private.mfa_verified() then perform private.app_error('forbidden'); end if;
  select * into v from public.orders where id = p_order_id for update;
  if not found then perform private.app_error('not_found'); end if;
  if v.payment_status <> 'verified' then perform private.app_error('invalid_request', 'not paid'); end if;
  v_left := v.total_etb - v.refunded_etb;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) or p_amount > v_left then perform private.app_error('invalid_amount'); end if;
  if p_method not in ('bank_transfer', 'cash', 'wallet', 'other')
     or p_reason_kind not in ('wrong_item', 'damaged', 'missing_item', 'not_delivered', 'late', 'cancelled', 'other') then
    perform private.app_error('invalid_request');
  end if;
  if char_length(v_reason) not between 3 and 500 then perform private.app_error('invalid_reason'); end if;
  if p_method = 'wallet' then
    if v.user_id is null then perform private.app_error('invalid_request', 'no account'); end if;
    perform 1 from public.customer_accounts where id = v.user_id for update;
    if (select coalesce(wallet_balance_etb, 0) from public.customer_accounts where id = v.user_id) + p_amount > private.wallet_max() then
      perform private.app_error('wallet_limit');
    end if;
    v_bal := private.wallet_post(v.user_id, p_amount, 'refund', null, v.id, left('Refund for ' || v.order_number || ': ' || v_reason, 500));
  end if;
  insert into public.order_refunds (order_id, amount_etb, method, reason_kind, reason, reference)
  values (v.id, p_amount, p_method, p_reason_kind, v_reason, nullif(btrim(coalesce(p_reference, '')), ''))
  returning id into v_id;
  -- The order stays "paid" (revenue = paid orders − refunds everywhere, so nothing is counted twice).
  update public.orders set refunded_etb = refunded_etb + p_amount where id = v.id returning * into v;
  perform private.audit('order_refunded', 'order', v.id::text, null, null,
    jsonb_build_object('order_number', v.order_number, 'amount_etb', p_amount, 'method', p_method, 'reason_kind', p_reason_kind, 'reason', v_reason,
                       'refunded_total_etb', v.refunded_etb, 'customer_user_id', private.member_of(v.user_id)));
  perform private.enqueue_notification('order_refunded', 'refund:' || v_id,
    jsonb_build_object('order_id', v.id, 'order_number', v.order_number, 'amount_etb', p_amount, 'method', p_method, 'reason_kind', p_reason_kind,
      'reason', v_reason, 'refunded_total_etb', v.refunded_etb, 'total_etb', v.total_etb, 'user_id', private.member_of(v.user_id),
      'by_user_id', private.member_of((select auth.uid())), 'at', now()));
  if v.user_id is not null then
    perform private.enqueue_customer_email('customer_order_refunded', 'email:refund:' || v_id, v.user_id,
      jsonb_build_object('order_id', v.id, 'order_number', v.order_number, 'amount_etb', p_amount, 'method', p_method, 'locale', v.locale));
  end if;
  return jsonb_build_object('refund_id', v_id, 'refunded_total_etb', v.refunded_etb, 'fully_refunded', v.refunded_etb >= v.total_etb, 'balance_etb', v_bal);
end;
$$;
revoke all on function public.admin_refund_order(uuid, numeric, text, text, text, text) from public, anon;
grant execute on function public.admin_refund_order(uuid, numeric, text, text, text, text) to authenticated;

-- Refunds in a period (page, Excel, net revenue).
create or replace function public.admin_refunds(p_from timestamptz, p_to timestamptz)
returns table (refunded_at timestamptz, order_id uuid, order_number text, customer_user_id text, order_total_etb numeric, amount_etb numeric,
               method text, reason_kind text, reason text, reference text, by_user_id text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (private.has_permission('refunds.manage') or private.has_permission('analytics.view')) then perform private.app_error('forbidden'); end if;
  return query
    select r.created_at, o.id, o.order_number::text, private.member_of(o.user_id), o.total_etb, r.amount_etb, r.method, r.reason_kind, r.reason, r.reference,
           private.member_of(r.created_by)
      from public.order_refunds r join public.orders o on o.id = r.order_id
     where r.created_at >= p_from and r.created_at < p_to
     order by r.created_at desc
     limit 5000;
end;
$$;
revoke all on function public.admin_refunds(timestamptz, timestamptz) from public, anon;
grant execute on function public.admin_refunds(timestamptz, timestamptz) to authenticated;

-- ------------------------------------------------------------ courier / partner-shop earning adjustments
alter table public.courier_earnings alter column order_id drop not null;
alter table public.courier_earnings add column if not exists kind text not null default 'delivery' check (kind in ('delivery', 'adjustment'));
alter table public.courier_earnings add column if not exists reason text check (char_length(reason) <= 300);
alter table public.courier_earnings add column if not exists created_by uuid references auth.users(id) on delete set null;
alter table public.courier_earnings drop constraint if exists courier_earnings_amount_etb_check;
alter table public.courier_earnings add constraint courier_earnings_amount_etb_check
  check ((kind = 'delivery' and amount_etb >= 0 and order_id is not null) or (kind = 'adjustment' and amount_etb <> 0 and order_id is null and reason is not null));
alter table public.partner_earnings alter column order_id drop not null;
alter table public.partner_earnings add column if not exists kind text not null default 'delivery' check (kind in ('delivery', 'adjustment'));
alter table public.partner_earnings add column if not exists reason text check (char_length(reason) <= 300);
alter table public.partner_earnings add column if not exists created_by uuid references auth.users(id) on delete set null;
alter table public.partner_earnings drop constraint if exists partner_earnings_amount_etb_check;
alter table public.partner_earnings add constraint partner_earnings_amount_etb_check
  check ((kind = 'delivery' and amount_etb >= 0 and order_id is not null) or (kind = 'adjustment' and amount_etb <> 0 and order_id is null and reason is not null));

-- p_party 'courier' (p_id = courier profile) or 'partner' (p_id = shop). Positive = bonus, negative = deduction.
create or replace function public.admin_adjust_earning(p_party text, p_id uuid, p_amount numeric, p_reason text, p_order_number text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text := btrim(coalesce(p_reason, ''));
  v_label text := coalesce(nullif(upper(btrim(coalesce(p_order_number, ''))), ''), 'ADJUSTMENT');
begin
  perform private.require_permission('refunds.manage');
  if coalesce(private.current_role_key(), '') <> 'super_admin' or not private.mfa_verified() then perform private.app_error('forbidden'); end if;
  if p_amount is null or p_amount = 0 or abs(p_amount) > 100000 or p_amount <> round(p_amount, 2) then perform private.app_error('invalid_amount'); end if;
  if char_length(v_reason) not between 3 and 300 then perform private.app_error('invalid_reason'); end if;
  if char_length(v_label) > 40 then perform private.app_error('invalid_request'); end if;
  if p_party = 'courier' then
    if not exists (select 1 from public.profiles p join public.admin_roles r on r.id = p.role_id where p.id = p_id and r.key = 'courier') then perform private.app_error('not_found'); end if;
    insert into public.courier_earnings (courier_id, order_id, order_number, amount_etb, kind, reason, created_by)
    values (p_id, null, v_label, p_amount, 'adjustment', v_reason, (select auth.uid()));
    perform private.notify_courier(p_id, 'payout', case when p_amount > 0 then 'Bonus: +' else 'Deduction: ' end || p_amount || ' ETB', left(v_reason, 500), null);
  elsif p_party = 'partner' then
    if not exists (select 1 from public.partner_shops where id = p_id) then perform private.app_error('not_found'); end if;
    insert into public.partner_earnings (shop_id, order_id, order_number, amount_etb, kind, reason, created_by)
    values (p_id, null, v_label, p_amount, 'adjustment', v_reason, (select auth.uid()));
  else
    perform private.app_error('invalid_request');
  end if;
  perform private.audit('earning_adjusted', case when p_party = 'courier' then 'courier' else 'partner_shop' end, p_id::text, null, null,
    jsonb_build_object('amount_etb', p_amount, 'reason', v_reason, 'about', v_label,
      'courier_user_id', case when p_party = 'courier' then private.member_of(p_id) end,
      'shop', case when p_party = 'partner' then (select name from public.partner_shops where id = p_id) end));
end;
$$;
revoke all on function public.admin_adjust_earning(text, uuid, numeric, text, text) from public, anon;
grant execute on function public.admin_adjust_earning(text, uuid, numeric, text, text) to authenticated;

-- Counts of deliveries / collected orders leave adjustments out (sums include them).
create or replace function public.courier_me()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_day timestamptz := date_trunc('day', now() at time zone 'Europe/Warsaw') at time zone 'Europe/Warsaw';
  v_month timestamptz := date_trunc('month', now() at time zone 'Europe/Warsaw') at time zone 'Europe/Warsaw';
begin
  perform private.require_permission('deliveries.own');
  return (
    select jsonb_build_object(
      'full_name', p.full_name, 'member_id', private.member_of(v_uid), 'email', (select email from auth.users where id = v_uid),
      'phone', cp.phone, 'vehicle', cp.vehicle, 'vehicle_make', cp.vehicle_make, 'vehicle_model', cp.vehicle_model, 'plate_number', cp.plate_number,
      'licence_expiry', cp.licence_expiry, 'insurance_expiry', cp.insurance_expiry,
      'on_duty', coalesce(cp.on_duty, false), 'on_duty_since', cp.on_duty_since,
      'cities', coalesce((select jsonb_agg(jsonb_build_object('id', z.id, 'name', z.name_en) order by z.name_en) from public.delivery_zones z
                           where z.id = any(coalesce(cp.available_zone_ids, '{}'))), '[]'::jsonb),
      'ringtone_path', private.setting('courier') ->> 'ringtone_path',
      'today_delivered', (select count(*) from public.courier_earnings e where e.kind = 'delivery' and e.courier_id = v_uid and e.earned_at >= v_day),
      'today_etb', (select coalesce(sum(amount_etb), 0) from public.courier_earnings e where e.courier_id = v_uid and e.earned_at >= v_day),
      'month_etb', (select coalesce(sum(amount_etb), 0) from public.courier_earnings e where e.courier_id = v_uid and e.earned_at >= v_month),
      'unpaid_etb', (select coalesce(sum(amount_etb), 0) from public.courier_earnings e where e.courier_id = v_uid and e.payout_id is null),
      'total_delivered', (select count(*) from public.courier_earnings e where e.kind = 'delivery' and e.courier_id = v_uid),
      'unread', (select count(*) from public.courier_notifications n where n.courier_id = v_uid and n.read_at is null),
      'latest_unread_assigned', (select max(n.id) from public.courier_notifications n where n.courier_id = v_uid and n.read_at is null and n.kind = 'assigned'),
      'active', (select count(*) from public.orders o where o.courier_id = v_uid and o.status in ('confirmed', 'processing', 'out_for_delivery')))
    from public.profiles p left join public.courier_profiles cp on cp.profile_id = p.id
    where p.id = v_uid);
end;
$$;

drop function if exists public.admin_couriers();
create function public.admin_couriers()
returns table (id uuid, member_id text, full_name text, email text, is_active boolean, phone text, vehicle text, vehicle_make text,
               vehicle_model text, plate_number text, insurance_company text, insurance_policy text, insurance_expiry date,
               licence_number text, licence_expiry date, on_duty boolean, on_duty_since timestamptz, zone_ids uuid[], cities text,
               active_deliveries bigint, delivered_month bigint, delivered_total bigint, failed_month bigint, declined_month bigint,
               unpaid_etb numeric, last_delivered_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_month timestamptz := date_trunc('month', now() at time zone 'Europe/Warsaw') at time zone 'Europe/Warsaw';
  v_full boolean := private.has_permission('couriers.manage');
begin
  if not (v_full or private.has_permission('orders.manage')) then perform private.app_error('forbidden'); end if;
  return query
    select p.id, private.member_of(p.id), p.full_name, u.email::text, p.is_active, cp.phone, cp.vehicle,
           case when v_full then cp.vehicle_make end, case when v_full then cp.vehicle_model end, cp.plate_number,
           case when v_full then cp.insurance_company end, case when v_full then cp.insurance_policy end, case when v_full then cp.insurance_expiry end,
           case when v_full then cp.licence_number end, case when v_full then cp.licence_expiry end,
           coalesce(cp.on_duty, false), cp.on_duty_since, coalesce(cp.available_zone_ids, '{}'),
           (select string_agg(z.name_en, ', ' order by z.name_en) from public.delivery_zones z where z.id = any(coalesce(cp.available_zone_ids, '{}'))),
           (select count(*) from public.orders o where o.courier_id = p.id and o.status in ('confirmed', 'processing', 'out_for_delivery')),
           (select count(*) from public.courier_earnings e where e.kind = 'delivery' and e.courier_id = p.id and e.earned_at >= v_month),
           (select count(*) from public.courier_earnings e where e.kind = 'delivery' and e.courier_id = p.id),
           (select count(*) from public.audit_logs a where a.actor_id = p.id and a.action = 'delivery_failed' and a.created_at >= v_month),
           (select count(*) from public.audit_logs a where a.actor_id = p.id and a.action = 'delivery_declined' and a.created_at >= v_month),
           case when v_full then (select coalesce(sum(e.amount_etb), 0) from public.courier_earnings e where e.courier_id = p.id and e.payout_id is null) end,
           (select max(e.earned_at) from public.courier_earnings e where e.courier_id = p.id)
      from public.profiles p
      join public.admin_roles r on r.id = p.role_id and r.key = 'courier'
      join auth.users u on u.id = p.id
      left join public.courier_profiles cp on cp.profile_id = p.id
     where p.removed_at is null
     order by coalesce(cp.on_duty, false) desc, p.full_name;
end;
$$;
revoke all on function public.admin_couriers() from public, anon;
grant execute on function public.admin_couriers() to authenticated;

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

create or replace function public.admin_partner_shops()
returns table (id uuid, name text, zone_id uuid, city text, address_line text, landmark text, phone text, opening_hours text, map_url text,
               handling_fee_etb numeric, is_active boolean, staff text, staff_count bigint, incoming bigint, at_shop bigint,
               collected_month bigint, unpaid_etb numeric, last_collected_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_month timestamptz := date_trunc('month', now() at time zone 'Europe/Warsaw') at time zone 'Europe/Warsaw';
  v_full boolean := private.has_permission('partners.manage');
begin
  if not (v_full or private.has_permission('orders.manage')) then perform private.app_error('forbidden'); end if;
  return query
    select s.id, s.name, s.zone_id, z.name_en, s.address_line, s.landmark, s.phone, s.opening_hours, s.map_url,
           case when v_full then s.handling_fee_etb end, s.is_active,
           (select string_agg(p.full_name, ', ' order by p.full_name) from public.partner_staff ps join public.profiles p on p.id = ps.profile_id
             where ps.shop_id = s.id and p.removed_at is null),
           (select count(*) from public.partner_staff ps join public.profiles p on p.id = ps.profile_id where ps.shop_id = s.id and p.is_active and p.removed_at is null),
           (select count(*) from public.orders o where o.partner_shop_id = s.id and o.status = 'out_for_delivery'),
           (select count(*) from public.orders o where o.partner_shop_id = s.id and o.status = 'ready_for_pickup'),
           (select count(*) from public.partner_earnings e where e.kind = 'delivery' and e.shop_id = s.id and e.earned_at >= v_month),
           case when v_full then (select coalesce(sum(e.amount_etb), 0) from public.partner_earnings e where e.shop_id = s.id and e.payout_id is null) end,
           (select max(e.earned_at) from public.partner_earnings e where e.shop_id = s.id)
      from public.partner_shops s join public.delivery_zones z on z.id = s.zone_id
     order by s.is_active desc, z.name_en, s.name;
end;
$$;

-- Excel kind 'refunds'
create or replace function public.admin_log_export(p_kind text, p_metadata jsonb default '{}'::jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Excel downloads are for the Super Admin only.
  if coalesce(private.current_role_key(), '') <> 'super_admin' or not private.mfa_verified() then perform private.app_error('forbidden'); end if;
  if p_kind = 'orders' then perform private.require_permission('orders.view_all');
  elsif p_kind = 'activity' then perform private.require_permission('audit.view');
  elsif p_kind = 'payments' then perform private.require_permission('payments.view');
  elsif p_kind = 'sales' then perform private.require_permission('analytics.view');
  elsif p_kind = 'all' then perform private.require_permission('data.manage');
  elsif p_kind = 'notifications' then perform private.require_permission('settings.manage');
  elsif p_kind = 'users' then perform private.require_permission('security.manage');
  elsif p_kind = 'support' then perform private.require_permission('support.view');
  elsif p_kind = 'customers' then perform private.require_permission('customers.view');
  elsif p_kind = 'products' then perform private.require_permission('products.view');
  elsif p_kind = 'wallet' then perform private.require_permission('wallet.manage');
  elsif p_kind = 'printing' then perform private.require_permission('printing.view');
  elsif p_kind = 'kpi' then perform private.require_permission('kpi.view');
  elsif p_kind = 'promotions' then perform private.require_permission('promotions.manage');
  elsif p_kind = 'courier_orders' then perform private.require_permission('couriers.manage');
  elsif p_kind = 'partner_orders' then perform private.require_permission('partners.manage');
  elsif p_kind = 'refunds' then perform private.require_permission('refunds.manage');
  else perform private.app_error('invalid_request');
  end if;
  if p_metadata is null or jsonb_typeof(p_metadata) <> 'object' or length(p_metadata::text) > 2000 then
    perform private.app_error('invalid_request');
  end if;
  perform private.audit('export_' || p_kind, 'export', null, null, null, p_metadata);
end;
$$;

-- Grafana: refunds today / this month
create or replace function public.metrics_snapshot()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with t as (
    select date_trunc('day', now() at time zone 'Europe/Warsaw') at time zone 'Europe/Warsaw' as day,
           date_trunc('month', now() at time zone 'Europe/Warsaw') at time zone 'Europe/Warsaw' as month
  )
  select jsonb_build_object(
    'orders_by_status', (select coalesce(jsonb_object_agg(s, n), '{}'::jsonb) from (
        select status::text as s, count(*) as n from public.orders
         where status not in ('completed', 'cancelled', 'expired') or updated_at >= (select day from t) group by 1) x),
    'orders_paid_today', (select count(*) from public.orders where payment_verified_at >= (select day from t)),
    'orders_created_today', (select count(*) from public.orders where created_at >= (select day from t)),
    'orders_completed_today', (select count(*) from public.orders where status = 'completed' and updated_at >= (select day from t)),
    'orders_cancelled_today', (select count(*) from public.orders where status = 'cancelled' and cancelled_at >= (select day from t)),
    'revenue_today_etb', (select coalesce(sum(total_etb), 0) from public.orders where payment_status = 'verified' and payment_verified_at >= (select day from t)),
    'revenue_month_etb', (select coalesce(sum(total_etb), 0) from public.orders where payment_status = 'verified' and payment_verified_at >= (select month from t)),
    'refunds_today_etb', (select coalesce(sum(amount_etb), 0) from public.order_refunds where created_at >= (select day from t)),
    'refunds_month_etb', (select coalesce(sum(amount_etb), 0) from public.order_refunds where created_at >= (select month from t)),
    'payments_pending', (select count(*) from public.payment_submissions where status = 'pending'),
    'payments_oldest_pending_minutes', (select coalesce(extract(epoch from now() - min(submitted_at)) / 60, 0)::int from public.payment_submissions where status = 'pending'),
    'topups_pending', (select count(*) from public.wallet_topups where status = 'pending'),
    'deliveries', (select jsonb_build_object(
        'waiting_courier', count(*) filter (where status in ('confirmed', 'processing') and courier_id is null),
        'to_pick_up', count(*) filter (where status in ('confirmed', 'processing') and courier_id is not null),
        'on_the_way', count(*) filter (where status = 'out_for_delivery'),
        'at_partner_shops', count(*) filter (where status = 'ready_for_pickup' and partner_shop_id is not null),
        'locked', count(*) filter (where status in ('out_for_delivery', 'ready_for_pickup') and (delivery_code_tries >= 5 or handoff_tries >= 5)))
        from public.orders where payment_status = 'verified' and (fulfillment_method = 'delivery' or partner_shop_id is not null)
          and status in ('confirmed', 'processing', 'out_for_delivery', 'ready_for_pickup')),
    'deliveries_late', (select coalesce(jsonb_object_agg(kind, n), '{}'::jsonb) from (select kind, count(*) as n from private.delivery_overdue() group by 1) x),
    'delivered_today', (select count(*) from public.orders where status = 'completed' and delivered_at >= (select day from t)),
    'couriers_online', (select count(*) from public.courier_profiles cp join public.profiles p on p.id = cp.profile_id and p.is_active where cp.on_duty),
    'couriers_active', (select count(*) from public.profiles p join public.admin_roles r on r.id = p.role_id and r.key = 'courier' where p.is_active and p.removed_at is null),
    'wrong_pins_today', (select count(*) from public.audit_logs where action = 'pin_wrong' and created_at >= (select day from t)),
    'printing_jobs', (select coalesce(jsonb_object_agg(s, n), '{}'::jsonb) from (
        select status::text as s, count(*) as n from public.printing_jobs where status not in ('completed', 'cancelled') group by 1) x),
    'support_open', (select count(*) from public.support_tickets where status in ('open', 'in_progress')),
    'accounts_pending_approval', (select count(*) from public.customer_accounts where approval_status = 'pending'),
    'signups_today', (select count(*) from public.customer_accounts where created_at >= (select day from t)),
    'customers_total', (select count(*) from public.customer_accounts),
    'products_active', (select count(*) from public.products where status = 'active'),
    'products_low_stock', (select count(*) from public.products where status = 'active' and track_inventory and stock_quantity > 0 and stock_quantity <= low_stock_threshold),
    'products_out_of_stock', (select count(*) from public.products where status = 'active' and track_inventory and stock_quantity <= 0),
    'notifications_24h', (select coalesce(jsonb_object_agg(s, n), '{}'::jsonb) from (
        select status::text as s, count(*) as n from public.notifications_outbox where created_at > now() - interval '24 hours' group by 1) x),
    'notifications_backlog', (select count(*) from public.notifications_outbox where status in ('pending', 'failed') and created_at < now() - interval '10 minutes'),
    'security_events_24h', (select coalesce(jsonb_object_agg(kind, n), '{}'::jsonb) from (
        select kind, count(*) as n from public.security_events where created_at > now() - interval '24 hours' group by 1) x),
    'upload_scans_24h', (select coalesce(jsonb_object_agg(result, n), '{}'::jsonb) from (
        select result, count(*) as n from public.upload_scans where created_at > now() - interval '24 hours' group by 1) x),
    'documents_expiring_30d', (select count(*) from private.expiring_items(30) where expires_on >= current_date),
    'documents_expired', (select count(*) from private.expiring_items(0) where expires_on < current_date),
    'cron_last_run_age_seconds', (select coalesce(jsonb_object_agg(name, extract(epoch from now() - last_run_at)::int), '{}'::jsonb) from public.cron_runs),
    'cron_last_ok', (select coalesce(jsonb_object_agg(name, case when last_ok then 1 else 0 end), '{}'::jsonb) from public.cron_runs),
    'monitor_last_scan_age_seconds', coalesce(extract(epoch from now() - nullif(private.setting('delivery_monitor') ->> 'last_scan_at', '')::timestamptz)::int, -1),
    'database_size_bytes', pg_database_size(current_database()),
    'at', now())
$$;
revoke all on function public.metrics_snapshot() from public, anon, authenticated;
grant execute on function public.metrics_snapshot() to service_role;

-- Reset test data also clears refunds (before the orders they point to).
create or replace function public.admin_reset_test_data(p_confirm text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_counts jsonb;
  n_orders int; n_jobs int; n_customers int; n_accounts int; n_topups int; n_reviews int; n_audit int;
begin
  perform private.require_permission('data.manage');
  if p_confirm is distinct from public.admin_reset_phrase() then
    perform private.app_error('invalid_request', 'confirmation');
  end if;
  if not exists (select 1 from public.audit_logs where action = 'export_all' and actor_id = v_uid and created_at > now() - interval '30 minutes') then
    perform private.app_error('invalid_request', 'export_first');
  end if;
  -- One reset at a time.
  perform pg_advisory_xact_lock(hashtext('admin_reset_test_data'));

  select count(*) into n_orders from public.orders;
  select count(*) into n_jobs from public.printing_jobs;
  select count(*) into n_customers from public.customers;
  select count(*) into n_accounts from auth.users u where not exists (select 1 from public.profiles p where p.id = u.id);
  select count(*) into n_topups from public.wallet_topups;
  select count(*) into n_reviews from public.product_reviews;

  perform set_config('app.data_reset', 'on', true);
  perform set_config('app.audit_purge', 'on', true);

  -- ("where true": Supabase refuses DELETE without WHERE on API calls)
  delete from public.inventory_movements where order_id is not null;   -- stock levels stay as they are now
  delete from public.wallet_ledger where true;
  delete from public.wallet_topups where true;
  delete from public.product_reviews where true;
  delete from public.stock_alerts where true;
  delete from public.customer_carts where true;
  delete from public.push_subscriptions where true;
  delete from public.courier_notifications where true;  -- courier app (0070): before the orders they point to
  delete from public.courier_earnings where true;
  delete from public.courier_payouts where true;
  delete from public.partner_earnings where true;     -- partner shops (0073)
  delete from public.partner_payouts where true;
  delete from public.order_refunds where true;       -- refunds (0081): before the orders
  delete from public.orders where true;                -- items, payments, history, notes
  delete from public.printing_jobs where true;         -- files, history
  delete from public.customers where true;             -- addresses
  delete from public.notifications_outbox where true;
  delete from public.rate_limits where true;
  delete from public.security_events where true;
  -- Before the accounts: their activity entries would otherwise need an (forbidden) update.
  delete from public.audit_logs where action not in ('audit_cleared', 'data_reset');
  get diagnostics n_audit = row_count;
  -- Customer sign-in accounts (staff are kept).
  delete from auth.users u where not exists (select 1 from public.profiles p where p.id = u.id);

  -- New numbering for the real shop.
  alter sequence public.order_number_seq restart with 10001;
  alter sequence public.print_job_number_seq restart with 10001;
  alter sequence public.wallet_topup_number_seq restart with 1001;

  perform set_config('app.data_reset', 'off', true);
  perform set_config('app.audit_purge', 'off', true);

  v_counts := jsonb_build_object('orders', n_orders, 'printing_jobs', n_jobs, 'customers', n_customers, 'customer_accounts', n_accounts,
                                 'wallet_topups', n_topups, 'reviews', n_reviews, 'activity_entries', n_audit, 'reset_at', now());
  perform private.audit('data_reset', 'data', null, null, null, v_counts);
  return v_counts;
end;
$$;
