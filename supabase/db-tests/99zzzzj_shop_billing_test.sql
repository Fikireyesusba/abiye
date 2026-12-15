-- 0115: shop user licences (owner free, extra users paid per day) and Billing (commission + licences).
\ir _helpers.sql
update public.profiles set role_id = (select id from public.admin_roles where key = 'partner') where id in (:staff, :staff2);
insert into public.profiles (id, full_name, role_id) select :outsider, 'Billing Agent', id from public.admin_roles where key = 'partner';
insert into public.partner_shops (id, name, zone_id, address_line, phone, sells, is_pickup, commission_pct) values
  ('5d000000-0000-0000-0000-0000000000c1', 'Billing Shop', '40000000-0000-0000-0000-000000000001', 'Bole 31', '+251911000031', true, false, 10);
insert into public.partner_staff (profile_id, shop_id, is_owner) values (:staff, '5d000000-0000-0000-0000-0000000000c1', true);
insert into public.partner_staff (profile_id, shop_id, is_owner) values (:outsider, '5d000000-0000-0000-0000-0000000000c1', false);
\set shop '''5d000000-0000-0000-0000-0000000000c1'''

select pg_temp.ok((select kind = 'free' from private.shop_licences where profile_id = :staff and ends_on is null)
                  and (select kind = 'paid' and starts_on = private.today_local() from private.shop_licences where profile_id = :outsider and ends_on is null),
  'the owner is the free user; an added agent is a paid licence from today');
select pg_temp.ok((select count(*) from public.audit_logs where action = 'shop_licence_added') = 1, 'extra licence logged');

-- finance sets the shop's own price
select pg_temp.login(:manager);
select pg_temp.throws(format($$select public.admin_set_licence_price(%s, 300)$$, :'shop'), 'forbidden', 'only billing staff set prices');
reset role;
select pg_temp.login(:super);
select pg_temp.throws(format($$select public.admin_set_licence_price(%s, -1)$$, :'shop'), '%invalid_amount%', 'no negative price');
select public.admin_set_licence_price(:shop, 300);
select pg_temp.ok((select (s ->> 'price_etb')::numeric = 300 and (s ->> 'paid_users')::int = 1 and (s ->> 'active_users')::int = 2
                     from jsonb_array_elements(public.admin_billing()) s where s ->> 'id' = :shop), 'Billing lists the shop with its price and users');
reset role;

-- last month: a full month of one paid user = the price; billed once, taken from the next payment
update private.shop_licences set starts_on = (date_trunc('month', private.today_local()) - interval '1 month')::date where profile_id = :outsider;
update private.shop_licences set starts_on = (date_trunc('month', private.today_local()) - interval '1 month')::date where profile_id = :staff;
select pg_temp.ok((private.licence_month(:shop, (date_trunc('month', private.today_local()) - interval '1 month')::date) ->> 'amount_etb')::numeric = 300,
  'a full month of one extra user costs the price; the owner is free');
select pg_temp.ok(public.bill_shop_licences() = 1, 'cron bills last month');
select pg_temp.ok(public.bill_shop_licences() = 0, 'only once');
select pg_temp.ok((select amount_etb = -300 and payout_id is null and earned_at = (date_trunc('month', private.today_local())::timestamp at time zone 'Europe/Warsaw')
                     from public.partner_earnings where shop_id = :shop and kind = 'licence'), 'licence charge is a negative earning for the next payment');
select pg_temp.login(:super);
select pg_temp.throws(format($$select public.admin_bill_shop_month(%s, %L)$$, :'shop', date_trunc('month', private.today_local())::date), '%invalid_request%', 'the running month cannot be billed yet');
select pg_temp.ok((select (m -> 0 ->> 'licence_billed')::boolean = false and (m -> 1 ->> 'licence_billed')::boolean and (m -> 1 ->> 'licence_etb')::numeric = 300
                     from (select public.admin_shop_billing(:shop) -> 'months' m) x), 'statements: this month estimated, last month billed');
reset role;

-- the owner sees Billing; agents do not
select pg_temp.login(:staff);
select pg_temp.ok((select (b ->> 'price_etb')::numeric = 300 and jsonb_array_length(b -> 'people') = 2 from (select public.merchant_billing() b) x), 'owner sees price and licences');
select pg_temp.ok((select (m -> 'licence' ->> 'kind') = 'paid' from jsonb_array_elements(public.merchant_team()) m where m ->> 'id' = :outsider), 'Team shows who is a paid licence');
select public.merchant_set_agent_active(:outsider, false);
reset role;
select pg_temp.ok((select ends_on = private.today_local() from private.shop_licences where profile_id = :outsider order by id desc limit 1)
                  and not exists (select 1 from private.shop_licences where profile_id = :outsider and ends_on is null), 'switching an agent off ends the licence today');
select pg_temp.login(:outsider);
select pg_temp.throws($$select public.merchant_billing()$$, '%', 'agents cannot see Billing');
reset role;

-- the free licence moves to someone else when the owner leaves; people already there pay from next month
update public.profiles set is_active = true where id = :outsider;
update public.profiles set is_active = false where id = :staff;
select pg_temp.ok((select kind = 'free' from private.shop_licences where profile_id = :outsider and ends_on is null), 'free licence moves when the free user leaves');
delete from private.shop_licences where shop_id = :shop;
update public.profiles set is_active = true where id = :staff;
delete from private.shop_licences where shop_id = :shop;
select private.licence_sync(:shop, (date_trunc('month', private.today_local()) + interval '1 month')::date);
select pg_temp.ok((select kind = 'free' from private.shop_licences where profile_id = :staff and ends_on is null)
                  and (select starts_on = (date_trunc('month', private.today_local()) + interval '1 month')::date from private.shop_licences where profile_id = :outsider and ends_on is null),
  'existing extra users start paying on the 1st of next month');
rollback;
