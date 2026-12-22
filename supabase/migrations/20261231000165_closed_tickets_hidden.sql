-- 0165: a closed support ticket (and its conversation) disappears from all three apps at once — the customer website /
-- app, the courier app and the Abiye Business app — instead of 24 hours after closing. Only the "rate your ticket"
-- pop-up may still ask a customer for stars during the first 24 hours (number + stars, no conversation). Nothing is deleted: Abiye staff
-- still see every ticket and message in the admin, and the Super Admin's Excel export (Exports → Support tickets) now
-- also has every message of every ticket (sheet "Conversations", admin_support_ticket_messages).

-- Customers: their own tickets and messages only while the ticket is not closed.
drop policy if exists support_tickets_own_read on public.support_tickets;
create policy support_tickets_own_read on public.support_tickets for select to authenticated
  using (user_id = (select auth.uid()) and (select private.is_active_customer()) and status <> 'closed');
drop policy if exists support_messages_own_read on public.support_ticket_messages;
create policy support_messages_own_read on public.support_ticket_messages for select to authenticated
  using (not internal and (select private.is_active_customer()) and exists (
    select 1 from public.support_tickets t where t.id = support_ticket_messages.ticket_id and t.user_id = (select auth.uid()) and t.status <> 'closed'));

-- customer_ticket_chat: a closed ticket is gone for the customer.
create or replace function public.customer_ticket_chat(p_ticket_id uuid, p_after bigint DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_t public.support_tickets;
  v_uid uuid := (select auth.uid());
  v_out jsonb;
begin
  select * into v_t from public.support_tickets where id = p_ticket_id and user_id = v_uid and source = 'customer';
  if v_t.id is null or v_t.status = 'closed' then perform private.app_error('not_found'); end if;
  v_out := jsonb_build_object(
    'status', v_t.status, 'priority', v_t.priority,
    'handler', case when v_t.assigned_to is not null then private.chat_staff_name(v_t.assigned_to) end,
    'messages', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'from_staff', m.from_staff, 'mine', m.author_id = v_uid, 'body', m.body, 'image', m.image_path, 'created_at', m.created_at,
                    'author', case when m.from_staff then private.chat_staff_name(m.author_id) end) order by m.id)
                  from public.support_ticket_messages m where m.ticket_id = v_t.id and not m.internal and m.id > coalesce(p_after, 0)), '[]'::jsonb));
  perform private.ticket_mark_read(v_t.id, v_uid);
  return v_out;
end;
$function$;

-- customer_reply_ticket: a closed ticket is gone for the customer.
create or replace function public.customer_reply_ticket(p_ticket_id uuid, p_body text, p_image text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_t public.support_tickets;
  v_body text := btrim(coalesce(p_body, ''));
begin
  if not private.is_active_customer() then perform private.app_error('login_required'); end if;
  select * into v_t from public.support_tickets where id = p_ticket_id and user_id = (select auth.uid()) for update;
  if not found or v_t.status = 'closed' then perform private.app_error('not_found'); end if;
  if v_t.status = 'closed' then perform private.app_error('invalid_transition', 'closed'); end if;
  if (char_length(v_body) < 1 and p_image is null) or char_length(v_body) > 3000 then perform private.app_error('invalid_request', 'message'); end if;
  if p_image is not null and not private.ticket_image_ok(v_t.id, p_image) then perform private.app_error('invalid_request', 'image'); end if;
  if (select count(*) from public.support_ticket_messages where ticket_id = v_t.id and not from_staff and created_at > now() - interval '1 hour') >= 60 then
    perform private.app_error('rate_limited');
  end if;
  insert into public.support_ticket_messages (ticket_id, author_id, from_staff, body, image_path) values (v_t.id, (select auth.uid()), false, v_body, p_image);
  update public.support_tickets
     set last_message_at = now(),
         status = case when status in ('waiting_customer', 'resolved') then 'open' else status end,
         resolved_at = case when status = 'resolved' then null else resolved_at end
   where id = v_t.id;
  perform private.ticket_mark_read(v_t.id, (select auth.uid()));
  if v_t.assigned_to is null then
    perform private.enqueue_notification('support_reply', 'support_reply:' || v_t.id || ':' || (select max(id) from public.support_ticket_messages where ticket_id = v_t.id),
      jsonb_build_object('ticket_id', v_t.id, 'number', v_t.ticket_number, 'subject', v_t.subject, 'message', left(coalesce(nullif(v_body, ''), '[screenshot]'), 1500),
        'user_id', private.member_of(v_t.user_id), 'customer', (select full_name from public.customer_accounts where id = v_t.user_id),
        'source', v_t.source, 'level', v_t.level));
  end if;
end;
$function$;

-- Courier / Business app: a closed ticket is gone (list, page, chat, reply, unread counts all use this).
create or replace function private.partner_ticket_visible(p_t support_tickets)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_who jsonb := private.request_party();
begin
  return p_t.status <> 'closed'
     and p_t.source = v_who ->> 'party'
     and (p_t.user_id = (select auth.uid())
          or (v_who ->> 'party' = 'shop' and (v_who ->> 'is_owner')::boolean and p_t.shop_id = (v_who ->> 'shop_id')::uuid));
end;
$function$;

create or replace function public.partner_tickets()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_who jsonb := private.request_party();
  v_uid uuid := (select auth.uid());
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', t.id, 'number', t.ticket_number, 'category', t.category, 'subject', t.subject, 'status', t.status,
             'request_kind', t.request_kind, 'request_status', t.request_status, 'created_at', t.created_at, 'last_message_at', t.last_message_at,
             'by', (select full_name from public.profiles where id = t.user_id), 'mine', t.user_id = v_uid,
             'answered', exists (select 1 from public.support_ticket_messages m where m.ticket_id = t.id and m.from_staff and not m.internal),
             'unread', private.ticket_unread(t.id, v_uid), 'priority', t.priority)
             order by t.last_message_at desc)
      from (select * from public.support_tickets t
             where t.status <> 'closed' and t.source = v_who ->> 'party'
               and (t.user_id = v_uid or (v_who ->> 'party' = 'shop' and (v_who ->> 'is_owner')::boolean and t.shop_id = (v_who ->> 'shop_id')::uuid))
             order by t.last_message_at desc limit 100) t), '[]'::jsonb);
end;
$function$;

-- The customer's latest answered ticket still waiting for a rating (the pop-up): resolved, or closed less than 24 h ago.
create or replace function public.customer_ticket_to_rate()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('id', t.id, 'number', t.ticket_number)
    from public.support_tickets t
   where (select private.is_active_customer()) and t.user_id = (select auth.uid()) and t.source = 'customer' and t.rating is null
     and (t.status = 'resolved' or (t.status = 'closed' and t.closed_at > now() - interval '24 hours'))
   order by t.updated_at desc
   limit 1
$$;
revoke all on function public.customer_ticket_to_rate() from public, anon;
grant execute on function public.customer_ticket_to_rate() to authenticated;

-- Every message of the tickets opened in a period (Excel export, sheet "Conversations"). Internal staff notes included, marked.
create or replace function public.admin_support_ticket_messages(p_from timestamptz, p_to timestamptz, p_limit integer default 50000)
returns table(ticket_number text, app text, ticket_status text, message_id bigint, sent_at timestamptz, sender text, author text,
              author_member_id text, body text, internal boolean, has_image boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_view('support.view');
  return query
    select t.ticket_number, t.source, t.status, m.id, m.created_at,
           case when m.from_staff and m.internal then 'Staff note' when m.from_staff then 'Abiye staff'
                when t.source = 'courier' then 'Courier' when t.source = 'shop' then 'Shop' when t.source = 'visitor' then 'Visitor' else 'Customer' end,
           coalesce(private.actor_name(m.author_id), t.visitor_name, ''),
           case when m.author_id is null then null else private.member_of(m.author_id) end,
           m.body, m.internal, m.image_path is not null
      from public.support_ticket_messages m
      join public.support_tickets t on t.id = m.ticket_id
     where t.created_at >= p_from and t.created_at < p_to and private.ticket_readable(t.level)
     order by t.created_at, t.id, m.id
     limit greatest(1, least(coalesce(p_limit, 50000), 50000));
end;
$$;
revoke all on function public.admin_support_ticket_messages(timestamptz, timestamptz, integer) from public, anon;
grant execute on function public.admin_support_ticket_messages(timestamptz, timestamptz, integer) to authenticated;

-- Every ticket opened in a period, from all apps (customer, courier, shop, visitor, system), for the Excel export.
create or replace function public.admin_support_tickets_export(p_from timestamptz, p_to timestamptz)
returns table(ticket_number text, app text, member_id text, person text, category text, subject text, details text, order_number text,
              status text, queue smallint, priority smallint, assigned_name text, created_at timestamptz, last_message_at timestamptz,
              messages bigint, resolved_at timestamptz, closed_at timestamptz, rating smallint, rating_comment text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_view('support.view');
  return query
    select t.ticket_number, t.source,
           coalesce(c.member_id, private.member_of(t.user_id)),
           coalesce(c.full_name, p.full_name, t.visitor_name, ''),
           t.category, t.subject, t.details, t.order_number, t.status, t.level::smallint, t.priority, private.actor_name(t.assigned_to),
           t.created_at, t.last_message_at, (select count(*) from public.support_ticket_messages m where m.ticket_id = t.id),
           t.resolved_at, t.closed_at, t.rating, t.rating_comment
      from public.support_tickets t
      left join public.customer_accounts c on c.id = t.user_id
      left join public.profiles p on p.id = t.user_id
     where t.created_at >= p_from and t.created_at < p_to and private.ticket_readable(t.level)
     order by t.created_at
     limit 20000;
end;
$$;
revoke all on function public.admin_support_tickets_export(timestamptz, timestamptz) from public, anon;
grant execute on function public.admin_support_tickets_export(timestamptz, timestamptz) to authenticated;
