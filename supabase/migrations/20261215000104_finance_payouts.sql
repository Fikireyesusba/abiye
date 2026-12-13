-- =============================================================================
-- 0104 Finance: twice-a-month net payments to partner shops and couriers.
--   * Pay periods end on the 15th and on the last day of each month (Europe/Warsaw). A period can be
--     paid once it has ended. The payment covers unpaid earnings up to the end of the period, MINUS every
--     unpaid deduction recorded so far (refunds taken back from a shop, adjustments) — also those recorded
--     after the period ended — so returns / defects are settled before money is sent.
--   * Earnings of an order that is no longer completed (returned / cancelled afterwards) are HELD: not paid.
--   * Warnings: shop orders refunded to the customer without taking anything back from the shop.
--   * New permission finance.payouts (Super Admin; can be added to other permission sets): Admin → Finance
--     shows balances + bank accounts and records payments (amount must match the calculated net).
--   * Bank accounts of shops and couriers: table payee_banks (only finance.payouts can read it).
--   * The old "Mark as paid" functions (pay everything at once) are removed: payments go through Finance.
-- Needs 0103.
-- =============================================================================

insert into public.admin_permissions (key, description) values
  ('finance.payouts', 'Finance: see shop and courier balances and bank accounts, record net payments')
on conflict (key) do nothing;
insert into public.role_permissions (role_id, permission_key)
select r.id, 'finance.payouts' from public.admin_roles r where r.key = 'super_admin'
on conflict do nothing;

-- ------------------------------------------------------------ bank accounts
create table if not exists public.payee_banks (
  party          text not null check (party in ('shop', 'courier')),
  ref_id         uuid not null,
  bank_name      text not null check (char_length(bank_name) between 2 and 80),
  account_holder text not null check (char_length(account_holder) between 2 and 120),
  account_number text not null check (account_number ~ '^[0-9][0-9 -]{4,32}[0-9]$'),
  updated_by     uuid references auth.users(id) on delete set null default auth.uid(),
  updated_at     timestamptz not null default now(),
  primary key (party, ref_id)
);
alter table public.payee_banks enable row level security;
revoke all on public.payee_banks from anon, authenticated;
grant select on public.payee_banks to authenticated;
drop policy if exists payee_banks_read on public.payee_banks;
create policy payee_banks_read on public.payee_banks for select to authenticated
  using ((select private.has_permission('finance.payouts')));

alter table public.partner_payouts add column if not exists period_end date;
alter table public.partner_payouts add column if not exists bank_snapshot jsonb;
alter table public.courier_payouts add column if not exists period_end date;
alter table public.courier_payouts add column if not exists bank_snapshot jsonb;

-- ------------------------------------------------------------ periods
create or replace function private.period_end_for(p_day date)
returns date
language sql
immutable
set search_path = ''
as $$
  select case when extract(day from p_day) <= 15 then make_date(extract(year from p_day)::int, extract(month from p_day)::int, 15)
              else (date_trunc('month', p_day) + interval '1 month - 1 day')::date end;
$$;

-- The latest period that has ended (today's period is still running).
create or replace function private.last_closed_period()
returns date
language sql
stable
set search_path = ''
as $$
  select case when extract(day from d) <= 15 then (date_trunc('month', d) - interval '1 day')::date
              else make_date(extract(year from d)::int, extract(month from d)::int, 15) end
    from (select (now() at time zone 'Europe/Warsaw')::date as d) x;
$$;

create or replace function private.period_cutoff(p_end date)
returns timestamptz
language sql
immutable
set search_path = ''
as $$ select ((p_end + 1)::timestamp at time zone 'Europe/Warsaw'); $$;

create or replace function private.check_period(p_end date)
returns date
language plpgsql
stable
set search_path = ''
as $$
declare
  v date := coalesce(p_end, private.last_closed_period());
begin
  if v <> private.period_end_for(v) then perform private.app_error('invalid_request', 'period'); end if;
  if v > private.last_closed_period() then perform private.app_error('invalid_request', 'period not ended'); end if;
  return v;
end;
$$;

-- Unpaid rows a payment for this period settles: earnings up to the cutoff (order still completed) + every deduction.
create or replace function private.finance_shop_rows(p_shop uuid, p_cutoff timestamptz)
returns setof public.partner_earnings
language sql
stable
security definer
set search_path = ''
as $$
  select e.* from public.partner_earnings e left join public.orders o on o.id = e.order_id
   where e.shop_id = p_shop and e.payout_id is null
     and (e.amount_etb < 0 or (e.earned_at < p_cutoff and (e.order_id is null or o.status = 'completed')));
$$;
create or replace function private.finance_courier_rows(p_courier uuid, p_cutoff timestamptz)
returns setof public.courier_earnings
language sql
stable
security definer
set search_path = ''
as $$
  select e.* from public.courier_earnings e left join public.orders o on o.id = e.order_id
   where e.courier_id = p_courier and e.payout_id is null
     and (e.amount_etb < 0 or (e.earned_at < p_cutoff and (e.order_id is null or o.status = 'completed')));
$$;

-- ------------------------------------------------------------ Finance page
create or replace function public.admin_finance_overview(p_period_end date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_end date;
  v_cut timestamptz;
begin
  perform private.require_permission('finance.payouts');
  v_end := private.check_period(p_period_end);
  v_cut := private.period_cutoff(v_end);
  return jsonb_build_object(
    'period_end', v_end, 'period_start', case when extract(day from v_end) = 15 then date_trunc('month', v_end)::date else (date_trunc('month', v_end) + interval '15 days')::date end,
    'current_period_end', private.period_end_for((now() at time zone 'Europe/Warsaw')::date),
    'shops', coalesce((
      select jsonb_agg(x.j order by (x.j ->> 'due_etb')::numeric desc, x.j ->> 'name') from (
        select jsonb_build_object('id', s.id, 'name', s.name, 'is_active', s.is_active, 'sells', s.sells,
          'bank', (select jsonb_build_object('bank_name', b.bank_name, 'account_holder', b.account_holder, 'account_number', b.account_number)
                     from public.payee_banks b where b.party = 'shop' and b.ref_id = s.id),
          'due_etb', (select coalesce(sum(r.amount_etb), 0) from private.finance_shop_rows(s.id, v_cut) r),
          'deductions_etb', (select coalesce(sum(r.amount_etb), 0) from private.finance_shop_rows(s.id, v_cut) r where r.amount_etb < 0),
          'lines', (select coalesce(jsonb_agg(jsonb_build_object('order_number', r.order_number, 'kind', r.kind, 'amount_etb', r.amount_etb,
                      'earned_at', r.earned_at, 'reason', r.reason) order by r.earned_at), '[]'::jsonb)
                      from (select * from private.finance_shop_rows(s.id, v_cut) order by earned_at limit 200) r),
          'later_etb', (select coalesce(sum(e.amount_etb), 0) from public.partner_earnings e
                         where e.shop_id = s.id and e.payout_id is null and e.amount_etb > 0 and e.earned_at >= v_cut),
          'held', (select coalesce(jsonb_agg(e.order_number order by e.order_number), '[]'::jsonb) from public.partner_earnings e join public.orders o on o.id = e.order_id
                    where e.shop_id = s.id and e.payout_id is null and e.amount_etb > 0 and o.status <> 'completed'),
          'refund_warnings', (select coalesce(jsonb_agg(distinct o.order_number), '[]'::jsonb)
                               from public.order_shop_parts sp join public.orders o on o.id = sp.order_id
                              where sp.shop_id = s.id and sp.status = 'collected' and o.refunded_etb > 0 and sp.refunded_etb = 0
                                and exists (select 1 from public.partner_earnings e where e.order_id = o.id and e.shop_id = s.id and e.payout_id is null)),
          'last_payout', (select jsonb_build_object('amount_etb', p.amount_etb, 'paid_at', p.paid_at, 'period_end', p.period_end, 'reference', p.reference)
                            from public.partner_payouts p where p.shop_id = s.id order by p.paid_at desc limit 1)) as j
          from public.partner_shops s
         where s.is_active or exists (select 1 from public.partner_earnings e where e.shop_id = s.id and e.payout_id is null)) x), '[]'::jsonb),
    'couriers', coalesce((
      select jsonb_agg(x.j order by (x.j ->> 'due_etb')::numeric desc, x.j ->> 'name') from (
        select jsonb_build_object('id', p.id, 'name', p.full_name, 'member_id', private.member_of(p.id), 'is_active', p.is_active,
          'bank', (select jsonb_build_object('bank_name', b.bank_name, 'account_holder', b.account_holder, 'account_number', b.account_number)
                     from public.payee_banks b where b.party = 'courier' and b.ref_id = p.id),
          'due_etb', (select coalesce(sum(r.amount_etb), 0) from private.finance_courier_rows(p.id, v_cut) r),
          'deductions_etb', (select coalesce(sum(r.amount_etb), 0) from private.finance_courier_rows(p.id, v_cut) r where r.amount_etb < 0),
          'lines', (select coalesce(jsonb_agg(jsonb_build_object('order_number', r.order_number, 'kind', r.kind, 'amount_etb', r.amount_etb,
                      'earned_at', r.earned_at, 'reason', r.reason) order by r.earned_at), '[]'::jsonb)
                      from (select * from private.finance_courier_rows(p.id, v_cut) order by earned_at limit 200) r),
          'later_etb', (select coalesce(sum(e.amount_etb), 0) from public.courier_earnings e
                         where e.courier_id = p.id and e.payout_id is null and e.amount_etb > 0 and e.earned_at >= v_cut),
          'held', (select coalesce(jsonb_agg(e.order_number order by e.order_number), '[]'::jsonb) from public.courier_earnings e join public.orders o on o.id = e.order_id
                    where e.courier_id = p.id and e.payout_id is null and e.amount_etb > 0 and o.status <> 'completed'),
          'last_payout', (select jsonb_build_object('amount_etb', cp.amount_etb, 'paid_at', cp.paid_at, 'period_end', cp.period_end, 'reference', cp.reference)
                            from public.courier_payouts cp where cp.courier_id = p.id order by cp.paid_at desc limit 1)) as j
          from public.profiles p join public.admin_roles r on r.id = p.role_id and r.key = 'courier'
         where p.removed_at is null
           and (p.is_active or exists (select 1 from public.courier_earnings e where e.courier_id = p.id and e.payout_id is null))) x), '[]'::jsonb));
end;
$$;

create or replace function public.admin_finance_set_bank(p_party text, p_id uuid, p_bank_name text, p_account_holder text, p_account_number text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_number text := regexp_replace(btrim(coalesce(p_account_number, '')), '\s+', ' ', 'g');
begin
  perform private.require_permission('finance.payouts');
  if not private.mfa_verified() then perform private.app_error('forbidden'); end if;
  if p_party = 'shop' then
    if not exists (select 1 from public.partner_shops where id = p_id) then perform private.app_error('not_found'); end if;
  elsif p_party = 'courier' then
    if not exists (select 1 from public.profiles p join public.admin_roles r on r.id = p.role_id where p.id = p_id and r.key = 'courier') then perform private.app_error('not_found'); end if;
  else
    perform private.app_error('invalid_request');
  end if;
  if char_length(btrim(coalesce(p_bank_name, ''))) not between 2 and 80 or char_length(btrim(coalesce(p_account_holder, ''))) not between 2 and 120
     or v_number !~ '^[0-9][0-9 -]{4,32}[0-9]$' then
    perform private.app_error('invalid_request', 'bank');
  end if;
  insert into public.payee_banks (party, ref_id, bank_name, account_holder, account_number)
  values (p_party, p_id, btrim(p_bank_name), btrim(p_account_holder), v_number)
  on conflict (party, ref_id) do update set bank_name = excluded.bank_name, account_holder = excluded.account_holder,
    account_number = excluded.account_number, updated_by = (select auth.uid()), updated_at = now();
  perform private.audit('payee_bank_set', case when p_party = 'shop' then 'partner_shop' else 'profiles' end, p_id::text, null, null,
    jsonb_build_object('party', p_party, 'bank', btrim(p_bank_name), 'account_ending', right(regexp_replace(v_number, '\D', '', 'g'), 4),
      'name', case when p_party = 'shop' then (select name from public.partner_shops where id = p_id) else (select full_name from public.profiles where id = p_id) end));
end;
$$;

-- Record a payment that was made (bank transfer etc.). The amount must be the calculated net (protects against
-- paying twice or an amount that changed after the page was opened).
create or replace function public.admin_finance_pay(p_party text, p_id uuid, p_period_end date, p_amount numeric, p_reference text, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_end date;
  v_cut timestamptz;
  v_sum numeric(12,2);
  v_n integer;
  v_id uuid;
  v_ref text := nullif(btrim(coalesce(p_reference, '')), '');
  v_bank jsonb;
  v_name text;
begin
  perform private.require_permission('finance.payouts');
  if not private.mfa_verified() then perform private.app_error('forbidden'); end if;
  v_end := private.check_period(p_period_end);
  v_cut := private.period_cutoff(v_end);
  if v_ref is null or char_length(v_ref) not between 3 and 80 then perform private.app_error('invalid_request', 'reference'); end if;
  if char_length(coalesce(p_note, '')) > 300 then perform private.app_error('invalid_request', 'note'); end if;
  select jsonb_build_object('bank_name', b.bank_name, 'account_holder', b.account_holder, 'account_number', b.account_number) into v_bank
    from public.payee_banks b where b.party = p_party and b.ref_id = p_id;

  if p_party = 'shop' then
    select name into v_name from public.partner_shops where id = p_id for update;
    if v_name is null then perform private.app_error('not_found'); end if;
    perform 1 from public.partner_earnings where shop_id = p_id and payout_id is null for update;
    select coalesce(sum(amount_etb), 0), count(*) into v_sum, v_n from private.finance_shop_rows(p_id, v_cut);
    if v_n = 0 or v_sum <= 0 then perform private.app_error('invalid_amount', 'nothing to pay'); end if;
    if p_amount is distinct from v_sum then perform private.app_error('invalid_amount', 'changed'); end if;
    insert into public.partner_payouts (shop_id, amount_etb, orders, reference, note, period_end, bank_snapshot)
    values (p_id, v_sum, v_n, v_ref, nullif(btrim(coalesce(p_note, '')), ''), v_end, v_bank)
    returning id into v_id;
    update public.partner_earnings set payout_id = v_id where id in (select r.id from private.finance_shop_rows(p_id, v_cut) r);
    perform private.audit('finance_paid', 'partner_shop', p_id::text, null, null,
      jsonb_build_object('party', 'shop', 'name', v_name, 'amount_etb', v_sum, 'lines', v_n, 'period_end', v_end, 'reference', v_ref));
  elsif p_party = 'courier' then
    if not exists (select 1 from public.profiles p join public.admin_roles r on r.id = p.role_id where p.id = p_id and r.key = 'courier') then perform private.app_error('not_found'); end if;
    select full_name into v_name from public.profiles where id = p_id for update;
    perform 1 from public.courier_earnings where courier_id = p_id and payout_id is null for update;
    select coalesce(sum(amount_etb), 0), count(*) into v_sum, v_n from private.finance_courier_rows(p_id, v_cut);
    if v_n = 0 or v_sum <= 0 then perform private.app_error('invalid_amount', 'nothing to pay'); end if;
    if p_amount is distinct from v_sum then perform private.app_error('invalid_amount', 'changed'); end if;
    insert into public.courier_payouts (courier_id, amount_etb, deliveries, reference, note, period_end, bank_snapshot)
    values (p_id, v_sum, v_n, v_ref, nullif(btrim(coalesce(p_note, '')), ''), v_end, v_bank)
    returning id into v_id;
    update public.courier_earnings set payout_id = v_id where id in (select r.id from private.finance_courier_rows(p_id, v_cut) r);
    perform private.notify_courier(p_id, 'payout', 'Payment sent: ' || v_sum || ' ETB',
      'For your deliveries up to ' || to_char(v_end, 'DD Mon YYYY') || ' · ref ' || v_ref, null);
    perform private.audit('finance_paid', 'profiles', p_id::text, null, null,
      jsonb_build_object('party', 'courier', 'name', v_name, 'courier_user_id', private.member_of(p_id), 'amount_etb', v_sum, 'lines', v_n,
                         'period_end', v_end, 'reference', v_ref));
  else
    perform private.app_error('invalid_request');
  end if;
  return jsonb_build_object('payout_id', v_id, 'amount_etb', v_sum, 'lines', v_n, 'period_end', v_end);
end;
$$;

-- Business app / courier app: when the next payment comes.
create or replace function public.payout_schedule()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('current_period_end', private.period_end_for((now() at time zone 'Europe/Warsaw')::date),
                            'last_closed_period', private.last_closed_period());
$$;

-- Old "pay everything now" functions: replaced by Finance.
drop function if exists public.admin_pay_partner(uuid, text, text);
drop function if exists public.admin_pay_courier(uuid, text, text);

revoke all on function private.period_end_for(date) from public;
revoke all on function private.last_closed_period() from public;
revoke all on function private.period_cutoff(date) from public;
revoke all on function private.check_period(date) from public;
revoke all on function private.finance_shop_rows(uuid, timestamptz) from public;
revoke all on function private.finance_courier_rows(uuid, timestamptz) from public;
revoke all on function public.admin_finance_overview(date) from public, anon;
revoke all on function public.admin_finance_set_bank(text, uuid, text, text, text) from public, anon;
revoke all on function public.admin_finance_pay(text, uuid, date, numeric, text, text) from public, anon;
revoke all on function public.payout_schedule() from public, anon;
grant execute on function public.admin_finance_overview(date) to authenticated;
grant execute on function public.admin_finance_set_bank(text, uuid, text, text, text) to authenticated;
grant execute on function public.admin_finance_pay(text, uuid, date, numeric, text, text) to authenticated;
grant execute on function public.payout_schedule() to authenticated;
