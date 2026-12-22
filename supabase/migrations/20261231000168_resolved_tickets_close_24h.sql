-- 0168: a resolved ticket closes automatically 24 hours after it was resolved, so it leaves the customer site and the
-- courier / Business apps (0165 hides closed tickets there). Runs in the same job as the 24/48/72-hour reminders
-- (staff heartbeat every 10 minutes, the support pages and the daily cron).
create or replace function public.close_stale_tickets()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.support_tickets;
  n integer := 0;
  v_h numeric;
  v_left integer;
begin
  for r in select * from public.support_tickets
            where status = 'waiting_customer' and waiting_since < now() - interval '24 hours'
            order by waiting_since limit 300 for update skip locked loop
    v_h := extract(epoch from now() - r.waiting_since) / 3600;
    if v_h >= 72 then
      insert into public.support_ticket_messages (ticket_id, author_id, from_staff, body)
      values (r.id, null, true, 'Closed automatically: no reply within 72 hours. Open a new ticket if you still need help.');
      update public.support_tickets set status = 'closed', closed_at = now(), last_message_at = now() where id = r.id;
      perform private.audit('ticket_auto_closed', 'support_ticket', r.id::text, jsonb_build_object('status', r.status), jsonb_build_object('status', 'closed'),
        jsonb_build_object('ticket_number', r.ticket_number, 'reason', 'no reply within 72 hours'));
      n := n + 1;
    elsif (v_h >= 48 and r.reminders_sent < 2) or (v_h >= 24 and r.reminders_sent < 1) then
      v_left := greatest(1, ceil(72 - v_h)::int);
      insert into public.support_ticket_messages (ticket_id, author_id, from_staff, body)
      values (r.id, null, true, 'Automatic reminder: do you still need help with this? Please reply here. '
                                || 'If we do not hear from you, this ticket closes automatically in about ' || v_left || ' hours.');
      update public.support_tickets set reminders_sent = case when v_h >= 48 then 2 else 1 end, last_message_at = now() where id = r.id;
      n := n + 1;
    end if;
  end loop;
  -- Resolved tickets close by themselves 24 hours after they were resolved (closed tickets leave all three apps;
  -- Abiye keeps their history and chat, and the customer can still rate one for 24 hours after it closed).
  for r in select * from public.support_tickets
            where status = 'resolved' and coalesce(resolved_at, updated_at) < now() - interval '24 hours'
            order by coalesce(resolved_at, updated_at) limit 300 for update skip locked loop
    update public.support_tickets set status = 'closed', closed_at = now() where id = r.id;
    perform private.audit('ticket_auto_closed', 'support_ticket', r.id::text, jsonb_build_object('status', r.status), jsonb_build_object('status', 'closed'),
      jsonb_build_object('ticket_number', r.ticket_number, 'reason', 'resolved 24 hours ago'));
    n := n + 1;
  end loop;
  insert into private.job_marks (name, ran_at) values ('close_stale_tickets', now())
  on conflict (name) do update set ran_at = excluded.ran_at;
  return n;
end;
$$;
revoke all on function public.close_stale_tickets() from public, anon;
grant execute on function public.close_stale_tickets() to authenticated, service_role;
