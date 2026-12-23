-- 0183: team chat — channels, groups, direct chats; team leads create rooms; chat.manage manages them; text only.
\ir _helpers.sql

select pg_temp.ok((select bool_and(relrowsecurity) from pg_class where oid in ('public.chat_rooms'::regclass, 'public.chat_members'::regclass, 'public.chat_messages'::regclass)), 'chat tables have RLS');
select pg_temp.ok(not has_table_privilege('authenticated', 'public.chat_messages', 'select') and not has_table_privilege('anon', 'public.chat_rooms', 'select')
                  and not has_table_privilege('authenticated', 'public.chat_members', 'insert'), 'no direct table access');
select pg_temp.ok(not exists (select 1 from information_schema.columns where table_name = 'chat_messages' and column_name in ('file', 'attachment', 'image', 'file_path')), 'messages are text only');

-- staff cannot create rooms; a team lead (manager) can
select pg_temp.login(:staff);
select pg_temp.ok(not (public.chat_my_rooms() ->> 'can_create')::boolean and jsonb_array_length(public.chat_my_rooms() -> 'rooms') = 0, 'staff: no rooms, cannot create');
select pg_temp.throws($$select public.chat_create_room('channel', 'General', null, false, '{}')$$, 'forbidden', 'staff cannot create a channel');
reset role;

select pg_temp.login(:manager);
select pg_temp.ok((public.chat_my_rooms() ->> 'can_create')::boolean and not (public.chat_my_rooms() ->> 'can_manage')::boolean, 'manager: can create, not manage');
select public.chat_create_room('channel', '  General  ', 'Everything for everyone', false, '{}') as general \gset
select pg_temp.throws($$select public.chat_create_room('channel', 'general', null, false, '{}')$$, '%chat_name_taken%', 'channel names are unique');
select pg_temp.throws($$select public.chat_create_room('channel', 'x', null, false, '{}')$$, '%invalid_name%', 'name too short');
select public.chat_create_room('group', 'Night shift', null, false, array['aaaaaaaa-0000-0000-0000-000000000003'::uuid, 'cccccccc-0000-0000-0000-000000000001'::uuid]) as grp \gset
select public.chat_send(:'general', 'Welcome everyone') as m1 \gset
reset role;
select pg_temp.ok((select name from public.chat_rooms where id = :'general') = 'General', 'name trimmed');
select pg_temp.ok((select is_private from public.chat_rooms where id = :'grp') and (select count(*) from public.chat_members where room_id = :'grp') = 2,
  'groups are private; customers are never added');

-- staff: sees the group, browses and joins the public channel
select pg_temp.login(:staff);
select pg_temp.ok((select count(*) from jsonb_array_elements(public.chat_my_rooms() -> 'rooms') r where r ->> 'id' = :'grp') = 1, 'member sees the group');
select pg_temp.ok((public.chat_room(:'general') ->> 'joined') = 'false' and jsonb_array_length(public.chat_room(:'general') -> 'messages') = 1, 'public channel can be read before joining');
select pg_temp.throws(format('select public.chat_send(%L, %L)', :'general', 'hi'), 'not_found', 'cannot write before joining');
select public.chat_join(:'general');
select public.chat_send(:'general', 'Hello!') as m2 \gset
select pg_temp.throws(format('select public.chat_send(%L, %L)', :'general', ''), '%invalid_request%', 'empty message refused');
select pg_temp.throws(format('select public.chat_send(%L, %L)', :'general', repeat('a', 4001)), '%invalid_request%', 'max 4000 characters');
select pg_temp.throws(format('select public.chat_edit(%s, %L)', :m1, 'changed'), 'not_found', 'cannot edit someone else''s message');
select public.chat_edit(:m2, 'Hello all!');
select pg_temp.throws(format('select public.chat_delete(%s)', :m1), 'forbidden', 'cannot remove someone else''s message');
select pg_temp.throws(format('select public.chat_set_member(%L, %L, true)', :'grp', 'aaaaaaaa-0000-0000-0000-000000000004'), 'forbidden', 'a member cannot add people');
reset role;

-- unread counts and reading
select pg_temp.login(:manager);
select pg_temp.ok(((select r from jsonb_array_elements(public.chat_my_rooms() -> 'rooms') r where r ->> 'id' = :'general') ->> 'unread')::int = 1, 'manager: 1 unread in General');
select pg_temp.ok((select m ->> 'body' from jsonb_array_elements(public.chat_room(:'general') -> 'messages') m where (m ->> 'id')::bigint = :m2) = 'Hello all!', 'edited text shown');
select pg_temp.ok(((select r from jsonb_array_elements(public.chat_my_rooms() -> 'rooms') r where r ->> 'id' = :'general') ->> 'unread')::int = 0, 'opening the room marks it read');
select pg_temp.ok(jsonb_array_length(public.chat_room(:'general', :m1) -> 'messages') = 1, 'polling returns only newer messages');
-- the owner manages their group
select public.chat_set_member(:'grp', :staff2, true);
select public.chat_update_room(:'grp', 'Night team', 'Who works nights');
select public.chat_set_member(:'grp', :staff2, false);
reset role;
select pg_temp.ok((select name from public.chat_rooms where id = :'grp') = 'Night team' and (select count(*) from public.chat_members where room_id = :'grp') = 2, 'owner renamed and changed members');

-- direct chats: one per pair, private to the two
select pg_temp.login(:staff);
select public.chat_direct(:staff2) as dm \gset
select pg_temp.ok(public.chat_direct(:staff2) = :'dm', 'the same direct chat is reused');
select pg_temp.throws(format('select public.chat_direct(%L)', :customer), '%invalid_request%', 'no direct chat with customers');
select pg_temp.throws(format('select public.chat_direct(%L)', :staff), '%invalid_request%', 'no direct chat with yourself');
select public.chat_send(:'dm', 'Private hello');
select pg_temp.ok((select r ->> 'name' from jsonb_array_elements(public.chat_my_rooms() -> 'rooms') r where r ->> 'id' = :'dm') = 'staff2@test.local', 'direct chat named after the other person');
reset role;
select pg_temp.login(:staff2);
select pg_temp.ok(((select r from jsonb_array_elements(public.chat_my_rooms() -> 'rooms') r where r ->> 'id' = :'dm') ->> 'unread')::int = 1, 'the other person has 1 unread');
select pg_temp.throws(format('select public.chat_leave(%L)', :'dm'), 'not_found', 'a direct chat cannot be left');
select pg_temp.throws(format('select public.chat_room(%L)', :'grp'), 'not_found', 'non-members cannot read a group');
reset role;

-- admin (chat.manage): every channel and group, never direct messages
select pg_temp.login(:super);
select pg_temp.ok((public.chat_admin_rooms() ->> 'direct_chats')::int >= 1
                  and (select count(*) from jsonb_array_elements(public.chat_admin_rooms() -> 'rooms') r where r ->> 'id' in (:'general', :'grp')) = 2, 'admin lists channels and groups, only a count of direct chats');
select pg_temp.ok(jsonb_array_length(public.chat_room(:'grp') -> 'messages') >= 0, 'admin can open a group');
select pg_temp.throws(format('select public.chat_room(%L)', :'dm'), 'not_found', 'admin cannot read direct chats');
select public.chat_delete(:m2);
select public.chat_set_member(:'general', :staff2, true);
select public.chat_archive_room(:'general', true);
reset role;
select pg_temp.ok((select deleted_by = :super from public.chat_messages where id = :m2) and exists (select 1 from public.audit_logs where action = 'chat_message_removed'), 'admin removed a message (logged)');
select pg_temp.login(:staff);
select pg_temp.ok((select m ->> 'body' from jsonb_array_elements(public.chat_room(:'general') -> 'messages') m where (m ->> 'id')::bigint = :m2) is null, 'removed message has no text');
select pg_temp.throws(format('select public.chat_send(%L, %L)', :'general', 'still there?'), '%chat_archived%', 'archived: no new messages');
select pg_temp.ok((select count(*) from jsonb_array_elements(public.chat_my_rooms() -> 'rooms') r where r ->> 'id' = :'general') = 0, 'archived rooms leave the side bar');
select pg_temp.throws($$select public.chat_admin_rooms()$$, 'forbidden', 'staff cannot open chat admin');
reset role;
select pg_temp.login(:super);
select public.chat_archive_room(:'general', false);
reset role;
select pg_temp.ok((select archived_at is null from public.chat_rooms where id = :'general'), 'restored');
select pg_temp.ok((select count(*) from public.audit_logs where action in ('chat_room_created', 'chat_room_archived', 'chat_room_restored', 'chat_member_added', 'chat_member_removed')) >= 6, 'room changes in the Activity log');

-- couriers, shop users, customers and visitors cannot use it
select pg_temp.login(:customer);
select pg_temp.throws($$select public.chat_my_rooms()$$, 'forbidden', 'customers cannot use the chat');
reset role;
set role anon;
select pg_temp.throws($$select public.chat_my_rooms()$$, '%permission denied%', 'visitors cannot');
reset role;
rollback;
