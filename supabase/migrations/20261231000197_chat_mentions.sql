-- 0197: Team chat mentions. Write @Name (a member of the conversation) or @all (everyone in a channel or group).
--   * The message keeps the mention as a token: <@profile-id> or <@all>. The page shows it as @Name.
--   * chat_mentions records who was mentioned (members only; never the author). Editing a message records new mentions.
--   * chat_my_rooms gives each conversation's unread mentions and the newest one (who, where), so the portal plays a
--     different sound and shows a "mentioned you" pop-up and an @ badge. chat_room marks messages that mention me.
-- Re-runnable.

create table if not exists public.chat_mentions (
  message_id bigint not null references public.chat_messages (id) on delete cascade,
  room_id uuid not null references public.chat_rooms (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  is_all boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (message_id, profile_id)
);
create index if not exists chat_mentions_profile on public.chat_mentions (profile_id, room_id, message_id);
alter table public.chat_mentions enable row level security;
revoke all on public.chat_mentions from anon, authenticated;
grant all on public.chat_mentions to service_role;
drop policy if exists chat_mentions_none on public.chat_mentions;
create policy chat_mentions_none on public.chat_mentions for all to authenticated using (false) with check (false);

-- Records the mentions in one message (people: members of the room, not the author; @all: channels and groups only).
create or replace function private.chat_record_mentions(p_message bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_m public.chat_messages;
  v_kind text;
  v_all boolean;
begin
  select * into v_m from public.chat_messages where id = p_message;
  if v_m.id is null then return; end if;
  select kind into v_kind from public.chat_rooms where id = v_m.room_id;
  v_all := v_kind <> 'direct' and v_m.body like '%<@all>%';
  insert into public.chat_mentions (message_id, room_id, profile_id, is_all)
  select v_m.id, v_m.room_id, cm.profile_id, v_all and not (v_m.body like '%<@' || cm.profile_id::text || '>%')
    from public.chat_members cm
   where cm.room_id = v_m.room_id and cm.profile_id is distinct from v_m.author_id
     and (v_all or v_m.body like '%<@' || cm.profile_id::text || '>%')
  on conflict (message_id, profile_id) do nothing;
end $$;
revoke all on function private.chat_record_mentions(bigint) from public, anon, authenticated;

create or replace function public.chat_send(p_room uuid, p_body text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := private.chat_user();
  v_r public.chat_rooms;
  v_body text := trim(coalesce(p_body, ''));
  v_id bigint;
begin
  select * into v_r from public.chat_rooms where id = p_room;
  if v_r.id is null or not exists (select 1 from public.chat_members where room_id = p_room and profile_id = v_me) then perform private.app_error('not_found'); end if;
  if v_r.archived_at is not null then perform private.app_error('chat_archived'); end if;
  if char_length(v_body) < 1 or char_length(v_body) > 4000 then perform private.app_error('invalid_request'); end if;
  insert into public.chat_messages (room_id, author_id, body) values (p_room, v_me, v_body) returning id into v_id;
  if v_body like '%<@%' then perform private.chat_record_mentions(v_id); end if;
  update public.chat_rooms set last_message_at = now() where id = p_room;
  update public.chat_members set last_read_id = v_id where room_id = p_room and profile_id = v_me;
  return v_id;
end $$;

create or replace function public.chat_edit(p_message bigint, p_body text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := private.chat_user();
  v_m public.chat_messages;
  v_body text := trim(coalesce(p_body, ''));
begin
  select * into v_m from public.chat_messages where id = p_message;
  if v_m.id is null or v_m.author_id is distinct from v_me or v_m.deleted_at is not null then perform private.app_error('not_found'); end if;
  if exists (select 1 from public.chat_rooms where id = v_m.room_id and archived_at is not null) then perform private.app_error('chat_archived'); end if;
  if char_length(v_body) < 1 or char_length(v_body) > 4000 then perform private.app_error('invalid_request'); end if;
  update public.chat_messages set body = v_body, edited_at = now() where id = p_message;
  if v_body like '%<@%' then perform private.chat_record_mentions(p_message); end if;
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
       where m.profile_id = v_me and r.archived_at is null), '[]'::jsonb));
end $$;

create or replace function public.chat_room(p_room uuid, p_after bigint default 0) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := private.chat_user();
  v_r public.chat_rooms;
  v_member public.chat_members;
  v_last bigint;
begin
  select * into v_r from public.chat_rooms where id = p_room;
  if v_r.id is null then perform private.app_error('not_found'); end if;
  select * into v_member from public.chat_members where room_id = p_room and profile_id = v_me;
  -- Members read; anyone reads a public channel (to decide to join); chat.manage reads channels and groups, never direct chats.
  if v_member.room_id is null and not (v_r.kind = 'channel' and not v_r.is_private and v_r.archived_at is null)
     and not (v_r.kind <> 'direct' and private.can_view('chat.manage')) then
    perform private.app_error('not_found');
  end if;
  select max(id) into v_last from public.chat_messages where room_id = p_room;
  if v_member.room_id is not null and coalesce(v_last, 0) > v_member.last_read_id then
    update public.chat_members set last_read_id = v_last where room_id = p_room and profile_id = v_me;
  end if;
  return jsonb_build_object(
    'me', v_me,
    'room', jsonb_build_object('id', v_r.id, 'kind', v_r.kind, 'topic', v_r.topic, 'is_private', v_r.is_private, 'archived', v_r.archived_at is not null,
      'name', case when v_r.kind = 'direct' then (select private.chat_name(o.profile_id) from public.chat_members o where o.room_id = v_r.id and o.profile_id <> v_me limit 1) else v_r.name end,
      'created_by', private.chat_name(v_r.created_by), 'created_at', v_r.created_at),
    'joined', v_member.room_id is not null,
    'can_write', v_member.room_id is not null and v_r.archived_at is null,
    'can_admin', private.chat_can_admin(v_r),
    'can_moderate', v_r.kind <> 'direct' and private.has_permission('chat.manage'),
    'members', (select coalesce(jsonb_agg(jsonb_build_object('id', m.profile_id, 'name', private.chat_name(m.profile_id), 'role', m.role) order by m.role, private.chat_name(m.profile_id)), '[]'::jsonb)
                  from public.chat_members m where m.room_id = v_r.id),
    'messages', (select coalesce(jsonb_agg(jsonb_build_object(
                    'id', x.id, 'author_id', x.author_id, 'author', private.chat_name(x.author_id), 'mine', x.author_id = v_me,
                    'body', case when x.deleted_at is null then x.body end, 'deleted', x.deleted_at is not null,
                    'created_at', x.created_at, 'edited', x.edited_at is not null,
                    'mention', x.deleted_at is null and exists (select 1 from public.chat_mentions cm where cm.message_id = x.id and cm.profile_id = v_me)) order by x.id), '[]'::jsonb)
                  from (select * from public.chat_messages
                         where room_id = v_r.id and id > coalesce(p_after, 0)
                         order by id desc limit 200) x),
    'edited_since', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'body', case when x.deleted_at is null then x.body end, 'deleted', x.deleted_at is not null, 'edited', x.edited_at is not null)), '[]'::jsonb)
                       from public.chat_messages x
                      where x.room_id = v_r.id and coalesce(p_after, 0) > 0 and x.id <= p_after
                        and greatest(x.edited_at, x.deleted_at) > now() - interval '2 minutes'));
end $$;

grant execute on function public.chat_my_rooms(), public.chat_room(uuid, bigint), public.chat_send(uuid, text), public.chat_edit(bigint, text) to authenticated;

-- CHECK: should return true
-- select exists (select 1 from pg_class where relname = 'chat_mentions') and exists (select 1 from pg_proc where proname = 'chat_record_mentions');
