-- 0102: the shop owner manages agents; public shop pages show name / city only while the shop sells.
\ir _helpers.sql
update public.website_settings set value = value || '{"selling": true}' where key = 'marketplace';
update public.profiles set role_id = (select id from public.admin_roles where key = 'partner') where id = :staff;
insert into public.profiles (id, full_name, role_id) select :outsider, 'Other Shop Clerk', id from public.admin_roles where key = 'partner';
insert into public.partner_shops (id, name, zone_id, address_line, phone, sells, is_pickup) values
  ('5c000000-0000-0000-0000-00000000000a', 'Merkato Phones & More', '40000000-0000-0000-0000-000000000001', 'Merkato 1', '+251911000003', true, false),
  ('5c000000-0000-0000-0000-00000000000b', 'Quiet Shop', '40000000-0000-0000-0000-000000000001', 'Piassa 3', '+251911000004', false, true);
insert into public.partner_staff (profile_id, shop_id) values (:staff, '5c000000-0000-0000-0000-00000000000a'), (:outsider, '5c000000-0000-0000-0000-00000000000b');

select pg_temp.ok((select slug = 'merkato-phones-more-5c00' from public.partner_shops where id = '5c000000-0000-0000-0000-00000000000a'),
  'new shop gets its public address from the name');

-- not the owner yet
select pg_temp.login(:staff);
select pg_temp.throws($$select public.merchant_team()$$, '%forbidden%', 'agent (not owner) cannot see the team');
select pg_temp.ok((public.partner_me() ->> 'is_owner')::boolean = false, 'Business app: not the owner');
select pg_temp.throws($$select public.admin_set_partner_owner('aaaaaaaa-0000-0000-0000-000000000003', true)$$, '%forbidden%', 'shop staff cannot make themselves owner');
reset role;
select pg_temp.login(:super);
select public.admin_set_partner_owner(:staff, true);
select pg_temp.ok((select is_owner from public.admin_partner_staff() where id = :staff), 'Super Admin: owner set, shown in the staff list');
reset role;

-- adding an agent: note the email first, then the app creates that account, then link it
insert into auth.users (id, email, created_at) values ('dddddddd-0000-0000-0000-000000000002', 'old@gmail.com', now() - interval '1 day');
select pg_temp.login(:staff);
select pg_temp.ok((public.partner_me() ->> 'is_owner')::boolean, 'Business app: owner');
select public.merchant_prepare_agent('Agent1@gmail.com', 'Agent One') as inv1 \gset
select pg_temp.throws($$select public.merchant_prepare_agent('old@gmail.com', 'Old Account')$$, '%invalid_request%', 'an existing account cannot be added (no take-over)');
select public.merchant_prepare_agent('agent2@gmail.com', 'Agent Two') as inv2 \gset
reset role;
insert into auth.users (id, email, created_at) values ('dddddddd-0000-0000-0000-000000000001', 'agent1@gmail.com', now());
select pg_temp.login(:staff);
select public.merchant_add_agent(:'inv1', 'dddddddd-0000-0000-0000-000000000001');
select pg_temp.ok((select jsonb_array_length(public.merchant_team()) = 2 and public.merchant_team() -> 1 ->> 'full_name' = 'Agent One'), 'owner adds an agent; team shows both');
select pg_temp.throws(format($$select public.merchant_add_agent(%L, 'dddddddd-0000-0000-0000-000000000001')$$, :'inv1'), '%not_found%', 'each note is used once');
select pg_temp.throws(format($$select public.merchant_add_agent(%L, 'cccccccc-0000-0000-0000-000000000001')$$, :'inv2'), '%user_not_found%', 'a customer account cannot be linked');
select pg_temp.throws(format($$select public.merchant_add_agent(%L, 'aaaaaaaa-0000-0000-0000-000000000005')$$, :'inv2'), '%user_not_found%', 'another shop''s staff cannot be linked');
select pg_temp.throws(format($$select public.merchant_add_agent(%L, 'dddddddd-0000-0000-0000-000000000002')$$, :'inv2'), '%user_not_found%', 'an older account cannot be linked');
select pg_temp.throws($$select public.merchant_set_agent_active('aaaaaaaa-0000-0000-0000-000000000005', false)$$, '%not_found%', 'cannot switch off another shop''s staff');
select pg_temp.throws($$select public.merchant_set_agent_active('aaaaaaaa-0000-0000-0000-000000000003', false)$$, '%cannot_modify_self%', 'owner cannot switch themselves off');
select public.merchant_set_agent_active('dddddddd-0000-0000-0000-000000000001', false);
reset role;
select pg_temp.login(:outsider);
select pg_temp.throws(format($$select public.merchant_add_agent(%L, 'dddddddd-0000-0000-0000-000000000001')$$, :'inv2'), '%forbidden%', 'another shop cannot use the note');
reset role;
select pg_temp.ok((select not is_active from public.profiles where id = 'dddddddd-0000-0000-0000-000000000001'), 'owner switches the agent off');
select pg_temp.ok((select count(*) from public.audit_logs where action in ('shop_agent_added', 'shop_agent_deactivated', 'shop_owner_set')) >= 3, 'activity log records the team changes');

-- the new agent works in the shop, but is not an owner
select pg_temp.login(:staff);
select public.merchant_set_agent_active('dddddddd-0000-0000-0000-000000000001', true);
reset role;
select pg_temp.login('dddddddd-0000-0000-0000-000000000001');
select pg_temp.ok((public.partner_me() ->> 'shop') = 'Merkato Phones & More', 'agent: Business app opens on the shop');
select pg_temp.throws($$select public.merchant_team()$$, '%forbidden%', 'agent cannot manage the team');
reset role;

-- 10 active people at most
insert into auth.users (id, email) select ('dddddddd-0000-0000-0000-0000000001' || lpad(g::text, 2, '0'))::uuid, 'a' || g || '@gmail.com' from generate_series(1, 8) g;
insert into public.profiles (id, full_name, role_id) select ('dddddddd-0000-0000-0000-0000000001' || lpad(g::text, 2, '0'))::uuid, 'Agent ' || g, r.id
  from generate_series(1, 8) g, public.admin_roles r where r.key = 'partner';
insert into public.partner_staff (profile_id, shop_id) select ('dddddddd-0000-0000-0000-0000000001' || lpad(g::text, 2, '0'))::uuid, '5c000000-0000-0000-0000-00000000000a' from generate_series(1, 8) g;
select pg_temp.login(:staff);
select pg_temp.throws($$select public.merchant_prepare_agent('eleven@gmail.com', 'Eleven')$$, '%invalid_request%', 'no more than 10 active people per shop');
reset role;

-- public shop pages
select slug as quiet from public.partner_shops where id = '5c000000-0000-0000-0000-00000000000b' \gset
set role anon;
select pg_temp.ok((select public.public_shop('merkato-phones-more-5c00') ->> 'name') = 'Merkato Phones & More'
                  and not (public.public_shop('merkato-phones-more-5c00') ? 'phone'), 'shop page: name and city, no phone / address');
select pg_temp.ok(public.public_shop(:'quiet') is null, 'shop that does not sell: no page');
select pg_temp.ok((select count(*) from public.public_shops(array['5c000000-0000-0000-0000-00000000000a', '5c000000-0000-0000-0000-00000000000b']::uuid[])) = 1, '"Sold by" only for selling shops');
select pg_temp.throws($$select * from public.partner_shops$$, '%permission denied%', 'shops table still closed to the public');
reset role;
update public.website_settings set value = value || '{"selling": false}' where key = 'marketplace';
set role anon;
select pg_temp.ok(public.public_shop('merkato-phones-more-5c00') is null, 'selling switched off: no shop pages');
reset role;
update public.website_settings set value = value || '{"selling": true}' where key = 'marketplace';
