-- 0200: Team chat — hide a direct message from your own list (31.12.2026).
--   * Only for direct chats, and only in your own list: the other person still sees it, and no message is deleted.
--   * It comes back when a new message arrives (from either of you), or when you open it again (Directory / New direct message).
-- Re-runnable.

alter table public.chat_members add column if not exists hidden_at timestamptz;

create or replace function public.chat_hide_direct(p_room uuid, p_hidden boolean default true) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := private.chat_user();
begin
  if not exists (select 1 from public.chat_rooms r join public.chat_members m on m.room_id = r.id
                  where r.id = p_room and r.kind = 'direct' and m.profile_id = v_me) then
    perform private.app_error('not_found');
  end if;
  -- Hiding also marks it read (nothing left to count in the menu).
  update public.chat_members
     set hidden_at = case when p_hidden then now() end,
         last_read_id = case when p_hidden then greatest(last_read_id, coalesce((select max(id) from public.chat_messages where room_id = p_room), 0)) else last_read_id end
   where room_id = p_room and profile_id = v_me;
end $$;

create or replace function public.chat_my_rooms() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := private.chat_user();
begin
  return jsonb_build_object(
    'me', v_me,
    'can_create', private.has_permission('chat.create') or private.has_permission('chat.manage'),
    'can_manage', private.can_view('chat.manage'),
    'rooms', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', r.id, 'kind', r.kind, 'is_private', r.is_private, 'role', m.role,
               'name', case when r.kind = 'direct' then (select private.chat_name(o.profile_id) from public.chat_members o where o.room_id = r.id and o.profile_id <> v_me limit 1) else r.name end,
               'other', case when r.kind = 'direct' then (select o.profile_id from public.chat_members o where o.room_id = r.id and o.profile_id <> v_me limit 1) end,
               'last_message_at', r.last_message_at,
               'unread', (select count(*) from public.chat_messages x where x.room_id = r.id and x.id > m.last_read_id and x.author_id is distinct from v_me and x.deleted_at is null),
               'mentions', (select count(*) from public.chat_mentions cm join public.chat_messages x on x.id = cm.message_id
                             where cm.room_id = r.id and cm.profile_id = v_me and cm.message_id > m.last_read_id and x.deleted_at is null),
               'last_mention', (select jsonb_build_object('id', x.id, 'author', private.chat_name(x.author_id), 'all', cm.is_all)
                                  from public.chat_mentions cm join public.chat_messages x on x.id = cm.message_id
                                 where cm.room_id = r.id and cm.profile_id = v_me and cm.message_id > m.last_read_id and x.deleted_at is null
                                 order by cm.message_id desc limit 1))
             order by r.kind = 'direct', coalesce(r.last_message_at, r.created_at) desc)
        from public.chat_members m join public.chat_rooms r on r.id = m.room_id
       where m.profile_id = v_me and r.archived_at is null
         -- 0200: a hidden direct chat comes back with the next message.
         and (m.hidden_at is null or coalesce(r.last_message_at, '-infinity'::timestamptz) > m.hidden_at)), '[]'::jsonb));
end $$;

create or replace function public.chat_direct(p_profile uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := private.chat_user();
  v_key text;
  v_id uuid;
begin
  if p_profile is null or p_profile = v_me or not private.chat_is_staff(p_profile) then perform private.app_error('invalid_request'); end if;
  v_key := least(v_me::text, p_profile::text) || ':' || greatest(v_me::text, p_profile::text);
  select id into v_id from public.chat_rooms where direct_key = v_key;
  if v_id is null then
    insert into public.chat_rooms (kind, is_private, direct_key, created_by) values ('direct', true, v_key, v_me)
    on conflict (direct_key) do nothing returning id into v_id;
    if v_id is null then select id into v_id from public.chat_rooms where direct_key = v_key; end if;
  end if;
  insert into public.chat_members (room_id, profile_id) values (v_id, v_me), (v_id, p_profile) on conflict do nothing;
  -- 0200: opening it again shows it again in my list.
  update public.chat_members set hidden_at = null where room_id = v_id and profile_id = v_me and hidden_at is not null;
  return v_id;
end $$;

revoke all on function public.chat_hide_direct(uuid, boolean) from public, anon;
grant execute on function public.chat_hide_direct(uuid, boolean) to authenticated;

-- CHECK: should return true
-- select exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'chat_members' and column_name = 'hidden_at') and exists (select 1 from pg_proc where proname = 'chat_hide_direct');
