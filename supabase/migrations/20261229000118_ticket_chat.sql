-- =============================================================================
-- 0118 ONE CHAT PER COURIER / SHOP TICKET
--   * Each courier / shop ticket is a single live chat between them and the staff member handling it
--     (both sides see new messages within seconds; unread counts per ticket).
--   * No new notification per message: the courier has ONE notification per ticket (updated with the latest
--     message while unread); a shop user gets ONE email when an answer arrives and nothing more until they have
--     read the chat. Opening the chat marks it read.
--   * The staff member who holds the ticket hears the ticket alert (0117) when the courier / shop writes.
-- =============================================================================

-- What each person has read, per ticket (last message id seen).
create table if not exists private.ticket_reads (
  ticket_id    uuid not null references public.support_tickets(id) on delete cascade,
  profile_id   uuid not null references public.profiles(id) on delete cascade,
  last_read_id bigint not null default 0,
  read_at      timestamptz not null default now(),
  primary key (ticket_id, profile_id)
);
revoke all on private.ticket_reads from public, anon, authenticated;

-- Courier notifications can point to a ticket (the courier app opens the chat).
alter table public.courier_notifications add column if not exists ticket_id uuid references public.support_tickets(id) on delete cascade;
create index if not exists courier_notifications_ticket_idx on public.courier_notifications (ticket_id) where ticket_id is not null;

-- Unread answers from Abiye on this ticket for this person.
create or replace function private.ticket_unread(p_ticket uuid, p_profile uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::int from public.support_ticket_messages m
   where m.ticket_id = p_ticket and m.from_staff and not m.internal
     and m.id > coalesce((select r.last_read_id from private.ticket_reads r where r.ticket_id = p_ticket and r.profile_id = p_profile), 0)
$$;
revoke all on function private.ticket_unread(uuid, uuid) from public;

create or replace function private.ticket_mark_read(p_ticket uuid, p_profile uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_last bigint := coalesce((select max(id) from public.support_ticket_messages where ticket_id = p_ticket), 0);
begin
  insert into private.ticket_reads (ticket_id, profile_id, last_read_id) values (p_ticket, p_profile, v_last)
  on conflict (ticket_id, profile_id) do update set last_read_id = greatest(private.ticket_reads.last_read_id, excluded.last_read_id), read_at = now();
  update public.courier_notifications set read_at = now() where courier_id = p_profile and ticket_id = p_ticket and read_at is null;
end;
$$;
revoke all on function private.ticket_mark_read(uuid, uuid) from public;

-- Telling the person who opened the ticket: one notification / email per ticket until they read it.
create or replace function private.ticket_notify(p_t public.support_tickets, p_status text, p_message text, p_dedupe text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_unread integer;
  v_title text;
  v_n bigint;
begin
  if p_t.source in ('courier', 'shop') then
    v_unread := private.ticket_unread(p_t.id, p_t.user_id);
    if p_t.source = 'courier' then
      v_title := 'Ticket ' || p_t.ticket_number || ': ' ||
        case when v_unread > 1 then v_unread || ' new messages' when p_message is not null then 'new message' else 'now ' || replace(p_status, '_', ' ') end;
      select id into v_n from public.courier_notifications
       where courier_id = p_t.user_id and ticket_id = p_t.id and read_at is null order by id desc limit 1;
      if v_n is not null then
        update public.courier_notifications set title = left(v_title, 120), body = left(coalesce(p_message, p_t.subject), 500), created_at = now() where id = v_n;
      else
        insert into public.courier_notifications (courier_id, kind, title, body, ticket_id)
        values (p_t.user_id, 'message', left(v_title, 120), left(coalesce(p_message, p_t.subject), 500), p_t.id);
      end if;
    elsif v_unread <= 1 then   -- shop: one email; more answers wait in the chat until it is read
      perform private.enqueue_customer_email('partner_ticket_update', 'pticket:' || p_t.id || ':' || p_dedupe, p_t.user_id,
        jsonb_build_object('ticket_id', p_t.id, 'number', p_t.ticket_number, 'subject', p_t.subject, 'status', p_status,
                           'message', left(p_message, 1500), 'shop', (select name from public.partner_shops where id = p_t.shop_id)));
    end if;
  else
    perform private.enqueue_customer_email('customer_ticket_update', 'ticket:' || p_t.id || ':' || p_dedupe, p_t.user_id,
      jsonb_build_object('ticket_id', p_t.id, 'number', p_t.ticket_number, 'subject', p_t.subject, 'status', p_status, 'message', left(p_message, 1500)));
  end if;
end;
$$;
revoke all on function private.ticket_notify(public.support_tickets, text, text, text) from public;

-- Staff name shown in the chat: "Abiye · first name".
create or replace function private.chat_staff_name(p_profile uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select 'Abiye' || coalesce(' · ' || (select nullif(split_part(btrim(p.full_name), ' ', 1), '') from public.profiles p where p.id = p_profile), '')
$$;
revoke all on function private.chat_staff_name(uuid) from public;

-- ------------------------------------------------------------ courier / shop side
-- New messages after p_after (0 = all) + state; marks the chat read.
create or replace function public.partner_ticket_chat(p_ticket_id uuid, p_after bigint default 0)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_t public.support_tickets;
  v_uid uuid := (select auth.uid());
  v_out jsonb;
begin
  select * into v_t from public.support_tickets where id = p_ticket_id;
  if v_t.id is null or not private.partner_ticket_visible(v_t) then perform private.app_error('not_found'); end if;
  v_out := jsonb_build_object(
    'status', v_t.status, 'request_status', v_t.request_status,
    'handler', case when v_t.assigned_to is not null then private.chat_staff_name(v_t.assigned_to) end,
    'messages', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'from_staff', m.from_staff, 'mine', m.author_id = v_uid, 'body', m.body, 'created_at', m.created_at,
                    'author', case when m.from_staff then private.chat_staff_name(m.author_id) else (select full_name from public.profiles where id = m.author_id) end) order by m.id)
                  from public.support_ticket_messages m where m.ticket_id = v_t.id and not m.internal and m.id > coalesce(p_after, 0)), '[]'::jsonb));
  perform private.ticket_mark_read(v_t.id, v_uid);
  return v_out;
end;
$$;
revoke all on function public.partner_ticket_chat(uuid, bigint) from public, anon;
grant execute on function public.partner_ticket_chat(uuid, bigint) to authenticated;

-- Total unread answers (badge on "Help & tickets").
create or replace function public.partner_ticket_unread()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(private.ticket_unread(t.id, (select auth.uid()))), 0)::int
    from public.support_tickets t
   where t.source in ('courier', 'shop') and private.partner_ticket_visible(t) and t.status <> 'closed'
$$;
revoke all on function public.partner_ticket_unread() from public, anon;
grant execute on function public.partner_ticket_unread() to authenticated;

-- Ticket list: + unread per ticket.
create or replace function public.partner_tickets()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_who jsonb := private.request_party();
  v_uid uuid := (select auth.uid());
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', t.id, 'number', t.ticket_number, 'category', t.category, 'subject', t.subject, 'status', t.status,
             'request_kind', t.request_kind, 'request_status', t.request_status, 'created_at', t.created_at, 'last_message_at', t.last_message_at,
             'by', (select full_name from public.profiles where id = t.user_id), 'mine', t.user_id = v_uid,
             'answered', exists (select 1 from public.support_ticket_messages m where m.ticket_id = t.id and m.from_staff and not m.internal),
             'unread', private.ticket_unread(t.id, v_uid))
             order by t.last_message_at desc)
      from (select * from public.support_tickets t
             where t.source = v_who ->> 'party'
               and (t.user_id = v_uid or (v_who ->> 'party' = 'shop' and (v_who ->> 'is_owner')::boolean and t.shop_id = (v_who ->> 'shop_id')::uuid))
             order by t.last_message_at desc limit 100) t), '[]'::jsonb);
end;
$$;
revoke all on function public.partner_tickets() from public, anon;
grant execute on function public.partner_tickets() to authenticated;

-- Writing in the chat: the message counts as read up to here for the writer.
create or replace function public.partner_ticket_reply(p_ticket_id uuid, p_body text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_t public.support_tickets;
  v_body text := btrim(coalesce(p_body, ''));
begin
  select * into v_t from public.support_tickets where id = p_ticket_id for update;
  if v_t.id is null or not private.partner_ticket_visible(v_t) then perform private.app_error('not_found'); end if;
  if v_t.status = 'closed' then perform private.app_error('invalid_transition', 'closed'); end if;
  if char_length(v_body) < 1 or char_length(v_body) > 3000 then perform private.app_error('invalid_request', 'message'); end if;
  if (select count(*) from public.support_ticket_messages where ticket_id = v_t.id and not from_staff and created_at > now() - interval '1 hour') >= 60 then
    perform private.app_error('rate_limited');
  end if;
  insert into public.support_ticket_messages (ticket_id, author_id, from_staff, body) values (v_t.id, (select auth.uid()), false, v_body);
  update public.support_tickets
     set last_message_at = now(),
         status = case when status in ('waiting_customer', 'resolved') then 'open' else status end,
         resolved_at = case when status = 'resolved' then null else resolved_at end
   where id = v_t.id;
  perform private.ticket_mark_read(v_t.id, (select auth.uid()));
  -- The support group hears about it only when nobody holds the ticket (the holder hears the alert in the portal).
  if v_t.assigned_to is null then
    perform private.enqueue_notification('support_reply', 'support_reply:' || v_t.id || ':' || (select max(id) from public.support_ticket_messages where ticket_id = v_t.id),
      jsonb_build_object('ticket_id', v_t.id, 'number', v_t.ticket_number, 'subject', v_t.subject, 'message', left(v_body, 1500),
        'user_id', private.member_of((select auth.uid())), 'source', v_t.source, 'customer', (select full_name from public.profiles where id = (select auth.uid())),
        'shop', (select name from public.partner_shops where id = v_t.shop_id), 'level', v_t.level));
  end if;
end;
$$;
revoke all on function public.partner_ticket_reply(uuid, text) from public, anon;
grant execute on function public.partner_ticket_reply(uuid, text) to authenticated;

-- ------------------------------------------------------------ staff side
-- New messages after p_after (staff see internal notes too) + state; marks read for this staff member.
create or replace function public.admin_ticket_chat(p_ticket_id uuid, p_after bigint default 0)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_t public.support_tickets;
  v_uid uuid := (select auth.uid());
  v_out jsonb;
begin
  select * into v_t from public.support_tickets where id = p_ticket_id;
  if v_t.id is null or not private.ticket_readable(v_t.level) then perform private.app_error('not_found'); end if;
  v_out := jsonb_build_object(
    'status', v_t.status, 'level', v_t.level, 'can_write', private.ticket_writable(v_t.level),
    'messages', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'from_staff', m.from_staff, 'internal', m.internal, 'mine', m.author_id = v_uid,
                    'body', m.body, 'created_at', m.created_at,
                    'author', coalesce((select full_name from public.profiles where id = m.author_id), case when m.from_staff then 'Staff' end)) order by m.id)
                  from public.support_ticket_messages m where m.ticket_id = v_t.id and m.id > coalesce(p_after, 0)), '[]'::jsonb));
  insert into private.ticket_reads (ticket_id, profile_id, last_read_id)
  values (v_t.id, v_uid, coalesce((select max(id) from public.support_ticket_messages where ticket_id = v_t.id), 0))
  on conflict (ticket_id, profile_id) do update set last_read_id = greatest(private.ticket_reads.last_read_id, excluded.last_read_id), read_at = now();
  return v_out;
end;
$$;
revoke all on function public.admin_ticket_chat(uuid, bigint) from public, anon;
grant execute on function public.admin_ticket_chat(uuid, bigint) to authenticated;

-- Header / alert: + "latest" is also a new message from the courier / shop / customer on a ticket I hold.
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
    'latest', (select to_jsonb(e) from (
                 select t.id, t.ticket_number as number, t.subject, t.level, t.assigned_at as at, 'assigned' as kind
                   from public.support_tickets t
                  where t.assigned_to = (select auth.uid()) and t.status not in ('resolved', 'closed') and t.assigned_at is not null
                    and t.assigned_by is distinct from t.assigned_to
                 union all
                 select t.id, t.ticket_number, t.subject, t.level, m.created_at, 'message'
                   from public.support_tickets t
                   join lateral (select max(m.created_at) as created_at from public.support_ticket_messages m
                                  where m.ticket_id = t.id and not m.from_staff) m on m.created_at is not null
                  where t.assigned_to = (select auth.uid()) and t.status <> 'closed' and m.created_at > coalesce(t.assigned_at, '-infinity')
                 order by at desc limit 1) e))
$$;
revoke all on function public.my_ticket_queue() from public, anon;
grant execute on function public.my_ticket_queue() to authenticated;
