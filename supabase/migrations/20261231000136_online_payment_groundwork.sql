-- 0136: Groundwork for online payment in Ethiopia (Chapa / telebirr / CBE Birr / SantimPay / ArifPay — connected later).
-- Everything here is SWITCHED OFF: checkout stays bank transfer + receipt until the Super Admin switches online payment on
-- (Admin → Online payment), which the website only allows once a provider is connected and its keys are in Vercel.
--
--   * online_payment_settings (one row): on/off, provider, test mode. Changed only by the Super Admin (function).
--   * payment_transactions: one row per online payment attempt. The amount is always the order's total from the database
--     (never from the browser or the provider). Our reference (tx_ref) is unique; the provider's reference is unique per provider.
--   * payment_webhook_events: every message from a provider, stored once (a repeated message does nothing).
--   * customer_start_online_payment(): the customer starts paying their own order online (only while switched on).
--   * confirm_online_payment(): the ONLY way an online payment marks an order paid — called by the server after it checked
--     the payment with the provider itself. Same result as a staff "Verify": order confirmed, payment verified, the same
--     notifications (Telegram, emails, shops, couriers). Wrong amount, or an order that can no longer be paid
--     (expired / cancelled / already paid another way) → the payment is kept as "needs review" for staff, never applied.
--   * fail_online_payment(): a failed / cancelled attempt (the order stays payable by bank transfer).
--   * orders.payment_method gains 'online'.
-- Tables: RLS on, no direct access for anon/authenticated; staff with payments.view can read transactions and events.
-- Re-runnable.

-- ---- settings (one row, off)
create table if not exists public.online_payment_settings (
  id          boolean primary key default true check (id),
  enabled     boolean not null default false,
  provider    text not null default 'none' check (provider in ('none', 'chapa', 'telebirr', 'santimpay', 'arifpay')),
  test_mode   boolean not null default true,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references auth.users(id) on delete set null,
  constraint online_payment_provider_when_on check (not enabled or provider <> 'none')
);
insert into public.online_payment_settings (id) values (true) on conflict (id) do nothing;
alter table public.online_payment_settings enable row level security;
revoke all on public.online_payment_settings from anon, authenticated;
grant select on public.online_payment_settings to authenticated;
drop policy if exists online_payment_settings_read on public.online_payment_settings;
create policy online_payment_settings_read on public.online_payment_settings for select to authenticated
  using ((select private.has_permission('payments.view')) or (select private.has_permission('settings.manage')));

-- ---- payment attempts
create table if not exists public.payment_transactions (
  id                  uuid primary key default gen_random_uuid(),
  order_id            uuid not null references public.orders(id) on delete restrict,
  provider            text not null check (provider in ('chapa', 'telebirr', 'santimpay', 'arifpay')),
  tx_ref              text not null unique check (tx_ref ~ '^ABY-[A-Z0-9-]{6,60}$'),
  provider_reference  text check (provider_reference is null or char_length(provider_reference) between 1 and 120),
  amount_etb          numeric(12,2) not null check (amount_etb > 0),
  currency            text not null default 'ETB' check (currency = 'ETB'),
  status              text not null default 'created' check (status in ('created', 'paid', 'failed', 'cancelled', 'needs_review')),
  test_mode           boolean not null,
  review_reason       text check (char_length(review_reason) <= 300),
  -- What the provider answered when the server checked the payment (trimmed; no card numbers are ever sent to us).
  provider_data       jsonb check (provider_data is null or pg_column_size(provider_data) <= 20000),
  created_by          uuid references auth.users(id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  paid_at             timestamptz,
  constraint payment_transactions_paid check ((status = 'paid') = (paid_at is not null))
);
create unique index if not exists payment_transactions_provider_ref on public.payment_transactions (provider, provider_reference)
  where provider_reference is not null;
create index if not exists payment_transactions_order_idx on public.payment_transactions (order_id, created_at desc);
create index if not exists payment_transactions_review_idx on public.payment_transactions (created_at) where status = 'needs_review';
drop trigger if exists payment_transactions_updated_at on public.payment_transactions;
create trigger payment_transactions_updated_at before update on public.payment_transactions
  for each row execute function private.set_updated_at();
alter table public.payment_transactions enable row level security;
revoke all on public.payment_transactions from anon, authenticated;
grant select on public.payment_transactions to authenticated;
drop policy if exists payment_transactions_staff_read on public.payment_transactions;
create policy payment_transactions_staff_read on public.payment_transactions for select to authenticated
  using ((select private.has_permission('payments.view')));

-- ---- provider messages (webhooks), stored once
create table if not exists public.payment_webhook_events (
  id           bigint generated always as identity primary key,
  provider     text not null check (provider in ('chapa', 'telebirr', 'santimpay', 'arifpay')),
  event_key    text not null check (char_length(event_key) between 1 and 200),
  tx_ref       text check (tx_ref is null or char_length(tx_ref) <= 80),
  outcome      text check (char_length(outcome) <= 60),
  body         jsonb check (body is null or pg_column_size(body) <= 20000),
  received_at  timestamptz not null default now(),
  unique (provider, event_key)
);
alter table public.payment_webhook_events enable row level security;
revoke all on public.payment_webhook_events from anon, authenticated;
grant select on public.payment_webhook_events to authenticated;
drop policy if exists payment_webhook_events_staff_read on public.payment_webhook_events;
create policy payment_webhook_events_staff_read on public.payment_webhook_events for select to authenticated
  using ((select private.has_permission('payments.view')));

-- ---- orders can be paid 'online'
alter table public.orders drop constraint if exists orders_payment_method_check;
alter table public.orders add constraint orders_payment_method_check
  check (payment_method in ('bank_transfer', 'wallet', 'cash', 'mobile_money', 'online'));

-- ---- Super Admin: switch on/off, choose the provider, test or live
create or replace function public.admin_set_online_payment(p_enabled boolean, p_provider text, p_test_mode boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_old public.online_payment_settings;
begin
  if private.current_role_key() is distinct from 'super_admin' then perform private.app_error('forbidden'); end if;
  if p_provider is null or p_provider not in ('none', 'chapa', 'telebirr', 'santimpay', 'arifpay') then
    perform private.app_error('invalid_request');
  end if;
  if coalesce(p_enabled, false) and p_provider = 'none' then perform private.app_error('invalid_request'); end if;
  select * into v_old from public.online_payment_settings where id for update;
  update public.online_payment_settings
     set enabled = coalesce(p_enabled, false), provider = p_provider, test_mode = coalesce(p_test_mode, true),
         updated_at = now(), updated_by = (select auth.uid())
   where id;
  perform private.audit('online_payment_settings', 'online_payment_settings', 'main',
    jsonb_build_object('enabled', v_old.enabled, 'provider', v_old.provider, 'test_mode', v_old.test_mode),
    jsonb_build_object('enabled', coalesce(p_enabled, false), 'provider', p_provider, 'test_mode', coalesce(p_test_mode, true)));
end;
$$;
revoke all on function public.admin_set_online_payment(boolean, text, boolean) from public, anon;
grant execute on function public.admin_set_online_payment(boolean, text, boolean) to authenticated;

-- ---- the customer starts paying their own order online (amount = the order's total in the database)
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
  select * into v_set from public.online_payment_settings where id;
  if not coalesce(v_set.enabled, false) or v_set.provider = 'none' then perform private.app_error('online_payment_off'); end if;
  select * into v_order from public.orders where id = p_order_id for update;
  if not found or v_order.user_id is distinct from (select auth.uid()) then perform private.app_error('not_found'); end if;
  if v_order.status not in ('awaiting_payment', 'payment_rejected') then
    perform private.app_error('payment_not_allowed', v_order.status::text);
  end if;
  if v_order.payment_due_at < now() then perform private.app_error('order_expired'); end if;
  -- At most a few attempts per order and per hour (each opens a payment page at the provider).
  if (select count(*) from public.payment_transactions where order_id = v_order.id and created_at > now() - interval '1 hour') >= 5 then
    perform private.app_error('rate_limited');
  end if;
  -- Earlier unfinished attempts of this order are closed; only the newest one can be paid.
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

-- ---- provider message received (server only): stored once; false = already seen
create or replace function public.record_payment_webhook(p_provider text, p_event_key text, p_tx_ref text, p_body jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare v_id bigint;
begin
  insert into public.payment_webhook_events (provider, event_key, tx_ref, body)
  values (p_provider, left(p_event_key, 200), left(p_tx_ref, 80), p_body)
  on conflict (provider, event_key) do nothing
  returning id into v_id;
  return v_id is not null;
end;
$$;
revoke all on function public.record_payment_webhook(text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.record_payment_webhook(text, text, text, jsonb) to service_role;

-- ---- the payment was checked with the provider (server only): apply it to the order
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
  if v_tx.status = 'needs_review' then return 'needs_review'; end if;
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

-- ---- failed / cancelled at the provider (server only); the order stays payable by bank transfer
create or replace function public.fail_online_payment(p_provider text, p_tx_ref text, p_status text, p_data jsonb default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare v_tx public.payment_transactions;
begin
  if p_status not in ('failed', 'cancelled') then perform private.app_error('invalid_request'); end if;
  select * into v_tx from public.payment_transactions where tx_ref = p_tx_ref and provider = p_provider for update;
  if not found then perform private.app_error('not_found'); end if;
  if v_tx.status <> 'created' then return v_tx.status; end if;
  update public.payment_transactions set status = p_status, provider_data = p_data where id = v_tx.id;
  return p_status;
end;
$$;
revoke all on function public.fail_online_payment(text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.fail_online_payment(text, text, text, jsonb) to service_role;

-- ---- is online payment on? (anyone; only on/off, provider and test mode — nothing else)
create or replace function public.online_payment_status()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('enabled', enabled, 'provider', provider, 'test_mode', test_mode)
    from public.online_payment_settings where id;
$$;
revoke all on function public.online_payment_status() from public;
grant execute on function public.online_payment_status() to anon, authenticated, service_role;
