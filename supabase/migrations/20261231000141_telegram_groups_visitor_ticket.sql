-- =============================================================================
-- 0141 STAFF TELEGRAM GROUPS A–E + VISITOR "TECHNICAL ISSUE" TICKET
--   Groups (bots/chats in Vercel):
--     A support    — tickets (customers, couriers, shops, visitors), applications, account approvals, requests
--     B orders     — new paid orders only (payment verified / paid with balance / online), operations alerts
--     C payments   — manual payments waiting for Finance (items, each item's shop, customer), receipt files,
--                    top-ups, online payments to check, refunds
--     D exports    — every Excel export (the file)
--     E monitoring — security events (not sign-ins), accounts locked after 3 wrong passwords, critical admin
--                    changes, promotions, wrong delivery PINs
--   No Telegram for sign-in activity or order / delivery status changes (they stay on the order and in Security).
--   Visitors who are not signed in can report one thing through Fiki: a technical issue (ticket, source 'visitor').
-- =============================================================================

-- ------------------------------------------------------------ which group gets which message
create or replace function private.telegram_group(p_event text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_event in ('support_ticket', 'support_reply', 'support_rating', 'support_test', 'account_pending', 'partner_application',
                     'partner_request', 'internal_ticket', 'ticket_level') then 'support'
    when p_event in ('new_order', 'payment_resubmitted', 'payment_rejected', 'receipt_record', 'receipts_test', 'payments_test',
                     'wallet_topup', 'topup_verified', 'topup_rejected', 'online_payment_review', 'order_refunded') then 'payments'
    when p_event in ('excel_export', 'exports_test') then 'exports'
    when p_event in ('security_event', 'security_alert', 'admin_action', 'security_test', 'account_locked', 'promotion_alert',
                     'delivery_pin_alert', 'document_expiry', 'low_stock', 'out_of_stock', 'stock_test') then 'monitoring'
    when p_event in ('shop_order_paid', 'shop_telegram_test', 'shop_telegram_linked', 'shop_telegram_group_removed') then 'shops'
    else 'orders'   -- payment_verified, wallet_order_paid, ops_*, test_message
  end
$$;

-- ------------------------------------------------------------ what is never sent to Telegram
create or replace function private.telegram_filter()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.channel <> 'telegram' then return new; end if;
  -- Order and delivery steps, copies of customer messages, monitoring that has its own place in admin.
  if new.event_type in ('order_placed', 'order_status', 'order_cancelled', 'payment_rejected', 'notification_copy', 'delivery_update', 'delivery_test',
                        'delivery_alert', 'delivery_pin_alert', 'document_expiry', 'low_stock', 'out_of_stock', 'stock_test', 'operations_test') then
    return null;
  end if;
  -- Sign-in activity is never sent (it stays under Admin → Security); a locked account is (account_locked).
  if new.event_type = 'security_event' and coalesce(new.payload ->> 'kind', '') not in ('upload_blocked', 'scan_unavailable') then
    return null;
  end if;
  if new.event_type = 'security_alert' then return null; end if;
  -- Excel exports arrive as the file in the exports group; no second "admin action" message.
  if new.event_type = 'admin_action' and coalesce(new.payload ->> 'action', '') like 'export\_%' then return null; end if;
  return new;
end;
$$;

-- ------------------------------------------------------------ visitor tickets
alter table public.support_tickets add column if not exists visitor_name text check (char_length(visitor_name) between 2 and 80);
alter table public.support_tickets add column if not exists visitor_contact text check (char_length(visitor_contact) between 6 and 254);
alter table public.support_tickets drop constraint if exists support_tickets_source_check;
alter table public.support_tickets add constraint support_tickets_source_check
  check (source in ('customer', 'courier', 'shop', 'system', 'visitor'));
alter table public.support_tickets drop constraint if exists support_tickets_system_check;
alter table public.support_tickets add constraint support_tickets_system_check
  check ((source in ('system', 'visitor')) = (user_id is null));
alter table public.support_tickets drop constraint if exists support_tickets_visitor_check;
alter table public.support_tickets add constraint support_tickets_visitor_check
  check ((source = 'visitor') = (visitor_contact is not null));
alter table public.support_tickets drop constraint if exists support_tickets_category_check;
alter table public.support_tickets add constraint support_tickets_category_check
  check (category in ('order', 'payment', 'delivery', 'wallet', 'account', 'product', 'app', 'other', 'bank', 'team', 'earnings', 'documents', 'technical'));

-- Visitors have no app to answer in: their tickets never wait for "the customer" (no reminders / auto-close).
create or replace function private.support_ticket_defaults()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.source in ('system', 'visitor') and new.status = 'waiting_customer' then new.status := 'in_progress'; end if;
  if tg_op = 'INSERT' then
    if new.request_kind = 'bank_change' and new.impact = 'other' then new.impact := 'high'; end if;
    new.priority := private.ticket_priority('support', new.category, new.impact);
  end if;
  -- Waiting for the requester: start the 24 h / 48 h reminders and the 72 h close.
  if new.status = 'waiting_customer' and (tg_op = 'INSERT' or old.status is distinct from 'waiting_customer') then
    new.waiting_since := now();
    new.reminders_sent := 0;
  elsif new.status <> 'waiting_customer' then
    new.waiting_since := null;
    new.reminders_sent := 0;
  end if;
  return new;
end;
$$;

-- Server only (after validation and rate limiting): a visitor reports a technical issue from Fiki.
-- p_contact is a lowercase email or a +251 phone number. Staff see it on the ticket (not in Telegram).
create or replace function public.visitor_create_ticket(p_name text, p_contact text, p_details text, p_page text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := nullif(left(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), 80), '');
  v_contact text := lower(btrim(coalesce(p_contact, '')));
  v_details text := btrim(coalesce(p_details, ''));
  v_page text := nullif(left(btrim(coalesce(p_page, '')), 200), '');
  v_ticket public.support_tickets;
begin
  if v_name is null or char_length(v_name) < 2 then perform private.app_error('invalid_name'); end if;
  if not (v_contact ~ '^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$' or v_contact ~ '^\+251[79][0-9]{8}$') then
    perform private.app_error('invalid_request', 'contact');
  end if;
  if char_length(v_details) < 10 or char_length(v_details) > 3000 then perform private.app_error('invalid_request', 'details'); end if;
  if private.email_is_blocked(v_contact) then perform private.app_error('email_blocked'); end if;
  -- At most 3 open visitor tickets per contact, and 100 a day overall.
  if (select count(*) from public.support_tickets where source = 'visitor' and visitor_contact = v_contact
        and status not in ('resolved', 'closed')) >= 3
     or (select count(*) from public.support_tickets where source = 'visitor' and created_at > now() - interval '1 day') >= 100 then
    perform private.app_error('rate_limited');
  end if;
  insert into public.support_tickets (user_id, source, category, subject, details, visitor_name, visitor_contact, impact)
  values (null, 'visitor', 'technical', 'Technical issue (visitor)',
          v_details || case when v_page is not null then E'\n\nPage: ' || v_page else '' end, v_name, v_contact, 'high')
  returning * into v_ticket;
  perform private.audit('ticket_created', 'support_ticket', v_ticket.id::text, null,
    jsonb_build_object('category', 'technical', 'subject', v_ticket.subject), jsonb_build_object('ticket_number', v_ticket.ticket_number, 'visitor', true));
  -- Staff Telegram: the ticket and what happened only (no name, email or phone).
  perform private.enqueue_notification('support_ticket', 'support_ticket:' || v_ticket.id,
    jsonb_build_object('ticket_id', v_ticket.id, 'number', v_ticket.ticket_number, 'category', 'technical', 'subject', v_ticket.subject,
      'details', left(v_details, 1500), 'visitor', true));
  return jsonb_build_object('ticket_id', v_ticket.id, 'ticket_number', v_ticket.ticket_number);
end;
$$;
revoke all on function public.visitor_create_ticket(text, text, text, text) from public, anon, authenticated;
grant execute on function public.visitor_create_ticket(text, text, text, text) to service_role;

-- Staff see the visitor's name and contact on the ticket and in the queues.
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
  v_decide := v_r.ticket_id is not null and private.has_permission(private.ticket_request_permission(v_r.kind));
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
           and private.profile_has_permission(p.id, private.queue_permission(v_t.level))), '[]'::jsonb) end);
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_ticket_queue(p_level integer, p_state text DEFAULT 'active'::text, p_search text DEFAULT NULL::text)
 RETURNS TABLE(id uuid, ticket_number text, source text, shop text, requester text, member_id text, category text, subject text, status text, request_kind text, request_status text, assigned_name text, created_at timestamp with time zone, last_message_at timestamp with time zone, level_changed_at timestamp with time zone, waiting_on_us boolean, priority smallint, impact text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_q text := nullif(btrim(coalesce(p_search, '')), '');
  v_state text := coalesce(p_state, 'active');
begin
  if p_level is null or p_level not between 1 and 5 or not private.ticket_readable(p_level::smallint) then perform private.app_error('forbidden'); end if;
  return query
    select t.id, t.ticket_number, t.source, s.name, coalesce(c.full_name, p.full_name, t.visitor_name), private.member_of(t.user_id), t.category, t.subject, t.status,
           t.request_kind, t.request_status, private.actor_name(t.assigned_to), t.created_at, t.last_message_at, t.level_changed_at,
           t.status in ('open', 'in_progress'), t.priority, t.impact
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
            or private.member_of(t.user_id) = v_q or coalesce(c.full_name, p.full_name, t.visitor_name) ilike '%' || v_q || '%')
     order by case when t.status in ('open', 'in_progress') then 0 else 1 end, t.priority,
              case t.status when 'open' then 0 when 'in_progress' then 1 when 'waiting_customer' then 2 else 3 end, t.created_at
     limit 500;
end;
$function$;

-- ------------------------------------------------------------ test message for any of the five groups
create or replace function public.admin_queue_group_test(p_group text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event text := case p_group when 'orders' then 'test_message' when 'payments' then 'payments_test' when 'support' then 'support_test'
                               when 'exports' then 'exports_test' when 'monitoring' then 'security_test' end;
begin
  perform private.require_permission('settings.manage');
  if v_event is null then perform private.app_error('invalid_request'); end if;
  perform private.enqueue_notification(v_event, v_event || ':' || gen_random_uuid(),
    jsonb_build_object('requested_by', private.actor_name(auth.uid()), 'requested_at', now()));
end;
$$;
revoke all on function public.admin_queue_group_test(text) from public, anon;
grant execute on function public.admin_queue_group_test(text) to authenticated;

-- Critical admin changes go to the monitoring group again (0086 had stopped them). Staff messages name people by
-- User ID only: who did it, and whose account changed; no before / after of personal records (profiles).
create or replace function private.feed_admin_action()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_personal boolean := new.entity_type in ('profiles', 'customer_accounts');
  v_subject uuid := case when new.entity_type in ('profiles', 'customer_accounts') and coalesce(new.entity_id, '') ~ '^[0-9a-fA-F-]{36}$' then new.entity_id::uuid end;
begin
  if not private.feed_on('admin') then return null; end if;
  if not (new.action in ('email_blocked', 'email_unblocked', 'security_reviewed', 'data_reset', 'audit_cleared', 'mfa_reset',
                         'wallet_adjusted', 'customer_deactivated', 'customer_reactivated', 'customer_deleted', 'password_reset_sent',
                         'receipt_archive_set', 'receipt_archive_backfill', 'account_unlocked', 'temporary_password_set')
          or new.action like 'export\_%'
          or new.entity_type in ('profiles', 'role_permissions', 'bank_accounts', 'website_settings')) then
    return null;
  end if;
  perform private.enqueue_notification('admin_action', 'feed:admin:' || new.id, jsonb_build_object(
    'action', new.action, 'entity_type', new.entity_type,
    'entity_id', case when v_personal then null else new.entity_id end,
    'actor_user_id', private.member_of(new.actor_id), 'subject_user_id', private.member_of(v_subject), 'role', new.actor_role,
    'before', case when v_personal then '' else left(coalesce(new.before_data::text, ''), 1500) end,
    'after', case when v_personal then '' else left(coalesce(new.after_data::text, ''), 1500) end,
    'metadata', case when v_personal then '{}'::jsonb else new.metadata end, 'at', new.created_at));
  return null;
end;
$$;
