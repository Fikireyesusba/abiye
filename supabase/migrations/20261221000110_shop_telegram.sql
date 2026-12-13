-- =============================================================================
-- 0110 Shop Telegram: each partner shop connects its own Telegram chat (private chat or group) to the Abiye shop
-- bot, and gets a message as soon as the payment of an order with its products is approved: order number, paid
-- time, every product (SKU, quantity, unit price, line total), subtotal, Abiye fee, what the shop receives and
-- what to do next. Customer details are not sent (they stay with Abiye). The Business app shows the same prices.
--   * private.shop_telegram (one chat per shop) and private.shop_telegram_codes (one-time connect codes, hashed,
--     30 minutes). Owner: merchant_telegram_code / merchant_telegram_unlink / merchant_telegram_test;
--     everyone in the shop: merchant_telegram_status. The bot webhook (secret-checked, service role) calls
--     telegram_link_shop(code, chat). Messages are read fresh at sending: shop_order_message(part) (service role).
--   * Outbox events shop_order_paid / shop_telegram_test / shop_telegram_linked → Telegram group 'shops'.
-- Needs 0101 and 0102.
-- =============================================================================

create table if not exists private.shop_telegram (
  shop_id     uuid primary key references public.partner_shops(id) on delete cascade,
  chat_id     bigint not null,
  chat_title  text,
  bot_id      bigint not null,
  linked_by   uuid,
  linked_at   timestamptz not null default now()
);
alter table private.shop_telegram enable row level security;
revoke all on private.shop_telegram from public, anon, authenticated;

create table if not exists private.shop_telegram_codes (
  code_hash   text primary key,
  shop_id     uuid not null references public.partner_shops(id) on delete cascade,
  created_by  uuid not null,
  expires_at  timestamptz not null
);
alter table private.shop_telegram_codes enable row level security;
revoke all on private.shop_telegram_codes from public, anon, authenticated;

-- Owner: a one-time code for the bot's start link (t.me/<bot>?start=<code>), valid 30 minutes.
create or replace function public.merchant_telegram_code()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop uuid := private.shop_owner_required();
  v_code text := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
begin
  delete from private.shop_telegram_codes where shop_id = v_shop or expires_at < now();
  insert into private.shop_telegram_codes (code_hash, shop_id, created_by, expires_at)
  values (encode(sha256(convert_to(v_code, 'UTF8')), 'hex'), v_shop, (select auth.uid()), now() + interval '30 minutes');
  return v_code;
end;
$$;

create or replace function public.merchant_telegram_status()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('linked', t.shop_id is not null, 'chat_title', t.chat_title, 'linked_at', t.linked_at, 'bot_id', t.bot_id)
    from (select private.partner_shop_required() as shop) s
    left join private.shop_telegram t on t.shop_id = s.shop;
$$;

create or replace function public.merchant_telegram_unlink()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop uuid := private.shop_owner_required();
begin
  delete from private.shop_telegram where shop_id = v_shop;
  delete from private.shop_telegram_codes where shop_id = v_shop;
  perform private.audit('shop_telegram_unlinked', 'partner_shop', v_shop::text, null, null,
    jsonb_build_object('name', (select name from public.partner_shops where id = v_shop)));
end;
$$;

create or replace function public.merchant_telegram_test()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop uuid := private.shop_owner_required();
begin
  if not exists (select 1 from private.shop_telegram where shop_id = v_shop) then perform private.app_error('not_found'); end if;
  perform private.enqueue_notification('shop_telegram_test', 'shop_tg_test:' || v_shop || ':' || extract(epoch from clock_timestamp())::text,
    jsonb_build_object('shop_id', v_shop));
end;
$$;

-- Bot webhook (service role, after the secret check): connect the chat that sent /start <code>.
create or replace function public.telegram_link_shop(p_code text, p_chat_id bigint, p_chat_title text, p_bot_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v private.shop_telegram_codes;
  v_name text;
begin
  if p_code is null or p_code !~ '^[0-9a-f]{64}$' or p_chat_id is null or p_bot_id is null then return null; end if;
  delete from private.shop_telegram_codes where code_hash = encode(sha256(convert_to(p_code, 'UTF8')), 'hex') and expires_at > now()
  returning * into v;
  if v.shop_id is null then return null; end if;
  insert into private.shop_telegram (shop_id, chat_id, chat_title, bot_id, linked_by)
  values (v.shop_id, p_chat_id, left(p_chat_title, 120), p_bot_id, v.created_by)
  on conflict (shop_id) do update set chat_id = excluded.chat_id, chat_title = excluded.chat_title, bot_id = excluded.bot_id,
    linked_by = excluded.linked_by, linked_at = now();
  select name into v_name from public.partner_shops where id = v.shop_id;
  perform private.audit('shop_telegram_linked', 'partner_shop', v.shop_id::text, null, null,
    jsonb_build_object('name', v_name, 'chat', left(p_chat_title, 120), 'by_user_id', private.member_of(v.created_by)));
  return jsonb_build_object('shop_id', v.shop_id, 'shop', v_name);
end;
$$;

-- The message for one paid shop order, read fresh when it is sent (service role).
create or replace function public.shop_order_message(p_part uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'shop', s.name, 'chat_id', t.chat_id, 'bot_id', t.bot_id, 'status', sp.status,
    'order_number', o.order_number, 'paid_at', o.payment_verified_at,
    'subtotal_etb', sp.subtotal_etb, 'commission_pct', sp.commission_pct, 'commission_etb', sp.commission_etb, 'payout_etb', sp.payout_etb,
    'items', (select coalesce(jsonb_agg(jsonb_build_object('name', i.name_en, 'sku', i.sku, 'quantity', i.quantity,
                       'unit_price_etb', i.unit_price_etb, 'line_total_etb', i.line_total_etb) order by i.name_en), '[]'::jsonb)
                from public.order_items i join public.products p on p.id = i.product_id where i.order_id = o.id and p.shop_id = sp.shop_id))
    from public.order_shop_parts sp
    join public.orders o on o.id = sp.order_id
    join public.partner_shops s on s.id = sp.shop_id
    left join private.shop_telegram t on t.shop_id = sp.shop_id
   where sp.id = p_part;
$$;

-- The shop's chat (service role): for test / linked messages.
create or replace function public.shop_telegram_chat(p_shop uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('shop', s.name, 'chat_id', t.chat_id, 'bot_id', t.bot_id)
    from public.partner_shops s left join private.shop_telegram t on t.shop_id = s.id where s.id = p_shop;
$$;

-- Payment approved → the shop's part goes from 'waiting' to 'preparing': message the shop (when it has a chat).
create or replace function private.shop_order_paid_notify()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'preparing' and (tg_op = 'INSERT' or old.status = 'waiting')
     and exists (select 1 from private.shop_telegram where shop_id = new.shop_id) then
    perform private.enqueue_notification('shop_order_paid', 'shop_paid:' || new.id, jsonb_build_object('part_id', new.id, 'shop_id', new.shop_id));
  end if;
  return null;
end;
$$;
drop trigger if exists order_shop_parts_paid_notify on public.order_shop_parts;
create trigger order_shop_parts_paid_notify after insert or update of status on public.order_shop_parts
  for each row execute function private.shop_order_paid_notify();

-- Business app: unit price and line total of each product.
CREATE OR REPLACE FUNCTION public.merchant_parts()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_shop uuid := private.partner_shop_required();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', sp.id, 'order_number', o.order_number, 'status', sp.status, 'paid_at', o.payment_verified_at,
      'subtotal_etb', sp.subtotal_etb, 'commission_pct', sp.commission_pct, 'commission_etb', sp.commission_etb, 'payout_etb', sp.payout_etb, 'refunded_etb', sp.refunded_etb,
      'ready_at', sp.ready_at, 'collected_at', sp.collected_at, 'locked', sp.handoff_tries >= 5,
      'courier_name', case when sp.status in ('preparing', 'ready') then cpr.full_name end,
      'courier_phone', case when sp.status in ('preparing', 'ready') then cp.phone end,
      'cancel_note', case when sp.status = 'cancelled' then (select h.note from public.order_status_history h where h.order_id = o.id and h.to_status = 'cancelled' order by h.created_at desc limit 1) end,
      'items', (select jsonb_agg(jsonb_build_object('name', i.name_en, 'sku', i.sku, 'quantity', i.quantity, 'unit_price_etb', i.unit_price_etb, 'line_total_etb', i.line_total_etb) order by i.name_en)
                  from public.order_items i join public.products p on p.id = i.product_id where i.order_id = o.id and p.shop_id = v_shop))
      order by case sp.status when 'preparing' then 0 when 'ready' then 1 when 'cancelled' then 2 else 3 end, o.payment_verified_at)
    from public.order_shop_parts sp join public.orders o on o.id = sp.order_id
    left join public.profiles cpr on cpr.id = o.courier_id
    left join public.courier_profiles cp on cp.profile_id = o.courier_id
    where sp.shop_id = v_shop and sp.status <> 'waiting'
      and (sp.status in ('preparing', 'ready') or sp.updated_at > now() - interval '7 days')), '[]'::jsonb);
end;
$function$;

-- Telegram: shop messages use the shop bot.
CREATE OR REPLACE FUNCTION private.telegram_group(p_event text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select case
    when p_event in ('security_event', 'security_alert', 'admin_action', 'security_test', 'promotion_alert', 'account_pending', 'delivery_pin_alert', 'document_expiry', 'internal_ticket') then 'security'
    when p_event in ('low_stock', 'out_of_stock', 'stock_test') then 'stock'
    when p_event in ('receipt_record', 'receipts_test', 'excel_export') then 'receipts'
    when p_event in ('printing_document', 'printing_test') then 'printing'
    when p_event in ('delivery_update', 'delivery_test') then 'delivery'
    when p_event in ('support_ticket', 'support_reply', 'support_rating', 'support_test') then 'support'
    when p_event in ('shop_order_paid', 'shop_telegram_test', 'shop_telegram_linked') then 'shops'
    else 'orders'
  end
$function$;

revoke all on function public.merchant_telegram_code() from public, anon;
revoke all on function public.merchant_telegram_status() from public, anon;
revoke all on function public.merchant_telegram_unlink() from public, anon;
revoke all on function public.merchant_telegram_test() from public, anon;
grant execute on function public.merchant_telegram_code() to authenticated;
grant execute on function public.merchant_telegram_status() to authenticated;
grant execute on function public.merchant_telegram_unlink() to authenticated;
grant execute on function public.merchant_telegram_test() to authenticated;
revoke all on function public.telegram_link_shop(text, bigint, text, bigint) from public, anon, authenticated;
revoke all on function public.shop_order_message(uuid) from public, anon, authenticated;
revoke all on function public.shop_telegram_chat(uuid) from public, anon, authenticated;
grant execute on function public.telegram_link_shop(text, bigint, text, bigint) to service_role;
grant execute on function public.shop_order_message(uuid) to service_role;
grant execute on function public.shop_telegram_chat(uuid) to service_role;
revoke all on function private.shop_order_paid_notify() from public;
