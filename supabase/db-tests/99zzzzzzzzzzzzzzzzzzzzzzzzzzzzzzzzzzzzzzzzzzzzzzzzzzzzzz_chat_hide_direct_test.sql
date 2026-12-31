-- 0200: hide a direct chat from your own list; it comes back with the next message or when opened again.
\ir _helpers.sql

select pg_temp.ok(not has_function_privilege('anon', 'public.chat_hide_direct(uuid, boolean)', 'execute'), 'visitors cannot hide chats');

select pg_temp.login(:manager);
select public.chat_direct(:staff::uuid) as dm \gset
select public.chat_send(:'dm', 'Hello there') as m1 \gset
select public.chat_create_room('group', 'Hide test group', null, false, array[:staff::uuid]) as grp \gset
reset role;

select pg_temp.login(:staff);
select pg_temp.ok(exists (select 1 from jsonb_array_elements(public.chat_my_rooms() -> 'rooms') r where r ->> 'id' = :'dm'), 'staff sees the direct chat');
select public.chat_hide_direct(:'dm');
select pg_temp.ok(not exists (select 1 from jsonb_array_elements(public.chat_my_rooms() -> 'rooms') r where r ->> 'id' = :'dm'), 'hidden: gone from my list');
select pg_temp.throws(format('select public.chat_hide_direct(%L)', :'grp'), 'not_found', 'groups and channels cannot be hidden (leave them instead)');
reset role;
select pg_temp.ok((select last_read_id from public.chat_members where room_id = :'dm' and profile_id = :staff) = :m1, 'hiding marks it read');
select pg_temp.ok(exists (select 1 from public.chat_messages where id = :m1), 'nothing is deleted');

-- The other person still sees it
select pg_temp.login(:manager);
select pg_temp.ok(exists (select 1 from jsonb_array_elements(public.chat_my_rooms() -> 'rooms') r where r ->> 'id' = :'dm'), 'the other person still sees it');
reset role;

-- Someone who is not in it cannot hide it
select pg_temp.login(:staff2);
select pg_temp.throws(format('select public.chat_hide_direct(%L)', :'dm'), 'not_found', 'only the two people in a direct chat can hide it');
reset role;

-- A new message brings it back
update public.chat_members set hidden_at = now() - interval '1 minute' where room_id = :'dm' and profile_id = :staff;
select pg_temp.login(:manager);
select public.chat_send(:'dm', 'Are you there?');
reset role;
select pg_temp.login(:staff);
select pg_temp.ok(exists (select 1 from jsonb_array_elements(public.chat_my_rooms() -> 'rooms') r where r ->> 'id' = :'dm' and (r ->> 'unread')::int = 1), 'a new message brings it back, unread');
-- Opening it again (New direct message / Directory) brings it back too
select public.chat_hide_direct(:'dm');
select pg_temp.ok(not exists (select 1 from jsonb_array_elements(public.chat_my_rooms() -> 'rooms') r where r ->> 'id' = :'dm'), 'hidden again');
select pg_temp.ok(public.chat_direct(:manager::uuid) = :'dm'::uuid, 'opening it again gives the same conversation');
select pg_temp.ok(exists (select 1 from jsonb_array_elements(public.chat_my_rooms() -> 'rooms') r where r ->> 'id' = :'dm'), 'opening it again shows it in my list');
reset role;
