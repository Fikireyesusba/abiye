-- =============================================================================
-- 0182 TICKET QUEUES: no automatic assignment; everyone sees every queue; only queue members change a ticket.
--   * New and moved tickets stay in their queue (L1, L2, L3, HR, Finance) until someone takes them
--     ("Take this ticket") or a member of that queue gives it to a colleague of the same queue.
--     Nothing is handed out automatically any more (also not when someone goes on duty or joins a queue).
--   * Anyone who works in the service portal (support or any queue permission) can open and read every queue.
--   * Changing a ticket (answer, note, status, priority, move, resolve) needs membership of the ticket's CURRENT
--     queue (Service portal → Ticket queues → Queue members). After a ticket is moved (escalated) to another queue,
--     the people of the old queue can still read it but no longer change it. Super Admins can always change it.
-- Re-runnable.
-- =============================================================================

-- Is this person a member of this queue (Super Admins always count)?
create or replace function private.queue_member(p_profile uuid, p_level smallint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from private.ticket_queue_members m where m.profile_id = p_profile and m.level = p_level)
      or exists (select 1 from public.profiles p join public.admin_roles r on r.id = p.role_id
                  where p.id = p_profile and p.is_active and r.key = 'super_admin')
$$;
revoke all on function private.queue_member(uuid, smallint) from public, anon;
grant execute on function private.queue_member(uuid, smallint) to authenticated, service_role;

-- ---- No automatic assignment ---------------------------------------------------------------------------------
drop trigger if exists support_tickets_auto_assign_staff on public.support_tickets;
drop trigger if exists support_tickets_requeue_assign on public.support_tickets;

create or replace function private.auto_assign_ticket(p_ticket_id uuid, p_skip uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  return null;  -- 0182: tickets stay in the queue until someone takes them
end;
$$;

create or replace function private.assign_waiting_tickets()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
begin
  return 0;  -- 0182: nothing is handed out automatically
end;
$$;

-- ---- Reading: every queue for everyone in the service portal --------------------------------------------------
create or replace function private.ticket_readable(p_level smallint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_level between 1 and 5 and (
    private.can_view('support.view') or private.has_permission('support.manage') or private.can_view('queue.level_one') or private.can_view('queue.level_two')
    or private.can_view('queue.level_three') or private.can_view('queue.hr') or private.can_view('queue.finance'))
$$;

-- ---- Changing: the queue's permission AND membership of that queue (Super Admin always) -------------------------
create or replace function private.ticket_writable(p_level smallint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case p_level
    when 1 then private.has_permission('support.manage') or private.has_permission('queue.level_one')
    when 2 then private.has_permission('queue.level_two')
    when 3 then private.has_permission('queue.level_three')
    when 4 then private.has_permission('queue.hr')
    when 5 then private.has_permission('queue.finance')
    else false end
    and private.queue_member((select auth.uid()), p_level)
$$;

-- The ticket: "Assigned to" offers only members of the ticket's queue.
CREATE OR REPLACE FUNCTION public.admin_ticket(p_ticket_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_t public.support_tickets;
  v_r private.ticket_requests;
  v_decide boolean;
begin
  select * into v_t from public.support_tickets where id = p_ticket_id;
  if v_t.id is null or not private.ticket_readable(v_t.level) then perform private.app_error('not_found'); end if;
  select * into v_r from private.ticket_requests where ticket_id = v_t.id;
  v_decide := v_r.ticket_id is not null and private.can_view(private.ticket_request_permission(v_r.kind));
  return jsonb_build_object(
    'ticket', to_jsonb(v_t),
    'requester', jsonb_build_object(
      'name', coalesce((select full_name from public.customer_accounts where id = v_t.user_id), (select full_name from public.profiles where id = v_t.user_id), v_t.visitor_name),
      'member_id', private.member_of(v_t.user_id),
      'email', coalesce((select email::text from auth.users where id = v_t.user_id), case when v_t.visitor_contact like '%@%' then v_t.visitor_contact end),
      'phone', coalesce((select phone from public.profiles where id = v_t.user_id), (select phone from public.customer_accounts where id = v_t.user_id),
                        case when v_t.visitor_contact not like '%@%' then v_t.visitor_contact end),
      'is_owner', (select is_owner from public.partner_staff where profile_id = v_t.user_id)),
    'shop', (select jsonb_build_object('id', s.id, 'name', s.name) from public.partner_shops s where s.id = v_t.shop_id),
    'about', private.ticket_about(v_t), 'assigned_name', private.actor_name(v_t.assigned_to),
    'messages', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'from_staff', m.from_staff, 'internal', m.internal, 'body', m.body,
                    'created_at', m.created_at, 'author', case when m.from_staff then coalesce(private.actor_name(m.author_id), 'Abiye') end) order by m.id)
                  from public.support_ticket_messages m where m.ticket_id = v_t.id), '[]'::jsonb),
    'request', case when v_r.ticket_id is not null then jsonb_build_object(
        'kind', v_r.kind, 'status', v_t.request_status,
        'details', case when v_decide or v_r.kind <> 'bank_change' then v_r.details - 'profile_id' else private.mask_bank(v_r.details) end,
        'current_bank', case when v_r.kind = 'bank_change' and v_decide then
          (select jsonb_build_object('bank_name', b.bank_name, 'account_holder', b.account_holder, 'account_number', b.account_number, 'updated_at', b.updated_at)
             from public.payee_banks b where b.party = v_t.source and b.ref_id = coalesce(v_t.shop_id, v_t.user_id)) end,
        'decided_by', private.actor_name(v_r.decided_by), 'decided_at', v_r.decided_at, 'note', v_r.note,
        'can_decide', v_decide and v_t.request_status = 'pending',
        'needs', private.ticket_request_permission(v_r.kind)) end,
    'can_write', private.ticket_writable(v_t.level),
    'staff', case when private.ticket_writable(v_t.level) then coalesce((
        select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name) order by p.full_name)
          from public.profiles p join public.admin_roles r on r.id = p.role_id
         where p.is_active and p.removed_at is null and r.key not in ('courier', 'partner')
           and private.queue_member(p.id, v_t.level)), '[]'::jsonb) end);
end;
$function$;

-- Giving a ticket to someone: only a member of the ticket's queue.
CREATE OR REPLACE FUNCTION public.admin_update_ticket(p_ticket_id uuid, p_status text DEFAULT NULL::text, p_assigned_to uuid DEFAULT NULL::uuid, p_unassign boolean DEFAULT false, p_message text DEFAULT NULL::text, p_internal boolean DEFAULT false, p_image text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_t public.support_tickets;
  v_msg text := nullif(btrim(coalesce(p_message, '')), '');
  v_status text;
begin
  select * into v_t from public.support_tickets where id = p_ticket_id for update;
  if not found then perform private.app_error('not_found'); end if;
  if not private.ticket_writable(v_t.level) then perform private.app_error('forbidden', 'level'); end if;
  if p_status is not null and p_status not in ('open', 'in_progress', 'waiting_customer', 'resolved', 'closed') then
    perform private.app_error('invalid_request', 'status');
  end if;
  if p_assigned_to is not null and not exists (select 1 from public.profiles where id = p_assigned_to and is_active and removed_at is null) then
    perform private.app_error('invalid_assignee');
  end if;
  -- 0182: only a member of the ticket's queue can be given the ticket.
  if p_assigned_to is not null and not private.queue_member(p_assigned_to, v_t.level) then
    perform private.app_error('invalid_assignee');
  end if;
  if v_msg is not null and char_length(v_msg) > 3000 then perform private.app_error('invalid_request', 'message'); end if;
  if p_image is not null and not private.ticket_image_ok(v_t.id, p_image) then perform private.app_error('invalid_request', 'image'); end if;
  if v_msg is null and p_image is not null then v_msg := ''; end if;
  v_status := coalesce(p_status, case when v_msg is not null and not p_internal and v_t.status in ('open', 'in_progress') then 'waiting_customer' else v_t.status end);
  if v_msg is not null then
    insert into public.support_ticket_messages (ticket_id, author_id, from_staff, internal, body, image_path)
    values (v_t.id, (select auth.uid()), true, coalesce(p_internal, false), v_msg, p_image);
  end if;
  update public.support_tickets
     set status = v_status,
         assigned_to = case when p_unassign then null else coalesce(p_assigned_to, assigned_to) end,
         last_message_at = case when v_msg is not null then now() else last_message_at end,
         resolved_at = case when v_status = 'resolved' and v_t.status <> 'resolved' then now() when v_status in ('open', 'in_progress', 'waiting_customer') then null else resolved_at end,
         closed_at = case when v_status = 'closed' and v_t.status <> 'closed' then now() when v_status <> 'closed' then null else closed_at end
   where id = v_t.id;
  perform private.audit('ticket_updated', 'support_ticket', v_t.id::text,
    jsonb_build_object('status', v_t.status, 'assigned_to', private.actor_name(v_t.assigned_to)),
    jsonb_build_object('status', v_status, 'assigned_to', private.actor_name(case when p_unassign then null else coalesce(p_assigned_to, v_t.assigned_to) end),
                       'replied', v_msg is not null and not p_internal, 'note', v_msg is not null and p_internal),
    jsonb_build_object('ticket_number', v_t.ticket_number, 'level', v_t.level));
  if (v_msg is not null and not p_internal) or v_status is distinct from v_t.status then
    perform private.ticket_notify(v_t, v_status, case when p_internal then null else coalesce(nullif(v_msg, ''), '[screenshot]') end, extract(epoch from clock_timestamp())::text);
  end if;
end;
$function$;
