-- =============================================================================
-- 0090 STAFF TEAMS (DEPARTMENTS)
--   * Teams: Engineering, Operations, Courier, Shops (built-in) — staff.manage can add, rename and remove teams
--     (removing a team leaves its people without a team; built-in teams can be renamed, not removed).
--   * Every staff member belongs to one team. Existing staff are filed by permission set: courier → Courier,
--     partner (shop staff) → Shops, engineering → Engineering, everyone else → Operations. New staff the same way.
--   * Teams are for organising people; access still comes from permission sets.
-- =============================================================================

create table public.staff_teams (
  id          bigint generated always as identity primary key,
  key         text unique check (key ~ '^[a-z_]{2,40}$'),
  name        text not null unique check (char_length(btrim(name)) between 2 and 60),
  description text check (char_length(description) <= 300),
  sort_order  integer not null default 100,
  is_builtin  boolean not null default false,
  created_at  timestamptz not null default now()
);
alter table public.staff_teams enable row level security;
revoke all on public.staff_teams from anon, authenticated;
grant select on public.staff_teams to authenticated;
create policy staff_teams_read on public.staff_teams for select to authenticated using ((select private.is_admin()));

insert into public.staff_teams (key, name, description, sort_order, is_builtin) values
  ('engineering', 'Engineering', 'Website, systems, devices and internal tickets.', 10, true),
  ('operations',  'Operations',  'Orders, payments, printing, stock, customers and the shop.', 20, true),
  ('courier',     'Courier',     'Delivery riders and drivers (courier app).', 30, true),
  ('shops',       'Shops',       'Partner shop staff (Abiye Business app).', 40, true)
on conflict (key) do nothing;

alter table public.profiles add column if not exists team_id bigint references public.staff_teams(id) on delete set null;
create index if not exists profiles_team_idx on public.profiles (team_id);

-- Default team from the permission set.
create or replace function private.default_team_for_role(p_role_id bigint)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select t.id from public.staff_teams t
   where t.key = case (select r.key from public.admin_roles r where r.id = p_role_id)
                   when 'courier' then 'courier' when 'partner' then 'shops' when 'engineering' then 'engineering'
                   else 'operations' end
$$;
revoke all on function private.default_team_for_role(bigint) from public;

update public.profiles p set team_id = private.default_team_for_role(p.role_id) where p.team_id is null;

create or replace function private.profile_default_team()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.team_id is null then new.team_id := private.default_team_for_role(new.role_id); end if;
  return new;
end;
$$;
revoke all on function private.profile_default_team() from public;
drop trigger if exists profiles_default_team on public.profiles;
create trigger profiles_default_team before insert on public.profiles
  for each row execute function private.profile_default_team();

-- ------------------------------------------------------------ manage teams (staff.manage)
create or replace function public.admin_save_team(p_id bigint, p_name text, p_description text default null)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_desc text := nullif(btrim(coalesce(p_description, '')), '');
  v_before public.staff_teams;
  v_id bigint;
begin
  perform private.require_permission('staff.manage');
  if char_length(v_name) not between 2 and 60 or char_length(coalesce(v_desc, '')) > 300 then perform private.app_error('invalid_request'); end if;
  if exists (select 1 from public.staff_teams where lower(name) = lower(v_name) and id is distinct from p_id) then
    perform private.app_error('invalid_request', 'name taken');
  end if;
  if p_id is null then
    insert into public.staff_teams (name, description, sort_order)
    values (v_name, v_desc, coalesce((select max(sort_order) from public.staff_teams), 0) + 10) returning id into v_id;
    perform private.audit('team_created', 'staff_team', v_id::text, null, jsonb_build_object('name', v_name));
  else
    select * into v_before from public.staff_teams where id = p_id for update;
    if not found then perform private.app_error('not_found'); end if;
    update public.staff_teams set name = v_name, description = v_desc where id = p_id;
    v_id := p_id;
    perform private.audit('team_updated', 'staff_team', v_id::text, jsonb_build_object('name', v_before.name), jsonb_build_object('name', v_name));
  end if;
  return v_id;
end;
$$;

create or replace function public.admin_delete_team(p_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.staff_teams;
begin
  perform private.require_permission('staff.manage');
  select * into t from public.staff_teams where id = p_id for update;
  if not found then perform private.app_error('not_found'); end if;
  if t.is_builtin then perform private.app_error('invalid_request', 'built-in team'); end if;
  delete from public.staff_teams where id = p_id;   -- its people keep their access, without a team
  perform private.audit('team_deleted', 'staff_team', p_id::text, jsonb_build_object('name', t.name), null);
end;
$$;

create or replace function public.admin_set_staff_team(p_user_id uuid, p_team_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before bigint;
begin
  perform private.require_permission('staff.manage');
  select team_id into v_before from public.profiles where id = p_user_id and removed_at is null for update;
  if not found then perform private.app_error('user_not_found'); end if;
  if p_team_id is not null and not exists (select 1 from public.staff_teams where id = p_team_id) then perform private.app_error('not_found'); end if;
  update public.profiles set team_id = p_team_id where id = p_user_id;
  perform private.audit('staff_team_set', 'profile', p_user_id::text,
    jsonb_build_object('team', (select name from public.staff_teams where id = v_before)),
    jsonb_build_object('team', (select name from public.staff_teams where id = p_team_id), 'user_id', private.member_of(p_user_id)));
end;
$$;

revoke all on function public.admin_save_team(bigint, text, text) from public, anon;
revoke all on function public.admin_delete_team(bigint) from public, anon;
revoke all on function public.admin_set_staff_team(uuid, bigint) from public, anon;
grant execute on function public.admin_save_team(bigint, text, text) to authenticated;
grant execute on function public.admin_delete_team(bigint) to authenticated;
grant execute on function public.admin_set_staff_team(uuid, bigint) to authenticated;
