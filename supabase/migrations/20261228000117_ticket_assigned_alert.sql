-- =============================================================================
-- 0117 SOUND ALERT WHEN A TICKET IS ASSIGNED
--   * support_tickets.assigned_at / assigned_by: when (and by whom) the current owner got the ticket (automatic or by hand).
--     Taking a ticket yourself does not ring.
--   * my_ticket_queue() also returns the newest open ticket assigned to me ("latest"); the admin portal checks it
--     every 15 s and rings + shows a banner until the person opens it.
-- =============================================================================

alter table public.support_tickets add column if not exists assigned_at timestamptz,
  add column if not exists assigned_by uuid references auth.users(id) on delete set null;
update public.support_tickets set assigned_at = coalesce(last_message_at, created_at)
 where assigned_to is not null and assigned_at is null;

create or replace function private.ticket_assigned_at()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.assigned_to is null then
    new.assigned_at := null;
    new.assigned_by := null;
  elsif tg_op = 'INSERT' or new.assigned_to is distinct from old.assigned_to then
    new.assigned_at := clock_timestamp();
    new.assigned_by := (select auth.uid());
  end if;
  return new;
end;
$$;
revoke all on function private.ticket_assigned_at() from public;
drop trigger if exists support_tickets_assigned_at on public.support_tickets;
create trigger support_tickets_assigned_at before insert or update of assigned_to on public.support_tickets
  for each row execute function private.ticket_assigned_at();

create or replace function public.my_ticket_queue()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'now', now(),
    'levels', coalesce((select jsonb_agg(m.level order by m.level) from private.ticket_queue_members m where m.profile_id = (select auth.uid())), '[]'::jsonb),
    'available', coalesce((select a.available from private.ticket_agents a where a.profile_id = (select auth.uid())), false),
    'available_since', (select a.available_since from private.ticket_agents a where a.profile_id = (select auth.uid())),
    'on_duty', coalesce((select p.on_duty from public.profiles p where p.id = (select auth.uid())), false),
    'my_open', (select count(*) from public.support_tickets t where t.assigned_to = (select auth.uid()) and t.status in ('open', 'in_progress')),
    'latest', (select jsonb_build_object('id', t.id, 'number', t.ticket_number, 'subject', t.subject, 'level', t.level, 'at', t.assigned_at)
                 from public.support_tickets t
                where t.assigned_to = (select auth.uid()) and t.status not in ('resolved', 'closed') and t.assigned_at is not null
                  and t.assigned_by is distinct from t.assigned_to
                order by t.assigned_at desc limit 1))
$$;
revoke all on function public.my_ticket_queue() from public, anon;
grant execute on function public.my_ticket_queue() to authenticated;
