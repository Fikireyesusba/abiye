-- 0114: one ticket system with three queues (requested 2026-12-15).
--   * Customer tickets AND courier / shop requests are tickets (public.support_tickets) with a level:
--       L1 = first line (support), L2 = Engineering, L3 = Super Admin. New tickets start at L1.
--   * Staff move a ticket up / down a level (with a note); only people of that level work it.
--   * Couriers and shops open tickets from their apps (any topic) with a conversation, like customers.
--     Bank change, new agent and product-rights tickets carry a request that the right team approves inside the
--     ticket (bank: finance.payouts; agents / product rights: partners.manage). Request details live in a private
--     table: a full new account number is shown only to finance staff.
--   * The 0113 requests (private.partner_requests) are copied into tickets and the 0113 request functions removed.
-- Needs 0113.

-- ------------------------------------------------------------ permissions
insert into public.admin_permissions (key, description) values
  ('queue.level_one', 'Work the L1 ticket queue (customer, courier and shop tickets)'),
  ('queue.level_two', 'Work the L2 ticket queue (Engineering)'),
  ('queue.level_three', 'Work the L3 ticket queue (Super Admin)')
on conflict (key) do nothing;
insert into public.role_permissions (role_id, permission_key)
select distinct rp.role_id, 'queue.level_one' from public.role_permissions rp where rp.permission_key = 'support.manage'
on conflict do nothing;
insert into public.role_permissions (role_id, permission_key)
select r.id, 'queue.level_two' from public.admin_roles r where r.key in ('engineering', 'super_admin')
on conflict do nothing;
insert into public.role_permissions (role_id, permission_key)
select r.id, 'queue.level_three' from public.admin_roles r where r.key = 'super_admin'
on conflict do nothing;

-- ------------------------------------------------------------ tickets: who opened it, level, request
alter table public.support_tickets
  add column if not exists source text not null default 'customer',
  add column if not exists shop_id uuid references public.partner_shops(id) on delete set null,
  add column if not exists level smallint not null default 1,
  add column if not exists level_changed_at timestamptz,
  add column if not exists request_kind text,
  add column if not exists request_status text;
alter table public.support_tickets drop constraint if exists support_tickets_source_check;
alter table public.support_tickets add constraint support_tickets_source_check check (source in ('customer', 'courier', 'shop'));
alter table public.support_tickets drop constraint if exists support_tickets_level_check;
alter table public.support_tickets add constraint support_tickets_level_check check (level between 1 and 3);
alter table public.support_tickets drop constraint if exists support_tickets_request_check;
alter table public.support_tickets add constraint support_tickets_request_check check (
  (request_kind is null and request_status is null)
  or (request_kind in ('bank_change', 'new_agent', 'product_access') and request_status in ('pending', 'approved', 'rejected')));
alter table public.support_tickets drop constraint if exists support_tickets_category_check;
alter table public.support_tickets add constraint support_tickets_category_check check (
  category in ('order', 'payment', 'delivery', 'printing', 'wallet', 'account', 'product', 'app', 'other', 'bank', 'team', 'earnings'));
create index if not exists support_tickets_level_idx on public.support_tickets (level, status, last_message_at desc);
create index if not exists support_tickets_shop_idx on public.support_tickets (shop_id, created_at desc) where shop_id is not null;

create table if not exists private.ticket_requests (
  ticket_id   uuid primary key references public.support_tickets(id) on delete cascade,
  kind        text not null check (kind in ('bank_change', 'new_agent', 'product_access')),
  details     jsonb not null,
  decided_by  uuid references public.profiles(id) on delete set null,
  decided_at  timestamptz,
  note        text check (char_length(note) <= 1000)
);
alter table private.ticket_requests enable row level security;
revoke all on private.ticket_requests from public, anon, authenticated;

-- ------------------------------------------------------------ who may see / work a ticket of a level
create or replace function private.ticket_readable(p_level smallint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_permission('support.view') or private.has_permission('queue.level_one')
      or (p_level >= 2 and private.has_permission('queue.level_two')) or private.has_permission('queue.level_three')
$$;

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
    else false end
$$;
revoke all on function private.ticket_readable(smallint) from public;
revoke all on function private.ticket_writable(smallint) from public;
grant execute on function private.ticket_readable(smallint) to authenticated;

drop policy if exists support_tickets_staff_read on public.support_tickets;
create policy support_tickets_staff_read on public.support_tickets for select to authenticated
  using ((select private.ticket_readable(level)));
drop policy if exists support_messages_staff_read on public.support_ticket_messages;
create policy support_messages_staff_read on public.support_ticket_messages for select to authenticated
  using (exists (select 1 from public.support_tickets t where t.id = ticket_id and private.ticket_readable(t.level)));

-- ------------------------------------------------------------ telling the person who opened the ticket
create or replace function private.ticket_notify(p_t public.support_tickets, p_status text, p_message text, p_dedupe text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_t.source = 'courier' then
    perform private.notify_courier(p_t.user_id, 'message', 'Ticket ' || p_t.ticket_number || ': ' ||
      case when p_message is not null then 'new answer' else 'now ' || replace(p_status, '_', ' ') end,
      left(coalesce(p_message, p_t.subject), 500), null);
  elsif p_t.source = 'shop' then
    perform private.enqueue_customer_email('partner_ticket_update', 'pticket:' || p_t.id || ':' || p_dedupe, p_t.user_id,
      jsonb_build_object('ticket_id', p_t.id, 'number', p_t.ticket_number, 'subject', p_t.subject, 'status', p_status,
                         'message', left(p_message, 1500), 'shop', (select name from public.partner_shops where id = p_t.shop_id)));
  else
    perform private.enqueue_customer_email('customer_ticket_update', 'ticket:' || p_t.id || ':' || p_dedupe, p_t.user_id,
      jsonb_build_object('ticket_id', p_t.id, 'number', p_t.ticket_number, 'subject', p_t.subject, 'status', p_status, 'message', left(p_message, 1500)));
  end if;
end;
$$;
revoke all on function private.ticket_notify(public.support_tickets, text, text, text) from public;

-- Staff: reply / note / status / assignee — only on tickets of their level.
create or replace function public.admin_update_ticket(
  p_ticket_id uuid, p_status text default null, p_assigned_to uuid default null, p_unassign boolean default false,
  p_message text default null, p_internal boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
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
  if v_msg is not null and char_length(v_msg) > 3000 then perform private.app_error('invalid_request', 'message'); end if;
  v_status := coalesce(p_status, case when v_msg is not null and not p_internal and v_t.status in ('open', 'in_progress') then 'waiting_customer' else v_t.status end);
  if v_msg is not null then
    insert into public.support_ticket_messages (ticket_id, author_id, from_staff, internal, body)
    values (v_t.id, (select auth.uid()), true, coalesce(p_internal, false), v_msg);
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
    perform private.ticket_notify(v_t, v_status, case when p_internal then null else v_msg end, extract(epoch from clock_timestamp())::text);
  end if;
end;
$$;

-- Move a ticket to another level (escalate to L2 Engineering / L3 Super Admin, or back down).
create or replace function public.admin_ticket_move(p_ticket_id uuid, p_level integer, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_t public.support_tickets;
  v_note text := btrim(coalesce(p_note, ''));
begin
  select * into v_t from public.support_tickets where id = p_ticket_id for update;
  if not found then perform private.app_error('not_found'); end if;
  if not private.ticket_writable(v_t.level) then perform private.app_error('forbidden', 'level'); end if;
  if p_level is null or p_level not between 1 and 3 or p_level = v_t.level then perform private.app_error('invalid_request', 'level'); end if;
  if v_t.status = 'closed' then perform private.app_error('invalid_transition', 'closed'); end if;
  if char_length(v_note) < 3 then perform private.app_error('note_required'); end if;
  if char_length(v_note) > 1000 then perform private.app_error('invalid_request', 'note'); end if;
  insert into public.support_ticket_messages (ticket_id, author_id, from_staff, internal, body)
  values (v_t.id, (select auth.uid()), true, true, 'Moved from L' || v_t.level || ' to L' || p_level || ': ' || v_note);
  update public.support_tickets
     set level = p_level, level_changed_at = now(), assigned_to = null,
         status = case when status in ('resolved', 'waiting_customer') then 'open' else status end, resolved_at = null
   where id = v_t.id;
  perform private.audit(case when p_level > v_t.level then 'ticket_escalated' else 'ticket_moved_down' end, 'support_ticket', v_t.id::text,
    jsonb_build_object('level', v_t.level), jsonb_build_object('level', p_level),
    jsonb_build_object('ticket_number', v_t.ticket_number, 'note', left(v_note, 300)));
  perform private.enqueue_notification('ticket_level', 'ticket_level:' || v_t.id || ':' || extract(epoch from clock_timestamp())::text,
    jsonb_build_object('ticket_id', v_t.id, 'number', v_t.ticket_number, 'subject', v_t.subject, 'from_level', v_t.level, 'to_level', p_level,
                       'note', left(v_note, 1000), 'source', v_t.source, 'by', private.actor_name((select auth.uid())),
                       'user_id', private.member_of(v_t.user_id)));
end;
$$;

-- A queue: tickets of one level (L1 / L2 / L3). p_state: 'active' (not resolved / closed) or 'done'.
create or replace function public.admin_ticket_queue(p_level integer, p_state text default 'active', p_search text default null)
returns table (
  id uuid, ticket_number text, source text, shop text, requester text, member_id text, category text, subject text, status text,
  request_kind text, request_status text, assigned_name text, created_at timestamptz, last_message_at timestamptz, level_changed_at timestamptz,
  waiting_on_us boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_q text := nullif(btrim(coalesce(p_search, '')), '');
begin
  if p_level is null or p_level not between 1 and 3 or not private.ticket_readable(p_level::smallint) then perform private.app_error('forbidden'); end if;
  return query
    select t.id, t.ticket_number, t.source, s.name, coalesce(c.full_name, p.full_name), private.member_of(t.user_id), t.category, t.subject, t.status,
           t.request_kind, t.request_status, private.actor_name(t.assigned_to), t.created_at, t.last_message_at, t.level_changed_at,
           t.status in ('open', 'in_progress')
      from public.support_tickets t
      left join public.customer_accounts c on c.id = t.user_id
      left join public.profiles p on p.id = t.user_id
      left join public.partner_shops s on s.id = t.shop_id
     where t.level = p_level
       and (case when coalesce(p_state, 'active') = 'done' then t.status in ('resolved', 'closed') else t.status not in ('resolved', 'closed') end)
       and (v_q is null or t.ticket_number ilike '%' || v_q || '%' or t.subject ilike '%' || v_q || '%' or s.name ilike '%' || v_q || '%'
            or private.member_of(t.user_id) = v_q or coalesce(c.full_name, p.full_name) ilike '%' || v_q || '%')
     order by case t.status when 'open' then 0 when 'in_progress' then 1 when 'waiting_customer' then 2 else 3 end, t.last_message_at
     limit 500;
end;
$$;

create or replace function public.admin_ticket_counts()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'l1', case when private.ticket_readable(1::smallint) then (select count(*) from public.support_tickets where level = 1 and status in ('open', 'in_progress')) end,
    'l2', case when private.ticket_readable(2::smallint) then (select count(*) from public.support_tickets where level = 2 and status in ('open', 'in_progress')) end,
    'l3', case when private.ticket_readable(3::smallint) then (select count(*) from public.support_tickets where level = 3 and status in ('open', 'in_progress')) end)
$$;

-- Who can decide a request: bank → finance; agents / product rights → partner shops staff.
create or replace function private.ticket_request_permission(p_kind text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when p_kind = 'bank_change' then 'finance.payouts' else 'partners.manage' end
$$;

-- One ticket for the staff page: the ticket, who opened it, the conversation, the request, what the viewer may do.
create or replace function public.admin_ticket(p_ticket_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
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
      'name', coalesce((select full_name from public.customer_accounts where id = v_t.user_id), (select full_name from public.profiles where id = v_t.user_id)),
      'member_id', private.member_of(v_t.user_id),
      'email', (select email::text from auth.users where id = v_t.user_id),
      'phone', coalesce((select phone from public.profiles where id = v_t.user_id), (select phone from public.customer_accounts where id = v_t.user_id)),
      'is_owner', (select is_owner from public.partner_staff where profile_id = v_t.user_id)),
    'shop', (select jsonb_build_object('id', s.id, 'name', s.name) from public.partner_shops s where s.id = v_t.shop_id),
    'assigned_name', private.actor_name(v_t.assigned_to),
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
           and private.profile_has_permission(p.id, case v_t.level when 1 then 'queue.level_one' when 2 then 'queue.level_two' else 'queue.level_three' end)), '[]'::jsonb) end);
end;
$$;

-- ------------------------------------------------------------ courier / shop tickets
-- Who is asking: a courier, or someone of a partner shop (0113's private.request_party).
create or replace function private.request_kind_label(p_kind text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_kind when 'bank_change' then 'Bank account change' when 'new_agent' then 'New shop agent'
                     when 'product_access' then 'Product rights for an agent' else 'Question / other' end
$$;

create or replace function public.partner_ticket_create(p_category text, p_subject text, p_details text, p_request_kind text default null, p_request jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_who jsonb := private.request_party();
  v_party text := v_who ->> 'party';
  v_shop uuid := nullif(v_who ->> 'shop_id', '')::uuid;
  v_owner boolean := coalesce((v_who ->> 'is_owner')::boolean, false);
  v_subject text := nullif(left(btrim(coalesce(p_subject, '')), 120), '');
  v_details text := btrim(coalesce(p_details, ''));
  v_cat text := p_category;
  v_d jsonb;
  v_num text;
  v_email text;
  v_phone text;
  v_t public.support_tickets;
  p jsonb := coalesce(p_request, '{}'::jsonb);
begin
  if p_request_kind is not null and p_request_kind not in ('bank_change', 'new_agent', 'product_access') then perform private.app_error('invalid_request', 'kind'); end if;
  if v_party = 'courier' and p_request_kind in ('new_agent', 'product_access') then perform private.app_error('forbidden'); end if;
  if v_party = 'shop' and p_request_kind is not null and not v_owner then perform private.app_error('forbidden'); end if;
  if (select count(*) from public.support_tickets where user_id = v_uid and created_at > now() - interval '1 day') >= 10
     or (select count(*) from public.support_tickets where user_id = v_uid and status in ('open', 'in_progress', 'waiting_customer')) >= 5 then
    perform private.app_error('request_open', 'too many');
  end if;
  if char_length(v_details) > 3000 then perform private.app_error('invalid_request', 'details'); end if;

  if p_request_kind = 'bank_change' then
    v_cat := 'bank';
    v_num := regexp_replace(btrim(coalesce(p ->> 'account_number', '')), '\s+', ' ', 'g');
    if char_length(btrim(coalesce(p ->> 'bank_name', ''))) not between 2 and 80
       or char_length(btrim(coalesce(p ->> 'account_holder', ''))) not between 2 and 120
       or v_num !~ '^[0-9][0-9 -]{4,32}[0-9]$' then
      perform private.app_error('invalid_request', 'bank');
    end if;
    if char_length(v_details) < 5 then perform private.app_error('invalid_request', 'reason'); end if;
    if exists (select 1 from public.support_tickets t where t.request_kind = 'bank_change' and t.request_status = 'pending' and t.source = v_party
                and (case when v_party = 'courier' then t.user_id = v_uid else t.shop_id = v_shop end)) then
      perform private.app_error('request_open', 'bank');
    end if;
    v_d := jsonb_build_object('bank_name', btrim(p ->> 'bank_name'), 'account_holder', btrim(p ->> 'account_holder'), 'account_number', v_num);
    v_subject := coalesce(v_subject, 'Bank account change');
    v_details := 'New account: ' || (v_d ->> 'bank_name') || ', ' || (v_d ->> 'account_holder') || ', ending '
                 || right(regexp_replace(v_num, '\D', '', 'g'), 4) || E'\nReason: ' || v_details;
  elsif p_request_kind = 'new_agent' then
    v_cat := 'team';
    v_email := lower(btrim(coalesce(p ->> 'email', '')));
    v_phone := btrim(coalesce(p ->> 'phone', ''));
    if char_length(btrim(coalesce(p ->> 'first_name', ''))) not between 1 and 60 or char_length(btrim(coalesce(p ->> 'last_name', ''))) not between 1 and 60 then
      perform private.app_error('invalid_name');
    end if;
    if v_phone !~ '^\+251[79][0-9]{8}$' then perform private.app_error('invalid_phone'); end if;
    if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email) > 254 then perform private.app_error('invalid_request', 'email'); end if;
    if exists (select 1 from auth.users where lower(email) = v_email) then perform private.app_error('invalid_request', 'email taken'); end if;
    if exists (select 1 from private.ticket_requests r join public.support_tickets t on t.id = r.ticket_id
                where r.kind = 'new_agent' and t.request_status = 'pending' and lower(r.details ->> 'email') = v_email) then
      perform private.app_error('request_open', 'agent');
    end if;
    if private.shop_team_full(v_shop) then perform private.app_error('invalid_request', 'too many agents'); end if;
    v_d := jsonb_build_object('first_name', btrim(p ->> 'first_name'), 'last_name', btrim(p ->> 'last_name'),
                              'phone', v_phone, 'email', v_email, 'can_manage_products', coalesce((p ->> 'can_manage_products')::boolean, false));
    v_subject := coalesce(v_subject, 'New agent: ' || (v_d ->> 'first_name') || ' ' || (v_d ->> 'last_name'));
    v_details := 'New agent: ' || (v_d ->> 'first_name') || ' ' || (v_d ->> 'last_name') || ', ' || v_phone || ', ' || v_email
                 || E'\nAdd and edit products: ' || case when (v_d ->> 'can_manage_products')::boolean then 'yes' else 'no' end
                 || case when v_details <> '' then E'\nNote: ' || v_details else '' end;
  elsif p_request_kind = 'product_access' then
    v_cat := 'team';
    if coalesce(p ->> 'profile_id', '') !~ '^[0-9a-fA-F-]{36}$'
       or not exists (select 1 from public.partner_staff where profile_id = (p ->> 'profile_id')::uuid and shop_id = v_shop and not is_owner and not can_manage_products) then
      perform private.app_error('not_found');
    end if;
    if exists (select 1 from private.ticket_requests r join public.support_tickets t on t.id = r.ticket_id
                where r.kind = 'product_access' and t.request_status = 'pending' and r.details ->> 'profile_id' = p ->> 'profile_id') then
      perform private.app_error('request_open', 'products');
    end if;
    v_d := jsonb_build_object('profile_id', (p ->> 'profile_id')::uuid, 'name', (select full_name from public.profiles where id = (p ->> 'profile_id')::uuid));
    v_subject := coalesce(v_subject, 'Product rights for ' || (v_d ->> 'name'));
    v_details := 'Please let ' || (v_d ->> 'name') || ' add and edit our products.' || case when v_details <> '' then E'\nNote: ' || v_details else '' end;
  else
    if v_cat is null or not (v_cat = any(case when v_party = 'courier' then array['bank', 'earnings', 'delivery', 'app', 'account', 'other']
                                         else array['bank', 'team', 'product', 'order', 'earnings', 'app', 'account', 'other'] end)) then
      perform private.app_error('invalid_request', 'category');
    end if;
    if v_subject is null or char_length(v_subject) < 3 then perform private.app_error('invalid_request', 'subject'); end if;
    if char_length(v_details) < 10 then perform private.app_error('invalid_request', 'details'); end if;
  end if;

  insert into public.support_tickets (user_id, category, subject, details, source, shop_id, request_kind, request_status)
  values (v_uid, v_cat, v_subject, left(v_details, 3000), v_party, v_shop, p_request_kind, case when p_request_kind is not null then 'pending' end)
  returning * into v_t;
  if p_request_kind is not null then
    insert into private.ticket_requests (ticket_id, kind, details) values (v_t.id, p_request_kind, v_d);
  end if;
  perform private.audit('ticket_created', 'support_ticket', v_t.id::text, null,
    jsonb_build_object('category', v_cat, 'subject', v_t.subject, 'source', v_party, 'request', p_request_kind),
    jsonb_build_object('ticket_number', v_t.ticket_number, 'shop', (select name from public.partner_shops where id = v_shop)));
  perform private.enqueue_notification('support_ticket', 'support_ticket:' || v_t.id,
    jsonb_build_object('ticket_id', v_t.id, 'number', v_t.ticket_number, 'category', v_cat, 'subject', v_t.subject,
      'details', left(case when p_request_kind = 'bank_change' then v_t.subject else v_t.details end, 1500),
      'user_id', private.member_of(v_uid), 'source', v_party, 'customer', (select full_name from public.profiles where id = v_uid),
      'shop', (select name from public.partner_shops where id = v_shop), 'request', private.request_kind_label(p_request_kind)));
  return jsonb_build_object('ticket_id', v_t.id, 'ticket_number', v_t.ticket_number);
end;
$$;

-- Tickets a courier / shop person sees: couriers their own; a shop owner the whole shop's; an agent their own.
create or replace function private.partner_ticket_visible(p_t public.support_tickets)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_who jsonb := private.request_party();
begin
  return p_t.source = v_who ->> 'party'
     and (p_t.user_id = (select auth.uid())
          or (v_who ->> 'party' = 'shop' and (v_who ->> 'is_owner')::boolean and p_t.shop_id = (v_who ->> 'shop_id')::uuid));
end;
$$;
revoke all on function private.partner_ticket_visible(public.support_tickets) from public;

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
             'answered', exists (select 1 from public.support_ticket_messages m where m.ticket_id = t.id and m.from_staff and not m.internal))
             order by t.last_message_at desc)
      from (select * from public.support_tickets t
             where t.source = v_who ->> 'party'
               and (t.user_id = v_uid or (v_who ->> 'party' = 'shop' and (v_who ->> 'is_owner')::boolean and t.shop_id = (v_who ->> 'shop_id')::uuid))
             order by t.last_message_at desc limit 100) t), '[]'::jsonb);
end;
$$;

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
    'created_at', v_t.created_at, 'by', (select full_name from public.profiles where id = v_t.user_id), 'mine', v_t.user_id = (select auth.uid()),
    'request', case when v_r.ticket_id is not null then jsonb_build_object('kind', v_r.kind, 'label', private.request_kind_label(v_r.kind),
                 'status', v_t.request_status, 'note', v_r.note, 'decided_at', v_r.decided_at,
                 'details', case when v_r.kind = 'bank_change' then private.mask_bank(v_r.details) else v_r.details - 'profile_id' end) end,
    'messages', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'from_staff', m.from_staff, 'body', m.body, 'created_at', m.created_at,
                    'author', case when m.from_staff then 'Abiye' else (select full_name from public.profiles where id = m.author_id) end) order by m.id)
                  from public.support_ticket_messages m where m.ticket_id = v_t.id and not m.internal), '[]'::jsonb));
end;
$$;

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
  if (select count(*) from public.support_ticket_messages where ticket_id = v_t.id and not from_staff and created_at > now() - interval '1 hour') >= 20 then
    perform private.app_error('rate_limited');
  end if;
  insert into public.support_ticket_messages (ticket_id, author_id, from_staff, body) values (v_t.id, (select auth.uid()), false, v_body);
  update public.support_tickets
     set last_message_at = now(),
         status = case when status in ('waiting_customer', 'resolved') then 'open' else status end,
         resolved_at = case when status = 'resolved' then null else resolved_at end
   where id = v_t.id;
  perform private.enqueue_notification('support_reply', 'support_reply:' || v_t.id || ':' || (select max(id) from public.support_ticket_messages where ticket_id = v_t.id),
    jsonb_build_object('ticket_id', v_t.id, 'number', v_t.ticket_number, 'subject', v_t.subject, 'message', left(v_body, 1500),
      'user_id', private.member_of((select auth.uid())), 'source', v_t.source, 'customer', (select full_name from public.profiles where id = (select auth.uid())),
      'shop', (select name from public.partner_shops where id = v_t.shop_id), 'level', v_t.level));
end;
$$;

-- ------------------------------------------------------------ deciding a request inside its ticket
create or replace function public.admin_agent_ticket_check(p_ticket_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_r private.ticket_requests;
  v_t public.support_tickets;
begin
  perform private.require_permission('partners.manage');
  select * into v_t from public.support_tickets where id = p_ticket_id;
  select * into v_r from private.ticket_requests where ticket_id = p_ticket_id and kind = 'new_agent';
  if v_r.ticket_id is null or v_t.request_status <> 'pending' then perform private.app_error('not_found'); end if;
  if private.shop_team_full(v_t.shop_id) then perform private.app_error('invalid_request', 'too many agents'); end if;
  if exists (select 1 from auth.users where lower(email) = lower(v_r.details ->> 'email')) then perform private.app_error('invalid_request', 'email taken'); end if;
  return jsonb_build_object('email', lower(v_r.details ->> 'email'), 'full_name', (v_r.details ->> 'first_name') || ' ' || (v_r.details ->> 'last_name'));
end;
$$;

create or replace function public.admin_ticket_decide(p_ticket_id uuid, p_approve boolean, p_note text, p_user uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_t public.support_tickets;
  v_r private.ticket_requests;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_status text;
  v_end text;
  v_shop_name text;
  v_ref uuid;
  v_msg text;
begin
  select * into v_t from public.support_tickets where id = p_ticket_id for update;
  select * into v_r from private.ticket_requests where ticket_id = p_ticket_id for update;
  if v_t.id is null or v_r.ticket_id is null then perform private.app_error('not_found'); end if;
  perform private.require_permission(private.ticket_request_permission(v_r.kind));
  if v_t.request_status <> 'pending' then perform private.app_error('already_reviewed'); end if;
  if char_length(coalesce(v_note, '')) > 1000 then perform private.app_error('invalid_request', 'note'); end if;
  if not coalesce(p_approve, false) and char_length(coalesce(v_note, '')) < 3 then perform private.app_error('note_required'); end if;
  v_shop_name := (select name from public.partner_shops where id = v_t.shop_id);
  v_status := case when coalesce(p_approve, false) then 'approved' else 'rejected' end;

  if v_status = 'approved' and v_r.kind = 'bank_change' then
    v_ref := coalesce(v_t.shop_id, v_t.user_id);
    insert into public.payee_banks (party, ref_id, bank_name, account_holder, account_number, updated_by)
    values (v_t.source, v_ref, v_r.details ->> 'bank_name', v_r.details ->> 'account_holder', v_r.details ->> 'account_number', v_uid)
    on conflict (party, ref_id) do update set bank_name = excluded.bank_name, account_holder = excluded.account_holder,
      account_number = excluded.account_number, updated_by = v_uid, updated_at = now();
    v_end := right(regexp_replace(v_r.details ->> 'account_number', '\D', '', 'g'), 4);
    perform private.audit('payee_bank_set', case when v_t.source = 'shop' then 'partner_shop' else 'profiles' end, v_ref::text, null, null,
      jsonb_build_object('party', v_t.source, 'by', 'admin_request', 'request', v_t.ticket_number, 'bank', v_r.details ->> 'bank_name', 'account_ending', v_end,
                         'name', coalesce(v_shop_name, (select full_name from public.profiles where id = v_t.user_id))));
    if v_t.source = 'shop' then
      perform private.enqueue_customer_email('shop_bank_changed', 'shop_bank:' || v_t.shop_id || ':' || ps.profile_id || ':' || extract(epoch from clock_timestamp())::text,
                ps.profile_id, jsonb_build_object('shop', v_shop_name, 'bank', v_r.details ->> 'bank_name', 'account_ending', v_end,
                                                  'changed_by', 'the Abiye office (ticket ' || v_t.ticket_number || ')'))
        from public.partner_staff ps join public.profiles p on p.id = ps.profile_id
       where ps.shop_id = v_t.shop_id and ps.is_owner and p.is_active and p.removed_at is null;
    end if;
  elsif v_status = 'approved' and v_r.kind = 'new_agent' then
    if p_user is null or not exists (select 1 from auth.users where id = p_user and lower(email) = lower(v_r.details ->> 'email') and created_at > now() - interval '10 minutes') then
      perform private.app_error('user_not_found');
    end if;
    if exists (select 1 from public.profiles where id = p_user) then perform private.app_error('invalid_request', 'account in use'); end if;
    if private.shop_team_full(v_t.shop_id) then perform private.app_error('invalid_request', 'too many agents'); end if;
    insert into public.profiles (id, full_name, phone, role_id, created_by)
    select p_user, (v_r.details ->> 'first_name') || ' ' || (v_r.details ->> 'last_name'), v_r.details ->> 'phone', r.id, v_uid from public.admin_roles r where r.key = 'partner';
    insert into public.partner_staff (profile_id, shop_id, can_manage_products) values (p_user, v_t.shop_id, coalesce((v_r.details ->> 'can_manage_products')::boolean, false));
    perform private.audit('shop_agent_added', 'partner_shop', v_t.shop_id::text, null, null,
      jsonb_build_object('agent_user_id', private.member_of(p_user), 'name', (v_r.details ->> 'first_name') || ' ' || (v_r.details ->> 'last_name'),
                         'shop', v_shop_name, 'request', v_t.ticket_number, 'can_manage_products', coalesce((v_r.details ->> 'can_manage_products')::boolean, false)));
  elsif v_status = 'approved' and v_r.kind = 'product_access' then
    update public.partner_staff set can_manage_products = true where profile_id = (v_r.details ->> 'profile_id')::uuid and shop_id = v_t.shop_id and not is_owner;
    if not found then perform private.app_error('not_found'); end if;
    perform private.audit('shop_agent_products_given', 'partner_shop', v_t.shop_id::text, null, null,
      jsonb_build_object('agent_user_id', private.member_of((v_r.details ->> 'profile_id')::uuid), 'shop', v_shop_name, 'request', v_t.ticket_number));
  end if;

  update private.ticket_requests set decided_by = v_uid, decided_at = now(), note = v_note where ticket_id = v_t.id;
  v_msg := private.request_kind_label(v_r.kind) || ': ' || case when v_status = 'approved' then 'approved' else 'not approved' end
           || case when v_note is not null then '. ' || v_note else '.' end;
  insert into public.support_ticket_messages (ticket_id, author_id, from_staff, body) values (v_t.id, v_uid, true, v_msg);
  update public.support_tickets
     set request_status = v_status, status = 'resolved', resolved_at = now(), last_message_at = now()
   where id = v_t.id;
  perform private.audit('ticket_request_' || v_status, 'support_ticket', v_t.id::text, null, null,
    jsonb_build_object('ticket_number', v_t.ticket_number, 'kind', v_r.kind, 'source', v_t.source, 'shop', v_shop_name,
                       'requester_user_id', private.member_of(v_t.user_id)));
  perform private.enqueue_notification('partner_request', 'partner_request:' || v_t.id || ':' || v_status,
    jsonb_build_object('number', v_t.ticket_number, 'kind', private.request_kind_label(v_r.kind), 'step', v_status, 'party', v_t.source,
                       'name', (select full_name from public.profiles where id = v_t.user_id), 'user_id', private.member_of(v_t.user_id),
                       'shop', v_shop_name, 'by', (select full_name from public.profiles where id = v_uid), 'ticket_id', v_t.id));
  select * into v_t from public.support_tickets where id = v_t.id;
  perform private.ticket_notify(v_t, 'resolved', v_msg, 'decided');
  return jsonb_build_object('number', v_t.ticket_number, 'status', v_status);
end;
$$;

-- Auto-close after 48 h without an answer: the right message for couriers / shops too.
create or replace function public.close_stale_tickets()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.support_tickets;
  n integer := 0;
begin
  for r in select * from public.support_tickets
            where status = 'waiting_customer' and last_message_at < now() - interval '48 hours'
            order by last_message_at limit 200 for update skip locked loop
    insert into public.support_ticket_messages (ticket_id, author_id, from_staff, body)
    values (r.id, null, true, 'Closed automatically: no answer within 48 hours. Open a new ticket if you still need help.');
    update public.support_tickets set status = 'closed', closed_at = now(), last_message_at = now() where id = r.id;
    perform private.audit('ticket_auto_closed', 'support_ticket', r.id::text, jsonb_build_object('status', r.status), jsonb_build_object('status', 'closed'),
      jsonb_build_object('ticket_number', r.ticket_number, 'reason', 'no answer within 48 hours'));
    perform private.ticket_notify(r, 'closed', 'Closed automatically: no answer within 48 hours.', 'autoclose');
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- ------------------------------------------------------------ 0113 requests → tickets
do $$
declare
  q record;
  v_t public.support_tickets;
  v_kind text;
  v_details text;
begin
  if to_regclass('private.partner_requests') is null then return; end if;
  for q in select * from private.partner_requests order by created_at loop
    v_kind := case when q.kind = 'other' then null else q.kind end;
    v_details := coalesce(nullif(q.message, ''), private.request_kind_label(q.kind));
    if char_length(v_details) < 10 then v_details := private.request_kind_label(q.kind) || ': ' || v_details; end if;
    insert into public.support_tickets (user_id, category, subject, details, source, shop_id, status, created_at, last_message_at, resolved_at,
                                        request_kind, request_status)
    values (q.requested_by, case q.kind when 'bank_change' then 'bank' when 'other' then 'other' else 'team' end,
            left(private.request_kind_label(q.kind) || ' (was RQ-' || q.number || ')', 120), left(v_details, 3000), q.party, q.shop_id,
            case when q.status = 'open' then 'open' else 'resolved' end, q.created_at, coalesce(q.decided_at, q.created_at), q.decided_at,
            v_kind, case when v_kind is null then null when q.status = 'open' then 'pending' when q.status = 'approved' then 'approved' else 'rejected' end)
    returning * into v_t;
    if v_kind is not null then
      insert into private.ticket_requests (ticket_id, kind, details, decided_by, decided_at, note)
      values (v_t.id, v_kind, q.details, q.decided_by, q.decided_at, q.decision_note);
    end if;
    if q.decision_note is not null then
      insert into public.support_ticket_messages (ticket_id, author_id, from_staff, body, created_at)
      values (v_t.id, q.decided_by, true, q.decision_note, coalesce(q.decided_at, now()));
    end if;
  end loop;
end;
$$;

drop function if exists public.partner_request_create(text, jsonb, text);
drop function if exists public.my_partner_requests();
drop function if exists public.admin_partner_requests(boolean);
drop function if exists public.admin_agent_request_check(uuid);
drop function if exists public.admin_partner_request_decide(uuid, boolean, text, uuid);
drop function if exists private.request_public_details(text, jsonb);
drop function if exists private.request_permission(text, text);
drop table if exists private.partner_requests;
drop sequence if exists private.partner_request_seq;

-- Team list: "product rights waiting" now comes from tickets.
create or replace function public.merchant_team()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_shop uuid := private.shop_owner_required();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', p.id, 'member_id', private.member_of(p.id), 'full_name', p.full_name, 'email', u.email, 'phone', p.phone,
             'is_owner', ps.is_owner, 'is_active', p.is_active, 'last_sign_in_at', u.last_sign_in_at, 'created_at', ps.created_at,
             'is_me', p.id = (select auth.uid()), 'can_manage_products', ps.is_owner or ps.can_manage_products,
             'product_request_open', exists (select 1 from private.ticket_requests r join public.support_tickets t on t.id = r.ticket_id
                                              where r.kind = 'product_access' and t.request_status = 'pending' and r.details ->> 'profile_id' = p.id::text))
             order by ps.is_owner desc, p.is_active desc, p.full_name)
      from public.partner_staff ps join public.profiles p on p.id = ps.profile_id join auth.users u on u.id = p.id
     where ps.shop_id = v_shop and p.removed_at is null), '[]'::jsonb);
end;
$$;

-- Telegram: moving a ticket between levels → security & admin group; courier / shop decisions stay there too.
CREATE OR REPLACE FUNCTION private.telegram_group(p_event text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select case
    when p_event in ('security_event', 'security_alert', 'admin_action', 'security_test', 'promotion_alert', 'account_pending', 'delivery_pin_alert', 'document_expiry', 'internal_ticket', 'partner_request', 'ticket_level') then 'security'
    when p_event in ('low_stock', 'out_of_stock', 'stock_test') then 'stock'
    when p_event in ('receipt_record', 'receipts_test', 'excel_export') then 'receipts'
    when p_event in ('printing_document', 'printing_test') then 'printing'
    when p_event in ('delivery_update', 'delivery_test') then 'delivery'
    when p_event in ('support_ticket', 'support_reply', 'support_rating', 'support_test') then 'support'
    when p_event in ('shop_order_paid', 'shop_telegram_test', 'shop_telegram_linked', 'shop_telegram_group_removed') then 'shops'
    else 'orders'
  end
$function$;

-- ------------------------------------------------------------ grants
revoke all on function public.admin_update_ticket(uuid, text, uuid, boolean, text, boolean) from public, anon;
revoke all on function public.admin_ticket_move(uuid, integer, text) from public, anon;
revoke all on function public.admin_ticket_queue(integer, text, text) from public, anon;
revoke all on function public.admin_ticket_counts() from public, anon;
revoke all on function public.admin_ticket(uuid) from public, anon;
revoke all on function public.partner_ticket_create(text, text, text, text, jsonb) from public, anon;
revoke all on function public.partner_tickets() from public, anon;
revoke all on function public.partner_ticket(uuid) from public, anon;
revoke all on function public.partner_ticket_reply(uuid, text) from public, anon;
revoke all on function public.admin_agent_ticket_check(uuid) from public, anon;
revoke all on function public.admin_ticket_decide(uuid, boolean, text, uuid) from public, anon;
revoke all on function public.close_stale_tickets() from public, anon;
revoke all on function public.merchant_team() from public, anon;
revoke all on function private.ticket_request_permission(text) from public;
grant execute on function public.admin_update_ticket(uuid, text, uuid, boolean, text, boolean) to authenticated;
grant execute on function public.admin_ticket_move(uuid, integer, text) to authenticated;
grant execute on function public.admin_ticket_queue(integer, text, text) to authenticated;
grant execute on function public.admin_ticket_counts() to authenticated;
grant execute on function public.admin_ticket(uuid) to authenticated;
grant execute on function public.partner_ticket_create(text, text, text, text, jsonb) to authenticated;
grant execute on function public.partner_tickets() to authenticated;
grant execute on function public.partner_ticket(uuid) to authenticated;
grant execute on function public.partner_ticket_reply(uuid, text) to authenticated;
grant execute on function public.admin_agent_ticket_check(uuid) to authenticated;
grant execute on function public.admin_ticket_decide(uuid, boolean, text, uuid) to authenticated;
grant execute on function public.merchant_team() to authenticated;
grant execute on function public.close_stale_tickets() to authenticated, service_role;
