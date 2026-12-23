-- 0183: Team chat (Abiye Chat) — internal communication for office staff: channels, groups and direct chats.
--   * Every active office staff member (not couriers / shop users) can use it: direct chats with anyone, join public
--     channels, write in rooms they are a member of.
--   * Channels and groups are created by team leads: "chat.create" (Manager and Super Admin by default, can be given
--     to anyone). The creator owns the room: rename, topic, members, archive.
--   * "chat.manage" (Super Admin by default): manages every channel and group (members, names, archive, remove
--     messages). Direct chats stay private to their two people.
--   * Text only: no files, pictures or attachments (it is not for file sharing).
--   * Tables are read through security-definer functions only; nothing is granted to anon / authenticated.

-- ---------------------------------------------------------------- tables
create table if not exists public.chat_rooms (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('channel', 'group', 'direct')),
  name text check (name is null or char_length(name) between 2 and 60),
  topic text check (topic is null or char_length(topic) <= 200),
  is_private boolean not null default false,
  direct_key text unique,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  archived_at timestamptz,
  last_message_at timestamptz,
  check ((kind = 'direct') = (direct_key is not null)),
  check (kind = 'direct' or name is not null)
);
create unique index if not exists chat_rooms_channel_name on public.chat_rooms (lower(name)) where kind = 'channel' and archived_at is null;

create table if not exists public.chat_members (
  room_id uuid not null references public.chat_rooms (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'member')),
  last_read_id bigint not null default 0,
  joined_at timestamptz not null default now(),
  primary key (room_id, profile_id)
);
create index if not exists chat_members_profile on public.chat_members (profile_id);

create table if not exists public.chat_messages (
  id bigint generated always as identity primary key,
  room_id uuid not null references public.chat_rooms (id) on delete cascade,
  author_id uuid references public.profiles (id) on delete set null,
  body text not null check (char_length(body) between 1 and 4000),
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  deleted_at timestamptz,
  deleted_by uuid references public.profiles (id) on delete set null
);
create index if not exists chat_messages_room on public.chat_messages (room_id, id);

alter table public.chat_rooms enable row level security;
alter table public.chat_members enable row level security;
alter table public.chat_messages enable row level security;
revoke all on public.chat_rooms, public.chat_members, public.chat_messages from anon, authenticated;
grant all on public.chat_rooms, public.chat_members, public.chat_messages to service_role;
-- No direct access for signed-in users: everything goes through the functions below.
drop policy if exists chat_rooms_none on public.chat_rooms;
create policy chat_rooms_none on public.chat_rooms for all to authenticated using (false) with check (false);
drop policy if exists chat_members_none on public.chat_members;
create policy chat_members_none on public.chat_members for all to authenticated using (false) with check (false);
drop policy if exists chat_messages_none on public.chat_messages;
create policy chat_messages_none on public.chat_messages for all to authenticated using (false) with check (false);

-- ---------------------------------------------------------------- permissions
insert into public.admin_permissions (key, description, audience) values
  ('chat.create', 'Team chat: create channels and groups (team leads)', 'staff'),
  ('chat.manage', 'Team chat: manage every channel and group (members, names, archive, remove messages)', 'staff')
on conflict (key) do nothing;
insert into public.role_permissions (role_id, permission_key, access)
select r.id, x.p, 'edit' from public.admin_roles r
  join (values ('super_admin', 'chat.create'), ('super_admin', 'chat.manage'), ('manager', 'chat.create')) x(role_key, p) on x.role_key = r.key
on conflict do nothing;

-- ---------------------------------------------------------------- helpers
-- Who may use the chat: active office staff (the same people as the calendar).
create or replace function private.chat_user() returns uuid
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or not private.is_office_staff() then perform private.app_error('forbidden'); end if;
  return (select auth.uid());
end $$;

create or replace function private.chat_is_staff(p uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles pr join public.admin_roles r on r.id = pr.role_id
                  where pr.id = p and pr.is_active and r.key not in ('courier', 'partner'))
$$;

-- May the signed-in person change this room (name, topic, members, archive)? Owner, or chat.manage for channels / groups.
create or replace function private.chat_can_admin(p_room public.chat_rooms) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_room.kind <> 'direct' and (
    private.has_permission('chat.manage')
    or exists (select 1 from public.chat_members m where m.room_id = p_room.id and m.profile_id = (select auth.uid()) and m.role = 'owner'))
$$;

create or replace function private.chat_name(p uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(nullif(trim(full_name), ''), 'Staff member') from public.profiles where id = p
$$;

revoke all on function private.chat_user(), private.chat_is_staff(uuid), private.chat_can_admin(public.chat_rooms), private.chat_name(uuid) from public;
grant execute on function private.chat_user(), private.chat_is_staff(uuid), private.chat_can_admin(public.chat_rooms), private.chat_name(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------- my rooms (side bar)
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
               'unread', (select count(*) from public.chat_messages x where x.room_id = r.id and x.id > m.last_read_id and x.author_id is distinct from v_me and x.deleted_at is null))
             order by r.kind = 'direct', coalesce(r.last_message_at, r.created_at) desc)
        from public.chat_members m join public.chat_rooms r on r.id = m.room_id
       where m.profile_id = v_me and r.archived_at is null), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------- one room: details + messages (and mark read)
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
                    'created_at', x.created_at, 'edited', x.edited_at is not null) order by x.id), '[]'::jsonb)
                  from (select * from public.chat_messages
                         where room_id = v_r.id and id > coalesce(p_after, 0)
                         order by id desc limit 200) x),
    'edited_since', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'body', case when x.deleted_at is null then x.body end, 'deleted', x.deleted_at is not null, 'edited', x.edited_at is not null)), '[]'::jsonb)
                       from public.chat_messages x
                      where x.room_id = v_r.id and coalesce(p_after, 0) > 0 and x.id <= p_after
                        and greatest(x.edited_at, x.deleted_at) > now() - interval '2 minutes'));
end $$;

-- ---------------------------------------------------------------- messages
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
end $$;

-- The author removes their own message; chat.manage removes any message in a channel or group.
create or replace function public.chat_delete(p_message bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := private.chat_user();
  v_m public.chat_messages;
  v_r public.chat_rooms;
begin
  select * into v_m from public.chat_messages where id = p_message;
  if v_m.id is null or v_m.deleted_at is not null then perform private.app_error('not_found'); end if;
  select * into v_r from public.chat_rooms where id = v_m.room_id;
  if v_m.author_id is distinct from v_me then
    if not (v_r.kind <> 'direct' and private.has_permission('chat.manage')) then perform private.app_error('forbidden'); end if;
    perform private.audit('chat_message_removed', 'chat_room', v_r.id::text, null, null, jsonb_build_object('message', v_m.id, 'author', v_m.author_id));
  end if;
  update public.chat_messages set deleted_at = now(), deleted_by = v_me where id = p_message;
end $$;

-- ---------------------------------------------------------------- people and direct chats
create or replace function public.chat_people(p_search text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := private.chat_user(); v_q text := nullif(trim(coalesce(p_search, '')), '');
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', p.id, 'name', private.chat_name(p.id), 'role', r.name, 'on_duty', p.on_duty) order by private.chat_name(p.id))
      from public.profiles p join public.admin_roles r on r.id = p.role_id
     where p.is_active and r.key not in ('courier', 'partner') and p.id <> v_me
       and (v_q is null or p.full_name ilike '%' || replace(replace(v_q, '%', ''), '_', '') || '%')), '[]'::jsonb);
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
  return v_id;
end $$;

-- ---------------------------------------------------------------- channels and groups
create or replace function public.chat_create_room(p_kind text, p_name text, p_topic text default null, p_private boolean default false, p_members uuid[] default '{}')
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := private.chat_user();
  v_name text := regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g');
  v_id uuid;
  v_p uuid;
begin
  if not (private.has_permission('chat.create') or private.has_permission('chat.manage')) then perform private.app_error('forbidden'); end if;
  if p_kind not in ('channel', 'group') then perform private.app_error('invalid_request'); end if;
  if char_length(v_name) < 2 or char_length(v_name) > 60 then perform private.app_error('invalid_name'); end if;
  if char_length(coalesce(p_topic, '')) > 200 then perform private.app_error('invalid_request'); end if;
  if p_kind = 'channel' and exists (select 1 from public.chat_rooms where kind = 'channel' and archived_at is null and lower(name) = lower(v_name)) then
    perform private.app_error('chat_name_taken');
  end if;
  insert into public.chat_rooms (kind, name, topic, is_private, created_by)
  values (p_kind, v_name, nullif(trim(coalesce(p_topic, '')), ''), p_kind = 'group' or coalesce(p_private, false), v_me)
  returning id into v_id;
  insert into public.chat_members (room_id, profile_id, role) values (v_id, v_me, 'owner');
  foreach v_p in array coalesce(p_members, '{}') loop
    if v_p <> v_me and private.chat_is_staff(v_p) then
      insert into public.chat_members (room_id, profile_id) values (v_id, v_p) on conflict do nothing;
    end if;
  end loop;
  perform private.audit('chat_room_created', 'chat_room', v_id::text, null, null, jsonb_build_object('kind', p_kind, 'name', v_name, 'private', p_kind = 'group' or coalesce(p_private, false)));
  return v_id;
end $$;

create or replace function public.chat_update_room(p_room uuid, p_name text, p_topic text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := private.chat_user();
  v_r public.chat_rooms;
  v_name text := regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g');
begin
  select * into v_r from public.chat_rooms where id = p_room;
  if v_r.id is null then perform private.app_error('not_found'); end if;
  if not private.chat_can_admin(v_r) then perform private.app_error('forbidden'); end if;
  if char_length(v_name) < 2 or char_length(v_name) > 60 then perform private.app_error('invalid_name'); end if;
  if char_length(coalesce(p_topic, '')) > 200 then perform private.app_error('invalid_request'); end if;
  if v_r.kind = 'channel' and exists (select 1 from public.chat_rooms where kind = 'channel' and archived_at is null and lower(name) = lower(v_name) and id <> p_room) then
    perform private.app_error('chat_name_taken');
  end if;
  update public.chat_rooms set name = v_name, topic = nullif(trim(coalesce(p_topic, '')), '') where id = p_room;
  perform private.audit('chat_room_updated', 'chat_room', p_room::text, null, null, jsonb_build_object('name', v_name));
end $$;

create or replace function public.chat_set_member(p_room uuid, p_profile uuid, p_member boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := private.chat_user();
  v_r public.chat_rooms;
begin
  select * into v_r from public.chat_rooms where id = p_room;
  if v_r.id is null then perform private.app_error('not_found'); end if;
  if not private.chat_can_admin(v_r) then perform private.app_error('forbidden'); end if;
  if v_r.archived_at is not null then perform private.app_error('chat_archived'); end if;
  if p_member then
    if not private.chat_is_staff(p_profile) then perform private.app_error('invalid_request'); end if;
    insert into public.chat_members (room_id, profile_id) values (p_room, p_profile) on conflict do nothing;
  else
    -- An owner is not removed by others (they leave themselves); the last owner keeps the room manageable.
    if exists (select 1 from public.chat_members where room_id = p_room and profile_id = p_profile and role = 'owner') and p_profile <> v_me
       and not private.has_permission('chat.manage') then
      perform private.app_error('forbidden');
    end if;
    delete from public.chat_members where room_id = p_room and profile_id = p_profile;
  end if;
  perform private.audit(case when p_member then 'chat_member_added' else 'chat_member_removed' end, 'chat_room', p_room::text, null, null, jsonb_build_object('profile', p_profile));
end $$;

-- Join a public channel; leave a channel or group (not a direct chat).
create or replace function public.chat_join(p_room uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.chat_user(); v_r public.chat_rooms;
begin
  select * into v_r from public.chat_rooms where id = p_room;
  if v_r.id is null or v_r.kind <> 'channel' or v_r.is_private then perform private.app_error('not_found'); end if;
  if v_r.archived_at is not null then perform private.app_error('chat_archived'); end if;
  insert into public.chat_members (room_id, profile_id, last_read_id)
  values (p_room, v_me, coalesce((select max(id) from public.chat_messages where room_id = p_room), 0)) on conflict do nothing;
end $$;

create or replace function public.chat_leave(p_room uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.chat_user(); v_r public.chat_rooms;
begin
  select * into v_r from public.chat_rooms where id = p_room;
  if v_r.id is null or v_r.kind = 'direct' then perform private.app_error('not_found'); end if;
  delete from public.chat_members where room_id = p_room and profile_id = v_me;
  -- The last owner left: the longest member becomes the owner.
  if not exists (select 1 from public.chat_members where room_id = p_room and role = 'owner') then
    update public.chat_members set role = 'owner'
     where room_id = p_room and profile_id = (select profile_id from public.chat_members where room_id = p_room order by joined_at limit 1);
  end if;
end $$;

create or replace function public.chat_archive_room(p_room uuid, p_archived boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.chat_user(); v_r public.chat_rooms;
begin
  select * into v_r from public.chat_rooms where id = p_room;
  if v_r.id is null then perform private.app_error('not_found'); end if;
  if not private.chat_can_admin(v_r) then perform private.app_error('forbidden'); end if;
  if not p_archived and v_r.kind = 'channel'
     and exists (select 1 from public.chat_rooms where kind = 'channel' and archived_at is null and lower(name) = lower(v_r.name) and id <> p_room) then
    perform private.app_error('chat_name_taken');
  end if;
  update public.chat_rooms set archived_at = case when p_archived then coalesce(archived_at, now()) end where id = p_room;
  perform private.audit(case when p_archived then 'chat_room_archived' else 'chat_room_restored' end, 'chat_room', p_room::text, null, null, null);
end $$;

-- Public channels to browse and join.
create or replace function public.chat_browse() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := private.chat_user();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'topic', r.topic,
             'members', (select count(*) from public.chat_members m where m.room_id = r.id),
             'joined', exists (select 1 from public.chat_members m where m.room_id = r.id and m.profile_id = v_me)) order by lower(r.name))
      from public.chat_rooms r where r.kind = 'channel' and not r.is_private and r.archived_at is null), '[]'::jsonb);
end $$;

-- Admin: every channel and group (archived too). Direct chats: only how many there are — never their messages.
create or replace function public.chat_admin_rooms() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.chat_user();
  if not private.can_view('chat.manage') then perform private.app_error('forbidden'); end if;
  return jsonb_build_object(
    'rooms', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'name', r.name, 'topic', r.topic, 'is_private', r.is_private,
               'archived', r.archived_at is not null, 'created_by', private.chat_name(r.created_by), 'created_at', r.created_at,
               'last_message_at', r.last_message_at,
               'members', (select count(*) from public.chat_members m where m.room_id = r.id),
               'messages', (select count(*) from public.chat_messages x where x.room_id = r.id and x.deleted_at is null))
             order by r.archived_at is not null, r.kind, lower(r.name))
        from public.chat_rooms r where r.kind <> 'direct'), '[]'::jsonb),
    'direct_chats', (select count(*) from public.chat_rooms where kind = 'direct'));
end $$;

revoke all on function public.chat_my_rooms(), public.chat_room(uuid, bigint), public.chat_send(uuid, text), public.chat_edit(bigint, text),
  public.chat_delete(bigint), public.chat_people(text), public.chat_direct(uuid), public.chat_create_room(text, text, text, boolean, uuid[]),
  public.chat_update_room(uuid, text, text), public.chat_set_member(uuid, uuid, boolean), public.chat_join(uuid), public.chat_leave(uuid),
  public.chat_archive_room(uuid, boolean), public.chat_browse(), public.chat_admin_rooms() from public, anon;
grant execute on function public.chat_my_rooms(), public.chat_room(uuid, bigint), public.chat_send(uuid, text), public.chat_edit(bigint, text),
  public.chat_delete(bigint), public.chat_people(text), public.chat_direct(uuid), public.chat_create_room(text, text, text, boolean, uuid[]),
  public.chat_update_room(uuid, text, text), public.chat_set_member(uuid, uuid, boolean), public.chat_join(uuid), public.chat_leave(uuid),
  public.chat_archive_room(uuid, boolean), public.chat_browse(), public.chat_admin_rooms() to authenticated, service_role;
