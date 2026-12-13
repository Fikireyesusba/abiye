-- =============================================================================
-- 0112 Shop bot: no groups. Shops send paid orders only to a chosen person's own chat (Telegram @username).
--   * Groups connected before are disconnected: each gets a last message, then the bot leaves it
--     (outbox event shop_telegram_group_removed → Telegram group 'shops'); logged as shop_telegram_unlinked.
--   * private.shop_telegram only accepts private chats (chat_id > 0) from now on.
--   * The one-time group codes are gone: merchant_telegram_code / telegram_link_shop can no longer be called.
-- Needs 0110 and 0111.
-- =============================================================================

do $$
declare
  r record;
begin
  for r in select t.shop_id, t.chat_id, t.chat_title, t.bot_id, s.name
             from private.shop_telegram t join public.partner_shops s on s.id = t.shop_id
            where t.chat_id < 0 loop
    perform private.enqueue_notification('shop_telegram_group_removed', 'shop_tg_group_removed:' || r.shop_id || ':' || r.chat_id,
      jsonb_build_object('chat_id', r.chat_id, 'bot_id', r.bot_id, 'shop', r.name));
    perform private.audit('shop_telegram_unlinked', 'partner_shop', r.shop_id::text, null, null,
      jsonb_build_object('name', r.name, 'chat', r.chat_title, 'reason', 'groups are no longer used'));
  end loop;
  delete from private.shop_telegram where chat_id < 0;
  delete from private.shop_telegram_codes;
  if not exists (select 1 from pg_constraint where conname = 'shop_telegram_private_chat') then
    alter table private.shop_telegram add constraint shop_telegram_private_chat check (chat_id > 0);
  end if;
end;
$$;

revoke all on function public.merchant_telegram_code() from public, anon, authenticated, service_role;
revoke all on function public.telegram_link_shop(text, bigint, text, bigint) from public, anon, authenticated, service_role;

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
    when p_event in ('shop_order_paid', 'shop_telegram_test', 'shop_telegram_linked', 'shop_telegram_group_removed') then 'shops'
    else 'orders'
  end
$function$;
