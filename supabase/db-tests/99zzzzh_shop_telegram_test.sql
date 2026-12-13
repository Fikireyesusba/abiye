-- 0110: shop Telegram — owner connects a chat with a one-time code; paid shop orders are queued for the shop's chat.
\ir _helpers.sql
update public.website_settings set value = value || '{"selling": true}' where key = 'marketplace';
update public.profiles set role_id = (select id from public.admin_roles where key = 'partner') where id = :staff;
insert into public.profiles (id, full_name, role_id) select :outsider, 'Shop Agent', id from public.admin_roles where key = 'partner';
insert into public.partner_shops (id, name, zone_id, address_line, phone, sells, is_pickup, commission_pct) values
  ('5d000000-0000-0000-0000-0000000000a1', 'Telegram Shop', '40000000-0000-0000-0000-000000000001', 'Bole 11', '+251911000011', true, false, 10),
  ('5d000000-0000-0000-0000-0000000000a2', 'Quiet Shop', '40000000-0000-0000-0000-000000000001', 'Bole 12', '+251911000012', true, false, 10);
insert into public.partner_staff (profile_id, shop_id, is_owner) values (:staff, '5d000000-0000-0000-0000-0000000000a1', true), (:outsider, '5d000000-0000-0000-0000-0000000000a1', false);
insert into public.products (id, slug, sku, name_en, name_am, category_id, price_etb, stock_quantity, status, shop_id, review_status, approved_at)
select v.id::uuid, v.slug, v.sku, v.name, v.name, category_id, v.price, 50, 'active', v.shop::uuid, 'approved', now()
  from public.products, (values ('5e000000-0000-0000-0000-0000000000a1', 'tg-lamp', 'TG-L1', 'Desk lamp', 500, '5d000000-0000-0000-0000-0000000000a1'),
                                ('5e000000-0000-0000-0000-0000000000a3', 'tg-bulb', 'TG-B1', 'Bulb', 40, '5d000000-0000-0000-0000-0000000000a1'),
                                ('5e000000-0000-0000-0000-0000000000a2', 'quiet-mug', 'Q-M1', 'Mug', 100, '5d000000-0000-0000-0000-0000000000a2')) v(id, slug, sku, name, price, shop)
 where products.id = :charger;

-- connect
select pg_temp.login(:outsider);
select pg_temp.throws($$select public.merchant_telegram_code()$$, 'forbidden', 'agents cannot connect Telegram');
select pg_temp.ok((public.merchant_telegram_status() ->> 'linked')::boolean = false, 'agent sees the shop is not connected');
reset role;
select pg_temp.login(:staff);
select public.merchant_telegram_code() as code \gset
select pg_temp.ok(:'code' ~ '^[0-9a-f]{64}$', 'owner gets a one-time connect code');
select pg_temp.throws($$select public.merchant_telegram_test()$$, '%not_found%', 'no test message before connecting');
select pg_temp.throws(format($$select public.telegram_link_shop(%L, 123, 'x', 1)$$, :'code'), '%permission denied%', 'only the bot webhook (service role) links a chat');
reset role;
select pg_temp.ok((select count(*) from private.shop_telegram_codes where code_hash = :'code') = 0, 'the code is stored hashed');
set role service_role;
select pg_temp.ok(public.telegram_link_shop(repeat('a', 64), -1001, 'Wrong', 42) is null, 'unknown code: nothing linked');
select pg_temp.ok(public.telegram_link_shop(:'code', -1001234, 'Telegram Shop team', 42) ->> 'shop' = 'Telegram Shop', 'right code: the group is linked');
select pg_temp.ok(public.telegram_link_shop(:'code', -999, 'Thief', 42) is null, 'a code works once');
reset role;
select pg_temp.ok((select count(*) from public.audit_logs where action = 'shop_telegram_linked' and metadata ->> 'chat' = 'Telegram Shop team') = 1, 'linking logged');
select pg_temp.login(:outsider);
select pg_temp.ok(public.merchant_telegram_status() ->> 'chat_title' = 'Telegram Shop team', 'everyone in the shop sees the connected chat');
select pg_temp.throws($$select public.merchant_telegram_unlink()$$, 'forbidden', 'agents cannot disconnect');
select pg_temp.throws($$select public.merchant_telegram_test()$$, 'forbidden', 'agents cannot send a test');
reset role;
select pg_temp.login(:staff);
select public.merchant_telegram_test();
reset role;
select pg_temp.ok((select count(*) from public.notifications_outbox where event_type = 'shop_telegram_test' and payload ->> 'shop_id' = '5d000000-0000-0000-0000-0000000000a1') = 1
                  and private.telegram_group('shop_telegram_test') = 'shops', 'owner sends a test message (shop bot)');
-- expired code
select pg_temp.login(:staff);
select public.merchant_telegram_code() as code2 \gset
reset role;
update private.shop_telegram_codes set expires_at = now() - interval '1 minute';
set role service_role;
select pg_temp.ok(public.telegram_link_shop(:'code2', -5, 'Late', 42) is null, 'an expired code does nothing');
reset role;

-- a paid order with products of both shops: only the connected shop is messaged, once
set role service_role;
create temp table t_o as select public.create_order_for_user(:customer, pg_temp.order_payload(gen_random_uuid(), jsonb_build_array(
  jsonb_build_object('type', 'product', 'product_id', '5e000000-0000-0000-0000-0000000000a1', 'quantity', 2),
  jsonb_build_object('type', 'product', 'product_id', '5e000000-0000-0000-0000-0000000000a3', 'quantity', 3),
  jsonb_build_object('type', 'product', 'product_id', '5e000000-0000-0000-0000-0000000000a2', 'quantity', 1)))) as r;
reset role;
select r ->> 'order_id' as oid from t_o \gset
select pg_temp.ok((select count(*) from public.notifications_outbox where event_type = 'shop_order_paid') = 0, 'not paid yet: no message');
update public.order_shop_parts set status = 'preparing' where order_id = :'oid'::uuid;
update public.orders set status = 'confirmed', payment_status = 'verified', payment_verified_at = now() where id = :'oid'::uuid;
select id as part from public.order_shop_parts where order_id = :'oid'::uuid and shop_id = '5d000000-0000-0000-0000-0000000000a1' \gset
select pg_temp.ok((select count(*) from public.notifications_outbox where event_type = 'shop_order_paid') = 1
                  and (select payload ->> 'part_id' from public.notifications_outbox where event_type = 'shop_order_paid') = :'part'
                  and private.telegram_group('shop_order_paid') = 'shops', 'paid: one message for the connected shop only');
update public.order_shop_parts set status = 'ready' where id = :'part'::uuid;
update public.order_shop_parts set status = 'preparing' where id = :'part'::uuid;
select pg_temp.ok((select count(*) from public.notifications_outbox where event_type = 'shop_order_paid') = 1, 'never sent twice');
set role service_role;
create temp table t_m as select public.shop_order_message(:'part'::uuid) as m;
reset role;
select pg_temp.ok((select (m ->> 'chat_id')::bigint = -1001234 and m ->> 'shop' = 'Telegram Shop' and jsonb_array_length(m -> 'items') = 2
                          and (m ->> 'subtotal_etb')::numeric = 1120 and (m ->> 'payout_etb')::numeric = 1008 and (m ->> 'commission_etb')::numeric = 112
                          and exists (select 1 from jsonb_array_elements(m -> 'items') i where i ->> 'sku' = 'TG-L1' and (i ->> 'quantity')::int = 2
                                      and (i ->> 'unit_price_etb')::numeric = 500 and (i ->> 'line_total_etb')::numeric = 1000)
                          and position('Mug' in m::text) = 0 and position('customer' in m::text) = 0 from t_m),
  'message: this shop''s products with prices, subtotal, fee and payout; nothing of the other shop or the customer');
select pg_temp.login(:outsider);
select pg_temp.ok((select (i ->> 'unit_price_etb')::numeric = 40 and (i ->> 'line_total_etb')::numeric = 120
                   from jsonb_array_elements(public.merchant_parts() -> 0 -> 'items') i where i ->> 'sku' = 'TG-B1'), 'Business app: unit price and line total of each product');
reset role;
select pg_temp.login(:customer);
select pg_temp.throws(format($$select public.shop_order_message(%L)$$, :'part'), '%permission denied%', 'customers cannot read shop messages');
reset role;

-- 0111: send to a Telegram username
select pg_temp.login(:outsider);
select pg_temp.throws($$select public.merchant_telegram_set_username('@shop_boss')$$, 'forbidden', 'agents cannot choose the username');
reset role;
select pg_temp.login(:staff);
select pg_temp.throws($$select public.merchant_telegram_set_username('@no')$$, '%invalid_request%', 'a wrong username is refused');
select pg_temp.ok((public.merchant_telegram_set_username('https://t.me/Shop_Boss') ->> 'linked')::boolean = false, 'owner sets @shop_boss (not seen by the bot yet)');
select pg_temp.ok(public.merchant_telegram_status() ->> 'username' = 'shop_boss' and (public.merchant_telegram_status() ->> 'waiting')::boolean, 'status: waiting for @shop_boss to tap Start');
select pg_temp.throws($$select public.telegram_shop_user_seen('shop_boss', 77, 'Boss', 42)$$, '%permission denied%', 'only the bot webhook reports who tapped Start');
reset role;
set role service_role;
select pg_temp.ok(public.telegram_shop_user_seen('someone_else', 66, 'Other', 42) -> 'linked' = '[]'::jsonb, 'another person: nothing linked');
select pg_temp.ok(public.telegram_shop_user_seen('Shop_Boss', 77, 'Boss', 42) -> 'linked' = '["Telegram Shop"]'::jsonb, '@shop_boss taps Start: the shop is linked to them');
select pg_temp.ok(public.telegram_shop_user_seen('shop_boss', 77, 'Boss', 42) -> 'already' = '["Telegram Shop"]'::jsonb, 'Start again: already linked, no second message');
reset role;
select pg_temp.ok((select chat_id = 77 and username = 'shop_boss' from private.shop_telegram where shop_id = '5d000000-0000-0000-0000-0000000000a1')
                  and (select count(*) from public.notifications_outbox where event_type = 'shop_telegram_linked' and payload ->> 'shop_id' = '5d000000-0000-0000-0000-0000000000a1') = 1,
  'paid orders now go to @shop_boss; one "connected" message');
select pg_temp.login(:outsider);
select pg_temp.ok((public.merchant_telegram_status() ->> 'linked')::boolean and public.merchant_telegram_status() ->> 'chat_title' = '@shop_boss (Boss)', 'everyone in the shop sees @shop_boss');
reset role;
-- owner changes to a person who already opened the bot: linked at once, old chat dropped
select pg_temp.login(:staff);
select pg_temp.ok((public.merchant_telegram_set_username('someone_else') ->> 'linked')::boolean, 'a person who already tapped Start is linked at once');
reset role;
select pg_temp.ok((select chat_id = 66 from private.shop_telegram where shop_id = '5d000000-0000-0000-0000-0000000000a1')
                  and (select count(*) from public.audit_logs where action = 'shop_telegram_username_set' and metadata ->> 'username' = '@someone_else') = 1,
  'the old person stops getting orders; change logged');
-- a group by code replaces the username
select pg_temp.login(:staff);
select public.merchant_telegram_code() as code3 \gset
reset role;
set role service_role;
select public.telegram_link_shop(:'code3', -100777, 'Shop group', 42);
reset role;
select pg_temp.ok((select chat_id = -100777 and username is null from private.shop_telegram where shop_id = '5d000000-0000-0000-0000-0000000000a1')
                  and not exists (select 1 from private.shop_telegram_targets where shop_id = '5d000000-0000-0000-0000-0000000000a1'), 'a group connected by code replaces the username');
set role service_role;
select pg_temp.ok(public.telegram_shop_user_seen('someone_else', 66, 'Other', 42) -> 'linked' = '[]'::jsonb, 'the old username no longer takes the shop back');
reset role;

-- disconnect
select pg_temp.login(:staff);
select public.merchant_telegram_unlink();
select pg_temp.ok((public.merchant_telegram_status() ->> 'linked')::boolean = false and public.merchant_telegram_status() ->> 'username' is null, 'owner disconnects Telegram');
reset role;
select pg_temp.ok((select count(*) from public.audit_logs where action = 'shop_telegram_unlinked') = 1, 'disconnect logged');
rollback;
