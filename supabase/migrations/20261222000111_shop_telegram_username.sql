-- =============================================================================
-- 0111 Shop Telegram by username: the shop owner types a Telegram username (e.g. @xyz) in the Business app and paid
-- orders go to that person. Telegram only lets a bot write to someone who has opened it once, so that person opens
-- the Abiye shop bot and taps Start; the bot then knows their chat and links it (at once if they already did).
--   * private.shop_telegram_targets (one username per shop), private.telegram_shop_users (people who opened the
--     shop bot: username → chat). private.shop_telegram + username (null for a group connected by code).
--   * Owner: merchant_telegram_set_username(username). Bot webhook (service role): telegram_shop_user_seen(...).
--   * merchant_telegram_status adds username / waiting; merchant_telegram_unlink also forgets the username;
--     telegram_link_shop (group by code) replaces the username.
-- Needs 0110.
-- =============================================================================

create table if not exists private.shop_telegram_targets (
  shop_id   uuid primary key references public.partner_shops(id) on delete cascade,
  username  text not null check (username ~ '^[a-z][a-z0-9_]{4,31}$'),
  set_by    uuid,
  set_at    timestamptz not null default now()
);
alter table private.shop_telegram_targets enable row level security;
revoke all on private.shop_telegram_targets from public, anon, authenticated;

create table if not exists private.telegram_shop_users (
  bot_id    bigint not null,
  username  text not null,
  chat_id   bigint not null,
  name      text,
  seen_at   timestamptz not null default now(),
  primary key (bot_id, username)
);
alter table private.telegram_shop_users enable row level security;
revoke all on private.telegram_shop_users from public, anon, authenticated;

alter table private.shop_telegram add column if not exists username text;

-- "@xyz", "xyz" or "t.me/xyz" → "xyz" (lower case); null when it is not a valid Telegram username.
create or replace function private.telegram_username(p text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when u ~ '^[a-z][a-z0-9_]{4,31}$' then u end
    from (select lower(regexp_replace(regexp_replace(btrim(coalesce(p, '')), '^(https?://)?(www\.)?(t\.me|telegram\.me)/', '', 'i'), '^@', '')) as u) x;
$$;

-- Link one shop to a known Telegram user (bot side or owner side), log it and queue the "connected" message.
create or replace function private.shop_telegram_link_user(p_shop uuid, p_user private.telegram_shop_users, p_by uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from private.shop_telegram where shop_id = p_shop and chat_id = p_user.chat_id and bot_id = p_user.bot_id) then
    update private.shop_telegram set username = p_user.username, chat_title = left('@' || p_user.username || coalesce(' (' || p_user.name || ')', ''), 120) where shop_id = p_shop;
    return false;
  end if;
  insert into private.shop_telegram (shop_id, chat_id, chat_title, bot_id, linked_by, username)
  values (p_shop, p_user.chat_id, left('@' || p_user.username || coalesce(' (' || p_user.name || ')', ''), 120), p_user.bot_id, p_by, p_user.username)
  on conflict (shop_id) do update set chat_id = excluded.chat_id, chat_title = excluded.chat_title, bot_id = excluded.bot_id,
    linked_by = excluded.linked_by, username = excluded.username, linked_at = now();
  perform private.audit('shop_telegram_linked', 'partner_shop', p_shop::text, null, null,
    jsonb_build_object('name', (select name from public.partner_shops where id = p_shop), 'chat', '@' || p_user.username,
                       'by_user_id', private.member_of(p_by)));
  perform private.enqueue_notification('shop_telegram_linked', 'shop_tg_linked:' || p_shop || ':' || extract(epoch from clock_timestamp())::text,
    jsonb_build_object('shop_id', p_shop));
  return true;
end;
$$;
revoke all on function private.shop_telegram_link_user(uuid, private.telegram_shop_users, uuid) from public;

-- Owner: send paid orders to this Telegram username. Another chat connected before stops getting them.
create or replace function public.merchant_telegram_set_username(p_username text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop uuid := private.shop_owner_required();
  v_user text := private.telegram_username(p_username);
  v_known private.telegram_shop_users;
begin
  if v_user is null then perform private.app_error('invalid_request', 'telegram username'); end if;
  insert into private.shop_telegram_targets (shop_id, username, set_by) values (v_shop, v_user, (select auth.uid()))
  on conflict (shop_id) do update set username = excluded.username, set_by = excluded.set_by, set_at = now();
  delete from private.shop_telegram where shop_id = v_shop and username is distinct from v_user;
  delete from private.shop_telegram_codes where shop_id = v_shop;
  perform private.audit('shop_telegram_username_set', 'partner_shop', v_shop::text, null, null,
    jsonb_build_object('name', (select name from public.partner_shops where id = v_shop), 'username', '@' || v_user));
  select * into v_known from private.telegram_shop_users where username = v_user order by seen_at desc limit 1;
  if v_known.chat_id is not null then perform private.shop_telegram_link_user(v_shop, v_known, (select auth.uid())); end if;
  return jsonb_build_object('username', v_user, 'linked', v_known.chat_id is not null);
end;
$$;

-- Bot webhook (service role, after the secret check): someone wrote to the shop bot in a private chat.
-- Remember their chat and link every shop that chose their username. Returns the shops now / already linked.
create or replace function public.telegram_shop_user_seen(p_username text, p_chat_id bigint, p_name text, p_bot_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user text := private.telegram_username(p_username);
  v_row private.telegram_shop_users;
  v_new text[] := '{}';
  v_old text[] := '{}';
  r record;
begin
  if v_user is null or p_chat_id is null or p_chat_id <= 0 or p_bot_id is null then return null; end if;
  delete from private.telegram_shop_users where bot_id = p_bot_id and chat_id = p_chat_id and username <> v_user;
  insert into private.telegram_shop_users (bot_id, username, chat_id, name) values (p_bot_id, v_user, p_chat_id, left(p_name, 120))
  on conflict (bot_id, username) do update set chat_id = excluded.chat_id, name = excluded.name, seen_at = now()
  returning * into v_row;
  for r in select t.shop_id, t.set_by, s.name from private.shop_telegram_targets t join public.partner_shops s on s.id = t.shop_id
            where t.username = v_user order by s.name loop
    if private.shop_telegram_link_user(r.shop_id, v_row, r.set_by) then v_new := v_new || r.name; else v_old := v_old || r.name; end if;
  end loop;
  return jsonb_build_object('linked', to_jsonb(v_new), 'already', to_jsonb(v_old));
end;
$$;

create or replace function public.merchant_telegram_status()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('linked', t.shop_id is not null, 'chat_title', t.chat_title, 'linked_at', t.linked_at, 'bot_id', t.bot_id,
                            'username', g.username, 'waiting', g.username is not null and t.shop_id is null)
    from (select private.partner_shop_required() as shop) s
    left join private.shop_telegram t on t.shop_id = s.shop
    left join private.shop_telegram_targets g on g.shop_id = s.shop;
$$;

create or replace function public.merchant_telegram_unlink()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop uuid := private.shop_owner_required();
begin
  delete from private.shop_telegram where shop_id = v_shop;
  delete from private.shop_telegram_codes where shop_id = v_shop;
  delete from private.shop_telegram_targets where shop_id = v_shop;
  perform private.audit('shop_telegram_unlinked', 'partner_shop', v_shop::text, null, null,
    jsonb_build_object('name', (select name from public.partner_shops where id = v_shop)));
end;
$$;

-- A group connected with a one-time code replaces the username.
create or replace function public.telegram_link_shop(p_code text, p_chat_id bigint, p_chat_title text, p_bot_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v private.shop_telegram_codes;
  v_name text;
begin
  if p_code is null or p_code !~ '^[0-9a-f]{64}$' or p_chat_id is null or p_bot_id is null then return null; end if;
  delete from private.shop_telegram_codes where code_hash = encode(sha256(convert_to(p_code, 'UTF8')), 'hex') and expires_at > now()
  returning * into v;
  if v.shop_id is null then return null; end if;
  delete from private.shop_telegram_targets where shop_id = v.shop_id;
  insert into private.shop_telegram (shop_id, chat_id, chat_title, bot_id, linked_by, username)
  values (v.shop_id, p_chat_id, left(p_chat_title, 120), p_bot_id, v.created_by, null)
  on conflict (shop_id) do update set chat_id = excluded.chat_id, chat_title = excluded.chat_title, bot_id = excluded.bot_id,
    linked_by = excluded.linked_by, username = null, linked_at = now();
  select name into v_name from public.partner_shops where id = v.shop_id;
  perform private.audit('shop_telegram_linked', 'partner_shop', v.shop_id::text, null, null,
    jsonb_build_object('name', v_name, 'chat', left(p_chat_title, 120), 'by_user_id', private.member_of(v.created_by)));
  return jsonb_build_object('shop_id', v.shop_id, 'shop', v_name);
end;
$$;

revoke all on function public.merchant_telegram_set_username(text) from public, anon;
grant execute on function public.merchant_telegram_set_username(text) to authenticated;
revoke all on function public.telegram_shop_user_seen(text, bigint, text, bigint) from public, anon, authenticated;
grant execute on function public.telegram_shop_user_seen(text, bigint, text, bigint) to service_role;
revoke all on function public.telegram_link_shop(text, bigint, text, bigint) from public, anon, authenticated;
grant execute on function public.telegram_link_shop(text, bigint, text, bigint) to service_role;
revoke all on function public.merchant_telegram_status() from public, anon;
revoke all on function public.merchant_telegram_unlink() from public, anon;
grant execute on function public.merchant_telegram_status() to authenticated;
grant execute on function public.merchant_telegram_unlink() to authenticated;
