-- 0137: Online payment — the gaps closed before it can be switched on (still OFF; nothing changes for customers today).
--   * Test mode is for testers only: while the provider runs on test keys, "Pay online" is offered ONLY to the customer
--     accounts (emails) the Super Admin lists. Everyone else keeps bank transfer (no free orders with a public test card).
--   * Staff resolve "needs review" online payments (payments.verify): "Confirm" (order confirmed, a receipt still waiting
--     is closed as "paid online instead") or "Refunded" (money returned through the provider's dashboard). A note is required.
--   * Sales report: online payments are counted (paid online, money in, by day, cancelled after payment).
--   * online_payment_for_me(): may this signed-in customer pay online now?
-- Re-runnable.

alter table public.online_payment_settings add column if not exists test_emails text[] not null default '{}';
alter table public.online_payment_settings drop constraint if exists online_payment_test_emails_max;
alter table public.online_payment_settings add constraint online_payment_test_emails_max check (cardinality(test_emails) <= 20);

alter table public.payment_transactions add column if not exists resolved_by uuid references auth.users(id) on delete set null;
alter table public.payment_transactions add column if not exists resolved_at timestamptz;
alter table public.payment_transactions add column if not exists resolution_note text check (char_length(resolution_note) <= 300);
alter table public.payment_transactions drop constraint if exists payment_transactions_status_check;
alter table public.payment_transactions add constraint payment_transactions_status_check
  check (status in ('created', 'paid', 'failed', 'cancelled', 'needs_review', 'refunded'));

-- ---- may this customer pay online now? (on, a provider, and — in test mode — a listed tester)
create or replace function private.online_payment_open_for(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select s.enabled and s.provider <> 'none'
       and (not s.test_mode or lower((select u.email from auth.users u where u.id = p_user)) = any (s.test_emails))
      from public.online_payment_settings s where s.id), false)
$$;
revoke all on function private.online_payment_open_for(uuid) from public, anon, authenticated;

create or replace function public.online_payment_for_me()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null and private.online_payment_open_for((select auth.uid()))
$$;
revoke all on function public.online_payment_for_me() from public, anon;
grant execute on function public.online_payment_for_me() to authenticated;

-- ---- Super Admin: the testers (customer emails) who see "Pay online" in test mode
create or replace function public.admin_set_online_payment_testers(p_emails text[])
returns text[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old  text[];
  v_list text[];
begin
  if private.current_role_key() is distinct from 'super_admin' then perform private.app_error('forbidden'); end if;
  select coalesce(array_agg(distinct e order by e), '{}') into v_list
    from (select lower(btrim(x)) as e from unnest(coalesce(p_emails, '{}')) x) t where e <> '';
  if cardinality(v_list) > 20 or exists (select 1 from unnest(v_list) e where e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(e) > 254) then
    perform private.app_error('invalid_request');
  end if;
  select test_emails into v_old from public.online_payment_settings where id for update;
  update public.online_payment_settings set test_emails = v_list, updated_at = now(), updated_by = (select auth.uid()) where id;
  perform private.audit('online_payment_testers', 'online_payment_settings', 'main',
    jsonb_build_object('testers', cardinality(v_old)), jsonb_build_object('testers', cardinality(v_list)));
  return v_list;
end;
$$;
revoke all on function public.admin_set_online_payment_testers(text[]) from public, anon;
grant execute on function public.admin_set_online_payment_testers(text[]) to authenticated;

-- ---- the customer starts paying online: now also "testers only" while in test mode
create or replace function public.customer_start_online_payment(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_set   public.online_payment_settings;
  v_order public.orders;
  v_ref   text;
begin
  if (select auth.uid()) is null then perform private.app_error('login_required'); end if;
  if not private.online_payment_open_for((select auth.uid())) then perform private.app_error('online_payment_off'); end if;
  select * into v_set from public.online_payment_settings where id;
  select * into v_order from public.orders where id = p_order_id for update;
  if not found or v_order.user_id is distinct from (select auth.uid()) then perform private.app_error('not_found'); end if;
  if v_order.status not in ('awaiting_payment', 'payment_rejected') then
    perform private.app_error('payment_not_allowed', v_order.status::text);
  end if;
  if v_order.payment_due_at < now() then perform private.app_error('order_expired'); end if;
  if (select count(*) from public.payment_transactions where order_id = v_order.id and created_at > now() - interval '1 hour') >= 5 then
    perform private.app_error('rate_limited');
  end if;
  update public.payment_transactions set status = 'cancelled', review_reason = 'replaced by a new attempt'
   where order_id = v_order.id and status = 'created';
  v_ref := 'ABY-' || upper(regexp_replace(v_order.order_number, '[^A-Za-z0-9]', '', 'g')) || '-'
           || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
  insert into public.payment_transactions (order_id, provider, tx_ref, amount_etb, test_mode, created_by)
  values (v_order.id, v_set.provider, v_ref, v_order.total_etb, v_set.test_mode, (select auth.uid()));
  return jsonb_build_object('tx_ref', v_ref, 'provider', v_set.provider, 'amount_etb', v_order.total_etb,
                            'test_mode', v_set.test_mode, 'order_number', v_order.order_number);
end;
$$;
revoke all on function public.customer_start_online_payment(uuid) from public, anon;
grant execute on function public.customer_start_online_payment(uuid) to authenticated;

-- ---- a refunded attempt is never applied later
create or replace function public.confirm_online_payment(p_provider text, p_tx_ref text, p_provider_reference text, p_amount_etb numeric, p_data jsonb default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tx    public.payment_transactions;
  v_order public.orders;
  v_why   text;
begin
  select * into v_tx from public.payment_transactions where tx_ref = p_tx_ref and provider = p_provider;
  if not found then perform private.app_error('not_found'); end if;
  -- Lock order first, then the attempt (same order as staff verification).
  select * into v_order from public.orders where id = v_tx.order_id for update;
  select * into v_tx from public.payment_transactions where id = v_tx.id for update;
  if v_tx.status = 'paid' then return 'already_paid'; end if;
  if v_tx.status in ('needs_review', 'refunded') then return v_tx.status; end if;
  -- A replaced / failed attempt that the provider confirms as really paid still counts (the money arrived).

  if p_amount_etb is null or p_amount_etb <> v_tx.amount_etb or v_tx.amount_etb <> v_order.total_etb then
    v_why := format('amount mismatch: paid %s ETB, order total %s ETB', coalesce(p_amount_etb::text, '?'), v_order.total_etb);
  elsif v_order.status not in ('awaiting_payment', 'payment_rejected') then
    v_why := format('order is %s (cannot be paid online now) — check and refund if needed', v_order.status);
  end if;

  if v_why is not null then
    update public.payment_transactions
       set status = 'needs_review', review_reason = v_why, provider_reference = coalesce(left(p_provider_reference, 120), provider_reference),
           provider_data = p_data
     where id = v_tx.id;
    perform private.audit('online_payment_needs_review', 'payment_transaction', v_tx.id::text, null,
      jsonb_build_object('reason', v_why), jsonb_build_object('order_id', v_order.id, 'order_number', v_order.order_number, 'provider', p_provider));
    perform private.enqueue_notification('online_payment_review', 'online_payment_review:' || v_tx.id,
      jsonb_build_object('order_number', v_order.order_number, 'total_etb', v_order.total_etb, 'paid_etb', p_amount_etb,
                         'provider', p_provider, 'reason', v_why));
    return 'needs_review';
  end if;

  update public.payment_transactions
     set status = 'paid', paid_at = now(), provider_reference = left(p_provider_reference, 120), provider_data = p_data
   where id = v_tx.id;
  perform private.set_status_note(format('Paid online (%s)', p_provider));
  update public.orders
     set status = 'confirmed', payment_status = 'verified', payment_method = 'online',
         payment_verified_at = now(), payment_verified_by = null
   where id = v_order.id;
  perform private.audit('payment_online_paid', 'payment_transaction', v_tx.id::text, null,
    jsonb_build_object('status', 'paid', 'amount_etb', v_tx.amount_etb),
    jsonb_build_object('order_id', v_order.id, 'order_number', v_order.order_number, 'provider', p_provider, 'tx_ref', v_tx.tx_ref));
  -- Same message as a staff "Verify": the team prepares the order, shops and couriers follow as usual.
  perform private.enqueue_notification('payment_verified', 'payment_online:' || v_tx.id,
    jsonb_build_object('order_number', v_order.order_number, 'total_etb', v_order.total_etb,
                       'decision', 'verified', 'note', format('Paid online (%s)', p_provider), 'reviewer', 'online'));
  return 'paid';
end;
$$;
revoke all on function public.confirm_online_payment(text, text, text, numeric, jsonb) from public, anon, authenticated;
grant execute on function public.confirm_online_payment(text, text, text, numeric, jsonb) to service_role;


-- ---- staff decide a "needs review" online payment
create or replace function public.admin_resolve_online_payment(p_tx_id uuid, p_decision text, p_note text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tx    public.payment_transactions;
  v_order public.orders;
  v_note  text := nullif(btrim(coalesce(p_note, '')), '');
begin
  perform private.require_permission('payments.verify');
  if v_note is null then perform private.app_error('note_required'); end if;
  v_note := left(v_note, 300);
  select * into v_tx from public.payment_transactions where id = p_tx_id;
  if not found then perform private.app_error('not_found'); end if;
  select * into v_order from public.orders where id = v_tx.order_id for update;
  select * into v_tx from public.payment_transactions where id = p_tx_id for update;
  if v_tx.status <> 'needs_review' then perform private.app_error('already_reviewed'); end if;

  if p_decision = 'confirm' then
    -- Only an order still waiting for its payment can be confirmed (an expired / cancelled / already paid one: refund instead).
    if v_order.payment_status = 'verified' or v_order.status not in ('awaiting_payment', 'payment_rejected', 'pending_verification') then
      perform private.app_error('invalid_transition');
    end if;
    -- A bank receipt still waiting for staff is closed: the order was paid online instead.
    update public.payment_submissions
       set status = 'rejected', reviewed_by = (select auth.uid()), reviewed_at = now(), review_note = 'Paid online instead'
     where order_id = v_order.id and status = 'pending';
    update public.payment_transactions
       set status = 'paid', paid_at = now(), resolved_by = (select auth.uid()), resolved_at = now(), resolution_note = v_note
     where id = v_tx.id;
    perform private.set_status_note(format('Online payment (%s) confirmed by staff: %s', v_tx.provider, v_note));
    update public.orders
       set status = 'confirmed', payment_status = 'verified', payment_method = 'online',
           payment_verified_at = now(), payment_verified_by = (select auth.uid())
     where id = v_order.id;
    perform private.enqueue_notification('payment_verified', 'payment_online:' || v_tx.id,
      jsonb_build_object('order_number', v_order.order_number, 'total_etb', v_order.total_etb,
                         'decision', 'verified', 'note', v_note, 'reviewer', private.actor_name((select auth.uid()))));
  elsif p_decision = 'refunded' then
    update public.payment_transactions
       set status = 'refunded', resolved_by = (select auth.uid()), resolved_at = now(), resolution_note = v_note
     where id = v_tx.id;
  else
    perform private.app_error('invalid_decision');
  end if;
  perform private.audit('payment_online_' || p_decision, 'payment_transaction', v_tx.id::text,
    jsonb_build_object('status', 'needs_review'), jsonb_build_object('status', case when p_decision = 'confirm' then 'paid' else 'refunded' end, 'note', v_note),
    jsonb_build_object('order_id', v_order.id, 'order_number', v_order.order_number, 'provider', v_tx.provider, 'amount_etb', v_tx.amount_etb));
  return case when p_decision = 'confirm' then 'paid' else 'refunded' end;
end;
$$;
revoke all on function public.admin_resolve_online_payment(uuid, text, text) from public, anon;
grant execute on function public.admin_resolve_online_payment(uuid, text, text) to authenticated;

-- ---- sales report: online payments counted
CREATE OR REPLACE FUNCTION public.admin_sales_report(p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_from timestamptz;
  v_to   timestamptz;
  v jsonb;
begin
  perform private.require_permission('analytics.view');
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then
    perform private.app_error('invalid_request');
  end if;
  v_from := p_from::timestamp at time zone 'Europe/Warsaw';
  v_to   := (p_to + 1)::timestamp at time zone 'Europe/Warsaw';

  with
  placed as (select * from public.orders where created_at >= v_from and created_at < v_to),
  paid as (select * from public.orders where payment_verified_at >= v_from and payment_verified_at < v_to
             and payment_status in ('verified', 'refunded')),
  paid_items as (select i.* from public.order_items i join paid o on o.id = i.order_id),
  topups as (select * from public.wallet_topups where status = 'verified' and reviewed_at >= v_from and reviewed_at < v_to),
  cancelled_paid as (
    select o.*, h.created_at as cancelled_on from public.orders o
      join lateral (select created_at from public.order_status_history
                     where order_id = o.id and to_status = 'cancelled' order by id desc limit 1) h on true
     where o.status = 'cancelled' and o.payment_verified_at is not null
       and h.created_at >= v_from and h.created_at < v_to),
  wallet_refunds as (select * from public.wallet_ledger where kind = 'refund' and created_at >= v_from and created_at < v_to),
  days as (select generate_series(p_from::timestamp, p_to::timestamp, interval '1 day')::date as d),
  addis as (select o.*, (o.payment_verified_at at time zone 'Europe/Warsaw')::date as d from paid o)
  select jsonb_build_object(
    'from', p_from, 'to', p_to,
    'totals', jsonb_build_object(
      'orders_placed', (select count(*) from placed),
      'orders_paid', (select count(*) from paid),
      'sales', (select coalesce(sum(total_etb), 0) from paid),
      'products_sales', (select coalesce(sum(line_total_etb), 0) from paid_items where item_type = 'product'),
      'delivery_fees', (select coalesce(sum(delivery_fee_etb), 0) from paid),
      'discounts', (select coalesce(sum(discount_etb), 0) from paid),
      'average_order', (select coalesce(round(avg(total_etb), 2), 0) from paid),
      'paid_by_bank', (select coalesce(sum(total_etb), 0) from paid where payment_method = 'bank_transfer' and channel = 'online'),
      'paid_online', (select coalesce(sum(total_etb), 0) from paid where payment_method = 'online'),
      'paid_online_count', (select count(*) from paid where payment_method = 'online'),
      'in_store_sales', (select coalesce(sum(total_etb), 0) from paid where channel = 'in_store'),
      'in_store_count', (select count(*) from paid where channel = 'in_store'),
      'in_store_cash', (select coalesce(sum(total_etb), 0) from paid where channel = 'in_store' and payment_method = 'cash'),
      'in_store_mobile', (select coalesce(sum(total_etb), 0) from paid where channel = 'in_store' and payment_method = 'mobile_money'),
      'in_store_bank', (select coalesce(sum(total_etb), 0) from paid where channel = 'in_store' and payment_method = 'bank_transfer'),
      'paid_by_wallet', (select coalesce(sum(total_etb), 0) from paid where payment_method = 'wallet'),
      'topups_count', (select count(*) from topups),
      'topups_amount', (select coalesce(sum(amount_etb), 0) from topups),
      'cash_in', (select coalesce(sum(total_etb), 0) from paid where payment_method = 'bank_transfer' and channel = 'online')
                 + (select coalesce(sum(total_etb), 0) from paid where payment_method = 'online')
                 + (select coalesce(sum(total_etb), 0) from paid where channel = 'in_store')
                 + (select coalesce(sum(amount_etb), 0) from topups),
      'cancelled_after_payment_count', (select count(*) from cancelled_paid),
      'cancelled_after_payment_bank', (select coalesce(sum(total_etb), 0) from cancelled_paid where payment_method = 'bank_transfer'),
      'cancelled_after_payment_online', (select coalesce(sum(total_etb), 0) from cancelled_paid where payment_method = 'online'),
      'wallet_refunds', (select coalesce(sum(amount_etb), 0) from wallet_refunds)),
    'by_bank', (
      select coalesce(jsonb_agg(x order by x ->> 'bank', x ->> 'account'), '[]'::jsonb) from (
        select jsonb_build_object('bank', bank, 'account', account,
                 'orders', sum(orders), 'orders_amount', sum(orders_amount), 'topups', sum(topups), 'topups_amount', sum(topups_amount),
                 'total', sum(orders_amount) + sum(topups_amount)) as x
          from (
            select coalesce(bank_snapshot ->> 'bank_name', '—') as bank, coalesce(bank_snapshot ->> 'account_number', '—') as account,
                   count(*) as orders, sum(total_etb) as orders_amount, 0 as topups, 0::numeric as topups_amount
              from paid where payment_method = 'bank_transfer' and channel = 'online' group by 1, 2
            union all
            select coalesce(bank_snapshot ->> 'bank_name', '—'), coalesce(bank_snapshot ->> 'account_number', '—'), 0, 0, count(*), sum(amount_etb)
              from topups group by 1, 2) u
         group by bank, account) t),
    'by_day', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'day', dd.d,
               'placed', (select count(*) from placed o where (o.created_at at time zone 'Europe/Warsaw')::date = dd.d),
               'paid', (select count(*) from addis a where a.d = dd.d),
               'sales', (select coalesce(sum(a.total_etb), 0) from addis a where a.d = dd.d),
               'bank', (select coalesce(sum(a.total_etb), 0) from addis a where a.d = dd.d and a.payment_method = 'bank_transfer'),
               'wallet', (select coalesce(sum(a.total_etb), 0) from addis a where a.d = dd.d and a.payment_method = 'wallet'),
               'online', (select coalesce(sum(a.total_etb), 0) from addis a where a.d = dd.d and a.payment_method = 'online'),
               'topups', (select coalesce(sum(t.amount_etb), 0) from topups t where (t.reviewed_at at time zone 'Europe/Warsaw')::date = dd.d))
             order by dd.d), '[]'::jsonb) from days dd),
    'by_staff', (
      select coalesce(jsonb_agg(jsonb_build_object('name', name, 'payments', n, 'amount', amount) order by n desc), '[]'::jsonb) from (
        select private.actor_name(payment_verified_by) as name, count(*) as n, sum(total_etb) as amount
          from paid where payment_method = 'bank_transfer' group by payment_verified_by) s),
    'top_products', (
      select coalesce(jsonb_agg(jsonb_build_object('name', name_en, 'sku', sku, 'quantity', q, 'amount', amount) order by q desc, amount desc), '[]'::jsonb) from (
        select name_en, sku, sum(quantity) as q, sum(line_total_etb) as amount
          from paid_items where item_type = 'product' group by name_en, sku order by 3 desc, 4 desc limit 15) tp),
    'cancelled_after_payment', (
      select coalesce(jsonb_agg(jsonb_build_object('order_number', c.order_number, 'total', c.total_etb, 'method', c.payment_method,
               'cancelled_at', c.cancelled_on, 'customer', c.customer_name) order by c.cancelled_on), '[]'::jsonb)
        from cancelled_paid c)
  ) into v;
  return v;
end;
$function$;
