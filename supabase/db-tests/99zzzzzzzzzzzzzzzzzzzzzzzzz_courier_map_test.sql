-- 0158: the courier home map lists active shops with a location (couriers only).
\ir _helpers.sql
\set c1 '''aaaaaaaa-0000-0000-0000-000000000004'''
\set zone '''40000000-0000-0000-0000-000000000001'''
update public.profiles set role_id = (select id from public.admin_roles where key = 'courier') where id = :c1;
insert into public.partner_shops (id, name, zone_id, address_line, phone, sells, is_pickup, is_active, lat, lng) values
  ('6c000000-0000-0000-0000-0000000000a1', 'Map Seller', :zone, 'Bole 2', '+251911000061', true, false, true, 9.0, 38.79),
  ('6c000000-0000-0000-0000-0000000000a2', 'Map Pickup', :zone, 'Piassa 1', '+251911000062', false, true, true, 9.05, 38.75),
  ('6c000000-0000-0000-0000-0000000000a3', 'Map Closed', :zone, 'Kazanchis', '+251911000063', true, true, false, 9.02, 38.76),
  ('6c000000-0000-0000-0000-0000000000a4', 'Map No Location', :zone, 'Merkato', '+251911000064', true, true, true, null, null);

select pg_temp.login(:c1);
select pg_temp.ok((select count(*) from public.courier_map_shops() where name like 'Map %') = 2, 'courier sees active shops with a location');
select pg_temp.ok(not exists (select 1 from public.courier_map_shops() where name in ('Map Closed', 'Map No Location')), 'closed shops and shops without a location are not on the map');
select pg_temp.ok((select sells and not is_pickup from public.courier_map_shops() where name = 'Map Seller'), 'the map knows selling vs pick-up shops');
reset role;
select pg_temp.login(:customer);
select pg_temp.throws($$select * from public.courier_map_shops()$$, 'forbidden%', 'customers cannot read the courier map');
reset role;
select pg_temp.login(:staff);
select pg_temp.throws($$select * from public.courier_map_shops()$$, 'forbidden%', 'staff without deliveries.own cannot read it');
reset role;
set role anon;
select pg_temp.throws($$select * from public.courier_map_shops()$$, 'permission denied%', 'not for visitors');
reset role;
rollback;
