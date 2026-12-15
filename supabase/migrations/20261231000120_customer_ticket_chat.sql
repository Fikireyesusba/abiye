-- =============================================================================
-- 0120 CUSTOMER TICKETS WORK LIKE COURIER / SHOP TICKETS
--   * One live chat per customer ticket (same as couriers / shops): customer_ticket_chat(id, after) returns new
--     messages + status + who is handling it ("Abiye · first name"), and marks the answers read (red dot).
--   * customer_reply_ticket: up to 60 messages / hour, marks read, and the support Telegram group hears about the
--     message only while nobody holds the ticket (the person holding it gets the alert in the portal).
--   * Staff chat shows the customer's name on their messages.
-- =============================================================================

create or replace function public.customer_ticket_chat(p_ticket_id uuid, p_after bigint default 0)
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
  select * into v_t from public.support_tickets where id = p_ticket_id and user_id = v_uid and source = 'customer';
  if v_t.id is null or (v_t.status = 'closed' and v_t.closed_at <= now() - interval '24 hours') then perform private.app_error('not_found'); end if;
  v_out := jsonb_build_object(
    'status', v_t.status, 'priority', v_t.priority,
    'handler', case when v_t.assigned_to is not null then private.chat_staff_name(v_t.assigned_to) end,
    'messages', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'from_staff', m.from_staff, 'mine', m.author_id = v_uid, 'body', m.body, 'created_at', m.created_at,
                    'author', case when m.from_staff then private.chat_staff_name(m.author_id) end) order by m.id)
                  from public.support_ticket_messages m where m.ticket_id = v_t.id and not m.internal and m.id > coalesce(p_after, 0)), '[]'::jsonb));
  perform private.ticket_mark_read(v_t.id, v_uid);
  return v_out;
end;
$$;
revoke all on function public.customer_ticket_chat(uuid, bigint) from public, anon;
grant execute on function public.customer_ticket_chat(uuid, bigint) to authenticated;

create or replace function public.customer_reply_ticket(p_ticket_id uuid, p_body text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_t public.support_tickets;
  v_body text := btrim(coalesce(p_body, ''));
begin
  if not private.is_active_customer() then perform private.app_error('login_required'); end if;
  select * into v_t from public.support_tickets where id = p_ticket_id and user_id = (select auth.uid()) for update;
  if not found or (v_t.status = 'closed' and v_t.closed_at <= now() - interval '24 hours') then perform private.app_error('not_found'); end if;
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
  if v_t.assigned_to is null then
    perform private.enqueue_notification('support_reply', 'support_reply:' || v_t.id || ':' || (select max(id) from public.support_ticket_messages where ticket_id = v_t.id),
      jsonb_build_object('ticket_id', v_t.id, 'number', v_t.ticket_number, 'subject', v_t.subject, 'message', left(v_body, 1500),
        'user_id', private.member_of(v_t.user_id), 'customer', (select full_name from public.customer_accounts where id = v_t.user_id),
        'source', v_t.source, 'level', v_t.level));
  end if;
end;
$$;
revoke all on function public.customer_reply_ticket(uuid, text) from public, anon;
grant execute on function public.customer_reply_ticket(uuid, text) to authenticated;

-- Staff chat: the requester's name for customers too (they have no staff profile).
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
                    'author', coalesce((select full_name from public.profiles where id = m.author_id),
                                       (select nullif(full_name, '') from public.customer_accounts where id = m.author_id),
                                       case when m.from_staff then 'Abiye (automatic)' end)) order by m.id)
                  from public.support_ticket_messages m where m.ticket_id = v_t.id and m.id > coalesce(p_after, 0)), '[]'::jsonb));
  insert into private.ticket_reads (ticket_id, profile_id, last_read_id)
  values (v_t.id, v_uid, coalesce((select max(id) from public.support_ticket_messages where ticket_id = v_t.id), 0))
  on conflict (ticket_id, profile_id) do update set last_read_id = greatest(private.ticket_reads.last_read_id, excluded.last_read_id), read_at = now();
  return v_out;
end;
$$;
revoke all on function public.admin_ticket_chat(uuid, bigint) from public, anon;
grant execute on function public.admin_ticket_chat(uuid, bigint) to authenticated;

-- Courier / shop ticket: + priority, impact, source and shop for the ticket template.
create or replace function public.partner_ticket(p_ticket_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_t public.support_tickets;
  v_r private.ticket_requests;
begin
  select * into v_t from public.support_tickets where id = p_ticket_id;
  if v_t.id is null or not private.partner_ticket_visible(v_t) then perform private.app_error('not_found'); end if;
  select * into v_r from private.ticket_requests where ticket_id = v_t.id;
  return jsonb_build_object(
    'id', v_t.id, 'number', v_t.ticket_number, 'category', v_t.category, 'subject', v_t.subject, 'details', v_t.details, 'status', v_t.status,
    'created_at', v_t.created_at, 'priority', v_t.priority, 'impact', v_t.impact, 'source', v_t.source,
    'shop', (select name from public.partner_shops where id = v_t.shop_id), 'by', (select full_name from public.profiles where id = v_t.user_id), 'mine', v_t.user_id = (select auth.uid()),
    'request', case when v_r.ticket_id is not null then jsonb_build_object('kind', v_r.kind, 'label', private.request_kind_label(v_r.kind),
                 'status', v_t.request_status, 'note', v_r.note, 'decided_at', v_r.decided_at,
                 'details', case when v_r.kind = 'bank_change' then private.mask_bank(v_r.details) else v_r.details - 'profile_id' end) end,
    'messages', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'from_staff', m.from_staff, 'body', m.body, 'created_at', m.created_at,
                    'author', case when m.from_staff then 'Abiye' else (select full_name from public.profiles where id = m.author_id) end) order by m.id)
                  from public.support_ticket_messages m where m.ticket_id = v_t.id and not m.internal), '[]'::jsonb));
end;
$$;
revoke all on function public.partner_ticket(uuid) from public, anon;
grant execute on function public.partner_ticket(uuid) to authenticated;
