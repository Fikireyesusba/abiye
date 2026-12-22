-- 0166: no separate "Available for tickets" switch any more. A ticket-queue member who is on duty with the status
-- Available gets tickets automatically; Break / Meeting / Lunch / Off duty stop new tickets (same as orders, 0163).
-- The admin top bar shows a shift timer instead of the switch.

create or replace function private.profile_duty_off_tickets()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.on_duty and coalesce(new.work_status, 'available') = 'available'
     and exists (select 1 from private.ticket_queue_members m where m.profile_id = new.id) then
    insert into private.ticket_agents (profile_id, available, available_since) values (new.id, true, now())
      on conflict (profile_id) do update set available = true, available_since = coalesce(private.ticket_agents.available_since, now())
      where not private.ticket_agents.available;
  else
    update private.ticket_agents set available = false, available_since = null where profile_id = new.id and available;
  end if;
  return null;
end;
$$;
revoke all on function private.profile_duty_off_tickets() from public, anon, authenticated;
drop trigger if exists profiles_duty_off_tickets on public.profiles;
create trigger profiles_duty_off_tickets after update of on_duty, work_status on public.profiles
  for each row execute function private.profile_duty_off_tickets();

-- Added to a queue while already working: available for its tickets at once.
create or replace function private.queue_member_available()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.profiles p where p.id = new.profile_id and p.on_duty and coalesce(p.work_status, 'available') = 'available') then
    insert into private.ticket_agents (profile_id, available, available_since) values (new.profile_id, true, now())
      on conflict (profile_id) do update set available = true, available_since = coalesce(private.ticket_agents.available_since, now())
      where not private.ticket_agents.available;
  end if;
  return null;
end;
$$;
revoke all on function private.queue_member_available() from public, anon, authenticated;
drop trigger if exists ticket_queue_members_available on private.ticket_queue_members;
create trigger ticket_queue_members_available after insert on private.ticket_queue_members
  for each row execute function private.queue_member_available();

-- Now: everyone in a queue who is working (Available) is available for tickets; nobody else.
update private.ticket_agents a set available = false, available_since = null
 where a.available and not exists (select 1 from public.profiles p where p.id = a.profile_id and p.on_duty and coalesce(p.work_status, 'available') = 'available');
insert into private.ticket_agents (profile_id, available, available_since)
select distinct m.profile_id, true, now()
  from private.ticket_queue_members m join public.profiles p on p.id = m.profile_id
 where p.on_duty and coalesce(p.work_status, 'available') = 'available' and p.is_active and p.removed_at is null
on conflict (profile_id) do update set available = true, available_since = coalesce(private.ticket_agents.available_since, now())
 where not private.ticket_agents.available;
