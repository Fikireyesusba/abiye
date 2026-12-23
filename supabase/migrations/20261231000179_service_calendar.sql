-- =============================================================================
-- 0179 SERVICE CALENDAR (service portal → Calendar; also HR portal → Calendar)
--   * Every staff member (not couriers or shop users) sees one shared calendar:
--       - change requests (CHG-…) in their planned window,
--       - events anyone on staff adds (meeting, maintenance, release, training, outage, other),
--       - who is away (approved leave; shown only as "Away", never the reason or the kind).
--   * Anyone on staff adds events; the person who added one (or a Super Admin) edits or deletes it.
-- =============================================================================

-- Staff (employees), not couriers or shop users.
create or replace function private.is_office_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  -- Not current_role_key(): that is empty in an HR portal session, and the calendar is in the HR portal too.
  select private.is_admin() and exists (
    select 1 from public.profiles p join public.admin_roles r on r.id = p.role_id
     where p.id = (select auth.uid()) and p.is_active and r.key not in ('courier', 'partner'))
$$;
revoke all on function private.is_office_staff() from public, anon;
grant execute on function private.is_office_staff() to authenticated;

create table if not exists public.calendar_events (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 3 and 160),
  description text check (description is null or char_length(description) <= 2000),
  kind text not null default 'meeting' check (kind in ('meeting', 'maintenance', 'release', 'training', 'outage', 'other')),
  location text check (location is null or char_length(location) <= 200),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  all_day boolean not null default false,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at),
  check (ends_at - starts_at <= interval '31 days')
);
create index if not exists calendar_events_time_idx on public.calendar_events (starts_at, ends_at);
alter table public.calendar_events enable row level security;
revoke all on public.calendar_events from anon, authenticated;
grant select on public.calendar_events to authenticated;
drop policy if exists calendar_events_read on public.calendar_events;
create policy calendar_events_read on public.calendar_events for select to authenticated
  using ((select private.is_office_staff()));

-- Add or edit an event: {id?, title, description, kind, location, starts_at, ends_at, all_day}.
create or replace function public.calendar_event_save(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_from timestamptz := nullif(p ->> 'starts_at', '')::timestamptz;
  v_to timestamptz := nullif(p ->> 'ends_at', '')::timestamptz;
  v_kind text := coalesce(nullif(p ->> 'kind', ''), 'meeting');
begin
  if not private.is_office_staff() then perform private.app_error('forbidden'); end if;
  if private.screen_locked() then perform private.app_error('screen_locked', null); end if;
  if char_length(btrim(coalesce(p ->> 'title', ''))) < 3 then perform private.app_error('invalid_request', 'title'); end if;
  if v_kind not in ('meeting', 'maintenance', 'release', 'training', 'outage', 'other') then perform private.app_error('invalid_request', 'kind'); end if;
  if v_from is null or v_to is null or v_to <= v_from or v_to - v_from > interval '31 days' then perform private.app_error('invalid_request', 'time'); end if;
  if v_id is null then
    insert into public.calendar_events (title, description, kind, location, starts_at, ends_at, all_day, created_by)
    values (btrim(p ->> 'title'), nullif(btrim(coalesce(p ->> 'description', '')), ''), v_kind, nullif(btrim(coalesce(p ->> 'location', '')), ''),
            v_from, v_to, coalesce((p ->> 'all_day')::boolean, false), (select auth.uid()))
    returning id into v_id;
  else
    update public.calendar_events set title = btrim(p ->> 'title'), description = nullif(btrim(coalesce(p ->> 'description', '')), ''), kind = v_kind,
           location = nullif(btrim(coalesce(p ->> 'location', '')), ''), starts_at = v_from, ends_at = v_to,
           all_day = coalesce((p ->> 'all_day')::boolean, false), updated_at = now()
     where id = v_id and (created_by = (select auth.uid()) or coalesce(private.current_role_key(), '') = 'super_admin');
    if not found then perform private.app_error('not_found'); end if;
  end if;
  return v_id;
end;
$$;
revoke all on function public.calendar_event_save(jsonb) from public, anon;
grant execute on function public.calendar_event_save(jsonb) to authenticated;

create or replace function public.calendar_event_delete(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_office_staff() then perform private.app_error('forbidden'); end if;
  if private.screen_locked() then perform private.app_error('screen_locked', null); end if;
  delete from public.calendar_events where id = p_id and (created_by = (select auth.uid()) or coalesce(private.current_role_key(), '') = 'super_admin');
  if not found then perform private.app_error('not_found'); end if;
end;
$$;
revoke all on function public.calendar_event_delete(uuid) from public, anon;
grant execute on function public.calendar_event_delete(uuid) to authenticated;

-- Everything on the calendar between two times (at most 62 days): events, change windows, who is away.
create or replace function public.calendar_items(p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_office_staff() then perform private.app_error('forbidden'); end if;
  if p_from is null or p_to is null or p_to <= p_from or p_to - p_from > interval '62 days' then perform private.app_error('invalid_request', 'range'); end if;
  return coalesce((select jsonb_agg(x order by x ->> 'starts_at') from (
    select jsonb_build_object('type', 'event', 'id', e.id, 'title', e.title, 'kind', e.kind, 'description', e.description, 'location', e.location,
             'starts_at', e.starts_at, 'ends_at', e.ends_at, 'all_day', e.all_day, 'by', private.actor_name(e.created_by),
             'mine', e.created_by = (select auth.uid()) or coalesce(private.current_role_key(), '') = 'super_admin') as x
      from public.calendar_events e where e.starts_at < p_to and e.ends_at > p_from
    union all
    select jsonb_build_object('type', 'change', 'id', t.id, 'number', t.number, 'title', t.title, 'kind', c.change_type, 'phase', c.phase, 'risk', c.risk,
             'starts_at', c.planned_start, 'ends_at', c.planned_end, 'all_day', false)
      from public.service_changes c join public.internal_tickets t on t.id = c.ticket_id
     where c.planned_start < p_to and c.planned_end > p_from and c.phase <> 'cancelled'
    union all
    select jsonb_build_object('type', 'away', 'id', r.id, 'title', coalesce(nullif(r.full_name, ''), private.actor_name(r.profile_id)), 'half_day', r.days = 0.5,
             'starts_at', r.start_date::timestamptz, 'ends_at', (r.end_date + 1)::timestamptz, 'all_day', true)
      from public.hr_leave_requests r
     where r.status = 'approved' and r.start_date < (p_to at time zone 'Europe/Warsaw')::date + 1 and r.end_date >= (p_from at time zone 'Europe/Warsaw')::date
  ) s), '[]'::jsonb);
end;
$$;
revoke all on function public.calendar_items(timestamptz, timestamptz) from public, anon;
grant execute on function public.calendar_items(timestamptz, timestamptz) to authenticated;
