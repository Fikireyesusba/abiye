-- =============================================================================
-- 0116 QUEUE MEMBERS + "AVAILABLE FOR TICKETS" + LONGEST-IDLE ASSIGNMENT
--   * Queue members: a Super Admin (permission queue.manage) adds people to L1 / L2 / L3. Only members get
--     tickets of that level automatically. A person can only be added to a level they are allowed to work
--     (L1: support.manage or queue.level_one; L2: queue.level_two; L3: queue.level_three).
--   * Each member has their own "Available for tickets" switch. Turning it on also puts them on duty;
--     going off duty (by hand, sign-out, 3 hours without activity, screen-lock PIN failures, by a manager)
--     turns it off.
--   * Every new ticket (customer, courier, shop) — and every ticket moved to another level or sent back to the
--     queue — goes to the available member of its level with the LONGEST IDLE TIME (longest since their last
--     ticket, or since they became available if later).
--   * Nobody available: the ticket waits unassigned in its queue and is given out (oldest first) as soon as
--     someone becomes available (also re-checked on every staff heartbeat).
--   Replaces 0093's ticket rule (any on-duty support.manage employee, fewest open tickets). Orders unchanged.
-- =============================================================================

insert into public.admin_permissions (key, description)
values ('queue.manage', 'Ticket queues: add / remove the people who receive L1 / L2 / L3 tickets')
on conflict (key) do nothing;
insert into public.role_permissions (role_id, permission_key)
select id, 'queue.manage' from public.admin_roles where key = 'super_admin' on conflict do nothing;

-- ------------------------------------------------------------ tables (private: only through the functions below)
create table if not exists private.ticket_queue_members (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  level      smallint not null check (level between 1 and 3),
  added_by   uuid references public.profiles(id) on delete set null,
  added_at   timestamptz not null default now(),
  primary key (profile_id, level)
);
create table if not exists private.ticket_agents (
  profile_id      uuid primary key references public.profiles(id) on delete cascade,
  available       boolean not null default false,
  available_since timestamptz,
  last_ticket_at  timestamptz
);
revoke all on private.ticket_queue_members, private.ticket_agents from public, anon, authenticated;

-- Is this person allowed to work tickets of this level?
create or replace function private.profile_ticket_writable(p_profile uuid, p_level smallint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case p_level
    when 1 then private.profile_has_permission(p_profile, 'support.manage') or private.profile_has_permission(p_profile, 'queue.level_one')
    when 2 then private.profile_has_permission(p_profile, 'queue.level_two')
    when 3 then private.profile_has_permission(p_profile, 'queue.level_three')
    else false end
$$;
revoke all on function private.profile_ticket_writable(uuid, smallint) from public;

-- The available member of this level who has been idle the longest (or null). p_skip: never this person.
create or replace function private.pick_queue_agent(p_level smallint, p_skip uuid default null)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.id
    from private.ticket_queue_members m
    join private.ticket_agents a on a.profile_id = m.profile_id and a.available
    join public.profiles p on p.id = m.profile_id
   where m.level = p_level
     and p.on_duty and p.is_active and p.removed_at is null
     and coalesce(greatest(p.last_active_at, p.on_duty_since), now()) >= now() - interval '3 hours'
     and p.id is distinct from p_skip
     and private.profile_ticket_writable(p.id, p_level)
   order by greatest(a.available_since, coalesce(a.last_ticket_at, a.available_since)) nulls first, p.id
   limit 1
$$;
revoke all on function private.pick_queue_agent(smallint, uuid) from public;

-- Give one waiting ticket to the longest-idle available member of its level.
create or replace function private.auto_assign_ticket_staff(p_ticket_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  return private.auto_assign_ticket(p_ticket_id, null);
end;
$$;

create or replace function private.auto_assign_ticket(p_ticket_id uuid, p_skip uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_staff uuid;
  t public.support_tickets;
begin
  select * into t from public.support_tickets where id = p_ticket_id for update;
  if not found or t.assigned_to is not null or t.status not in ('open', 'in_progress') then return null; end if;
  v_staff := private.pick_queue_agent(t.level, p_skip);
  if v_staff is null then return null; end if;   -- nobody available: waits in the queue
  update public.support_tickets set assigned_to = v_staff where id = t.id;
  update private.ticket_agents set last_ticket_at = clock_timestamp() where profile_id = v_staff;
  update public.profiles set last_auto_assigned_at = clock_timestamp() where id = v_staff;
  perform private.audit('ticket_auto_assigned', 'support_ticket', t.id::text, null, null,
    jsonb_build_object('ticket_number', t.ticket_number, 'level', t.level, 'staff_user_id', private.member_of(v_staff)));
  return v_staff;
end;
$$;
revoke all on function private.auto_assign_ticket(uuid, uuid) from public;
revoke all on function private.auto_assign_ticket_staff(uuid) from public;

-- Waiting tickets (oldest first, per level) are given out to the available members.
create or replace function private.assign_waiting_tickets()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_level integer;
  n integer := 0;
begin
  for v_level in 1..3 loop
    continue when private.pick_queue_agent(v_level::smallint) is null;
    for r in select id from public.support_tickets
              where level = v_level and assigned_to is null and status in ('open', 'in_progress')
              order by coalesce(level_changed_at, created_at), created_at limit 200 loop
      exit when private.auto_assign_ticket(r.id, null) is null;
      n := n + 1;
    end loop;
  end loop;
  return n;
end;
$$;
revoke all on function private.assign_waiting_tickets() from public;

create or replace function private.assign_waiting_work()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  n integer := 0;
begin
  for r in select id from public.orders where assigned_to is null and payment_status = 'verified' and status in ('confirmed', 'processing')
            order by coalesce(payment_verified_at, created_at) limit 200 loop
    exit when private.auto_assign_order_staff(r.id) is null;
    n := n + 1;
  end loop;
  return n + private.assign_waiting_tickets();
end;
$$;
revoke all on function private.assign_waiting_work() from public;

-- A ticket moved to another level, put back in the queue (unassigned) or reopened without anyone → next agent.
-- The person who unassigned it is skipped.
create or replace function private.ticket_requeue_assign()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.assigned_to is null and new.status in ('open', 'in_progress')
     and (old.level is distinct from new.level or old.assigned_to is not null or old.status not in ('open', 'in_progress')) then
    perform private.auto_assign_ticket(new.id, case when old.assigned_to is not null then (select auth.uid()) end);
  end if;
  return null;
end;
$$;
revoke all on function private.ticket_requeue_assign() from public;
drop trigger if exists support_tickets_requeue_assign on public.support_tickets;
create trigger support_tickets_requeue_assign after update of level, assigned_to, status on public.support_tickets
  for each row execute function private.ticket_requeue_assign();

-- Off duty (any way) → not available for tickets.
create or replace function private.profile_duty_off_tickets()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.on_duty and not new.on_duty then
    update private.ticket_agents set available = false, available_since = null where profile_id = new.id and available;
  end if;
  return null;
end;
$$;
revoke all on function private.profile_duty_off_tickets() from public;
drop trigger if exists profiles_duty_off_tickets on public.profiles;
create trigger profiles_duty_off_tickets after update of on_duty on public.profiles
  for each row execute function private.profile_duty_off_tickets();

-- Activity heartbeat also gives out waiting tickets (e.g. after a permission or membership change).
create or replace function public.staff_heartbeat()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then return; end if;
  if not private.screen_locked() then
    update public.profiles set last_active_at = now()
     where id = (select auth.uid()) and is_active and removed_at is null;
  end if;
  perform private.expire_idle_duty();
  if exists (select 1 from private.ticket_agents where available) then perform private.assign_waiting_tickets(); end if;
end;
$$;
revoke all on function public.staff_heartbeat() from public, anon;
grant execute on function public.staff_heartbeat() to authenticated;

-- ------------------------------------------------------------ the person's own switch
create or replace function public.my_ticket_queue()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'levels', coalesce((select jsonb_agg(m.level order by m.level) from private.ticket_queue_members m where m.profile_id = (select auth.uid())), '[]'::jsonb),
    'available', coalesce((select a.available from private.ticket_agents a where a.profile_id = (select auth.uid())), false),
    'available_since', (select a.available_since from private.ticket_agents a where a.profile_id = (select auth.uid())),
    'on_duty', coalesce((select p.on_duty from public.profiles p where p.id = (select auth.uid())), false),
    'my_open', (select count(*) from public.support_tickets t where t.assigned_to = (select auth.uid()) and t.status in ('open', 'in_progress')))
$$;
revoke all on function public.my_ticket_queue() from public, anon;
grant execute on function public.my_ticket_queue() to authenticated;

-- Queue members: become available (also on duty) / not available. Available = waiting tickets given out now.
create or replace function public.staff_set_ticket_available(p_on boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_was boolean;
  v_duty boolean;
  v_n integer := 0;
begin
  select on_duty into v_duty from public.profiles where id = v_uid and is_active and removed_at is null for update;
  if not found then perform private.app_error('forbidden'); end if;
  if private.screen_locked() then perform private.app_error('screen_locked'); end if;
  if coalesce(p_on, false) and not exists (select 1 from private.ticket_queue_members where profile_id = v_uid) then
    perform private.app_error('queue_not_member');
  end if;
  insert into private.ticket_agents (profile_id) values (v_uid) on conflict do nothing;
  select available into v_was from private.ticket_agents where profile_id = v_uid for update;
  if coalesce(p_on, false) then
    if not v_duty then
      update public.profiles set on_duty = true, on_duty_since = now() where id = v_uid;
      perform private.audit('staff_duty_on', 'profile', v_uid::text, null, null, jsonb_build_object('user_id', private.member_of(v_uid)));
    end if;
    if not v_was then
      update private.ticket_agents set available = true, available_since = now() where profile_id = v_uid;
      perform private.audit('ticket_available_on', 'profile', v_uid::text, null, null, jsonb_build_object('user_id', private.member_of(v_uid)));
    end if;
    v_n := private.assign_waiting_work();
  elsif v_was then
    update private.ticket_agents set available = false, available_since = null where profile_id = v_uid;
    perform private.audit('ticket_available_off', 'profile', v_uid::text, null, null, jsonb_build_object('user_id', private.member_of(v_uid)));
  end if;
  return jsonb_build_object('available', coalesce(p_on, false), 'assigned', v_n);
end;
$$;
revoke all on function public.staff_set_ticket_available(boolean) from public, anon;
grant execute on function public.staff_set_ticket_available(boolean) to authenticated;

-- ------------------------------------------------------------ managing the members (queue.manage)
create or replace function public.admin_queue_members()
returns table (profile_id uuid, full_name text, user_id text, role_name text, levels smallint[], allowed smallint[],
               on_duty boolean, available boolean, available_since timestamptz, last_ticket_at timestamptz, open_tickets integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_permission('queue.manage');
  return query
    select p.id, p.full_name, private.member_of(p.id), r.name,
           coalesce((select array_agg(m.level order by m.level) from private.ticket_queue_members m where m.profile_id = p.id), '{}'::smallint[]),
           array(select l::smallint from generate_series(1, 3) l where private.profile_ticket_writable(p.id, l::smallint)),
           p.on_duty, coalesce(a.available, false), a.available_since, a.last_ticket_at,
           (select count(*) from public.support_tickets t where t.assigned_to = p.id and t.status in ('open', 'in_progress', 'waiting_customer'))::int
      from public.profiles p
      join public.admin_roles r on r.id = p.role_id
      left join private.ticket_agents a on a.profile_id = p.id
     where p.is_active and p.removed_at is null and r.key not in ('courier', 'partner')
       and (exists (select 1 from private.ticket_queue_members m where m.profile_id = p.id)
            or private.profile_ticket_writable(p.id, 1::smallint) or private.profile_ticket_writable(p.id, 2::smallint)
            or private.profile_ticket_writable(p.id, 3::smallint))
     order by (select min(m.level) from private.ticket_queue_members m where m.profile_id = p.id) nulls last, p.full_name;
end;
$$;
revoke all on function public.admin_queue_members() from public, anon;
grant execute on function public.admin_queue_members() to authenticated;

create or replace function public.admin_queue_member_set(p_profile uuid, p_level integer, p_member boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text;
begin
  perform private.require_permission('queue.manage');
  if p_level is null or p_level not between 1 and 3 then perform private.app_error('invalid_request', 'level'); end if;
  select r.key into v_role from public.profiles p join public.admin_roles r on r.id = p.role_id
   where p.id = p_profile and p.is_active and p.removed_at is null;
  if v_role is null then perform private.app_error('user_not_found'); end if;
  if v_role in ('courier', 'partner') then perform private.app_error('invalid_request', 'not staff'); end if;
  if coalesce(p_member, false) then
    if not private.profile_ticket_writable(p_profile, p_level::smallint) then perform private.app_error('queue_no_access'); end if;
    insert into private.ticket_queue_members (profile_id, level, added_by) values (p_profile, p_level, (select auth.uid()))
    on conflict do nothing;
    if found then
      perform private.audit('queue_member_added', 'profile', p_profile::text, null, null,
        jsonb_build_object('user_id', private.member_of(p_profile), 'level', p_level));
      perform private.assign_waiting_tickets();
    end if;
  else
    delete from private.ticket_queue_members where profile_id = p_profile and level = p_level;
    if found then
      perform private.audit('queue_member_removed', 'profile', p_profile::text, null, null,
        jsonb_build_object('user_id', private.member_of(p_profile), 'level', p_level));
      if not exists (select 1 from private.ticket_queue_members where profile_id = p_profile) then
        update private.ticket_agents set available = false, available_since = null where profile_id = p_profile;
      end if;
    end if;
  end if;
end;
$$;
revoke all on function public.admin_queue_member_set(uuid, integer, boolean) from public, anon;
grant execute on function public.admin_queue_member_set(uuid, integer, boolean) to authenticated;

-- ------------------------------------------------------------ queue list: "Assigned to me" view
create or replace function public.admin_ticket_queue(p_level integer, p_state text default 'active', p_search text default null)
returns table (
  id uuid, ticket_number text, source text, shop text, requester text, member_id text, category text, subject text, status text,
  request_kind text, request_status text, assigned_name text, created_at timestamptz, last_message_at timestamptz, level_changed_at timestamptz,
  waiting_on_us boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_q text := nullif(btrim(coalesce(p_search, '')), '');
  v_state text := coalesce(p_state, 'active');
begin
  if p_level is null or p_level not between 1 and 3 or not private.ticket_readable(p_level::smallint) then perform private.app_error('forbidden'); end if;
  return query
    select t.id, t.ticket_number, t.source, s.name, coalesce(c.full_name, p.full_name), private.member_of(t.user_id), t.category, t.subject, t.status,
           t.request_kind, t.request_status, private.actor_name(t.assigned_to), t.created_at, t.last_message_at, t.level_changed_at,
           t.status in ('open', 'in_progress')
      from public.support_tickets t
      left join public.customer_accounts c on c.id = t.user_id
      left join public.profiles p on p.id = t.user_id
      left join public.partner_shops s on s.id = t.shop_id
     where t.level = p_level
       and (case v_state
              when 'done' then t.status in ('resolved', 'closed')
              when 'mine' then t.assigned_to = (select auth.uid()) and t.status not in ('resolved', 'closed')
              when 'waiting' then t.assigned_to is null and t.status in ('open', 'in_progress')
              else t.status not in ('resolved', 'closed') end)
       and (v_q is null or t.ticket_number ilike '%' || v_q || '%' or t.subject ilike '%' || v_q || '%' or s.name ilike '%' || v_q || '%'
            or private.member_of(t.user_id) = v_q or coalesce(c.full_name, p.full_name) ilike '%' || v_q || '%')
     order by case t.status when 'open' then 0 when 'in_progress' then 1 when 'waiting_customer' then 2 else 3 end, t.last_message_at
     limit 500;
end;
$$;
revoke all on function public.admin_ticket_queue(integer, text, text) from public, anon;
grant execute on function public.admin_ticket_queue(integer, text, text) to authenticated;

-- ------------------------------------------------------------ start: the people who got tickets automatically until now
-- (on-duty rule of 0093: not manager / Super Admin, can answer tickets) become L1 members; those on duty now are available.
insert into private.ticket_queue_members (profile_id, level)
select p.id, 1
  from public.profiles p join public.admin_roles r on r.id = p.role_id
 where p.is_active and p.removed_at is null and r.key not in ('manager', 'super_admin', 'courier', 'partner')
   and private.profile_has_permission(p.id, 'support.manage')
on conflict do nothing;
insert into private.ticket_agents (profile_id, available, available_since)
select m.profile_id, p.on_duty, case when p.on_duty then now() end
  from private.ticket_queue_members m join public.profiles p on p.id = m.profile_id
on conflict (profile_id) do nothing;
