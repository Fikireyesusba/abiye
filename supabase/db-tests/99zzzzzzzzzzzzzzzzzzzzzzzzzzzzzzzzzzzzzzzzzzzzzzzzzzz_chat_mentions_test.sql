-- 0197: team chat mentions — <@person> for members of the conversation, <@all> in channels and groups.
\ir _helpers.sql

select pg_temp.ok((select relrowsecurity from pg_class where oid = 'public.chat_mentions'::regclass)
                  and not has_table_privilege('authenticated', 'public.chat_mentions', 'select')
                  and not has_table_privilege('anon', 'public.chat_mentions', 'select'), 'chat_mentions: RLS, no direct access');
select pg_temp.ok(not has_function_privilege('authenticated', 'private.chat_record_mentions(bigint)', 'execute'), 'mentions are recorded only by the chat functions');

select pg_temp.login(:manager);
select public.chat_create_room('group', 'Mention team', null, false, array[:staff::uuid, :staff2::uuid]) as grp \gset
select public.chat_send(:'grp', format('Hi <@%s>, and <@%s> (not a member) and myself <@%s>', :staff::text, 'cccccccc-0000-0000-0000-000000000001', :manager::text)) as m1 \gset
reset role;
select pg_temp.ok((select array_agg(profile_id) from public.chat_mentions where message_id = :m1) = array[:staff::uuid], 'only members are mentioned, never the author');

select pg_temp.login(:staff);
select (select r from jsonb_array_elements(public.chat_my_rooms() -> 'rooms') r where r ->> 'id' = :'grp') as room \gset
select pg_temp.ok((:'room'::jsonb ->> 'mentions')::int = 1 and (:'room'::jsonb -> 'last_mention' ->> 'id')::bigint = :m1
                  and :'room'::jsonb -> 'last_mention' ->> 'author' is not null and not (:'room'::jsonb -> 'last_mention' ->> 'all')::boolean, 'staff: one unread mention, who and which');
reset role;
select pg_temp.login(:staff2);
select pg_temp.ok((select (r ->> 'mentions')::int from jsonb_array_elements(public.chat_my_rooms() -> 'rooms') r where r ->> 'id' = :'grp') = 0, 'staff2: not mentioned');
reset role;

-- @all reaches every member but the author
select pg_temp.login(:manager);
select public.chat_send(:'grp', 'Meeting now <@all>') as m2 \gset
reset role;
select pg_temp.ok((select count(*) from public.chat_mentions where message_id = :m2 and is_all) = 2
                  and not exists (select 1 from public.chat_mentions where message_id = :m2 and profile_id = :manager), '@all: everyone in the group except the author');

select pg_temp.login(:staff2);
select pg_temp.ok((select (r -> 'last_mention' ->> 'all')::boolean from jsonb_array_elements(public.chat_my_rooms() -> 'rooms') r where r ->> 'id' = :'grp'), 'staff2: mentioned through @all');
select pg_temp.ok((select bool_and((x ->> 'mention')::boolean = ((x ->> 'id')::bigint = :m2)) from jsonb_array_elements(public.chat_room(:'grp') -> 'messages') x)
                  and public.chat_room(:'grp') ->> 'me' = :staff2::text, 'the room marks messages that mention me');
select pg_temp.ok((select (r ->> 'mentions')::int from jsonb_array_elements(public.chat_my_rooms() -> 'rooms') r where r ->> 'id' = :'grp') = 0, 'opening the room clears the mention count');
-- editing adds a mention
select public.chat_send(:'grp', 'Thanks') as m3 \gset
select public.chat_edit(:m3, format('Thanks <@%s>', :staff::text));
reset role;
select pg_temp.ok(exists (select 1 from public.chat_mentions where message_id = :m3 and profile_id = :staff), 'editing a message records new mentions');

-- removed messages do not count
select pg_temp.login(:staff);
select pg_temp.ok((select (r ->> 'mentions')::int from jsonb_array_elements(public.chat_my_rooms() -> 'rooms') r where r ->> 'id' = :'grp') = 3, 'staff: three unread mentions');
reset role;
select pg_temp.login(:manager);
select public.chat_delete(:m2);
reset role;
select pg_temp.login(:staff);
select pg_temp.ok((select (r ->> 'mentions')::int from jsonb_array_elements(public.chat_my_rooms() -> 'rooms') r where r ->> 'id' = :'grp') = 2, 'a removed message no longer counts');
reset role;

-- direct chats: @all means nothing, the other person can be mentioned
select pg_temp.login(:manager);
select public.chat_direct(:staff::uuid) as dm \gset
select public.chat_send(:'dm', 'psst <@all>') as m4 \gset
select public.chat_send(:'dm', format('<@%s> look', :staff::text)) as m5 \gset
reset role;
select pg_temp.ok(not exists (select 1 from public.chat_mentions where message_id = :m4) and exists (select 1 from public.chat_mentions where message_id = :m5 and profile_id = :staff),
  'direct chat: no @all, the other person can be mentioned');
rollback;
