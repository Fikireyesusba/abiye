-- 0124: HR (4) and Finance (5) tickets are never assigned automatically. They stay in their queue until a member
-- picks one up (Take this ticket / assignee). L1–L3 keep automatic assignment to the available member idle longest.
-- Re-runnable.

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
  if t.level > 3 then return null; end if;          -- HR / Finance: stays in the queue, a member picks it up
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
  for v_level in 1..3 loop   -- HR / Finance (4, 5) are picked up by hand
    continue when private.pick_queue_agent(v_level::smallint) is null;
    for r in select id from public.support_tickets
              where level = v_level and assigned_to is null and status in ('open', 'in_progress')
              order by priority, coalesce(level_changed_at, created_at), created_at limit 200 loop
      exit when private.auto_assign_ticket(r.id, null) is null;
      n := n + 1;
    end loop;
  end loop;
  return n;
end;
$$;
