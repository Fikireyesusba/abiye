-- =============================================================================
-- 0119 TICKET PRIORITY, REMINDERS / 72 h CLOSE, RED ICON ONLY, COURIER NOTIFICATIONS CLEANUP
--   * Answers on tickets: no courier notification and no email any more (customers, couriers, shops) — they see a
--     red icon on their ticket section (unread answers). Customers get read marks too.
--   * Waiting for the requester: a reminder in the chat after 24 h and 48 h ("do you still need help?"), closed
--     automatically after 72 h without an answer. Runs from the cron, the queue pages and staff activity
--     (at most every 10 minutes).
--   * Priority P1–P4 for every support ticket and internal ticket: the requester says how bad it is
--     (critical = cannot access / use, high = serious, other = something else, info = a question) and a rules table
--     per topic (Super Admin can edit) turns that into P1–P4. Staff can change it. Queues and assignment go by
--     priority first.
--   * Couriers can delete notifications one by one or all at once.
--   * Internal tickets → Engineering get an "Escalation" template.
-- =============================================================================

-- ------------------------------------------------------------ read marks for customers too
alter table private.ticket_reads drop constraint if exists ticket_reads_profile_id_fkey;
alter table private.ticket_reads add constraint ticket_reads_profile_id_fkey foreign key (profile_id) references auth.users(id) on delete cascade;

-- ------------------------------------------------------------ no notification / email for answers
create or replace function private.ticket_notify(p_t public.support_tickets, p_status text, p_message text, p_dedupe text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Answers and status changes are shown in the ticket itself (red icon = unread); nothing is sent.
  return;
end;
$$;
revoke all on function private.ticket_notify(public.support_tickets, text, text, text) from public;
delete from public.courier_notifications where ticket_id is not null;

-- ------------------------------------------------------------ couriers: delete notifications
create or replace function public.courier_delete_notification(p_id bigint)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.courier_notifications where id = p_id and courier_id = (select auth.uid())
$$;
create or replace function public.courier_clear_notifications()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  delete from public.courier_notifications where courier_id = (select auth.uid());
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function public.courier_delete_notification(bigint) from public, anon;
revoke all on function public.courier_clear_notifications() from public, anon;
grant execute on function public.courier_delete_notification(bigint) to authenticated;
grant execute on function public.courier_clear_notifications() to authenticated;

-- ------------------------------------------------------------ customers: unread answers (red icon) + read marks
create or replace function public.customer_ticket_unread()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'total', coalesce(sum(u.n), 0),
    'tickets', coalesce(jsonb_object_agg(u.id, u.n) filter (where u.n > 0), '{}'::jsonb))
    from (select t.id, private.ticket_unread(t.id, (select auth.uid())) as n
            from public.support_tickets t
           where t.user_id = (select auth.uid()) and t.source = 'customer' and t.status <> 'closed') u
$$;
create or replace function public.customer_ticket_seen(p_ticket_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.support_tickets where id = p_ticket_id and user_id = (select auth.uid())) then
    perform private.ticket_mark_read(p_ticket_id, (select auth.uid()));
  end if;
end;
$$;
revoke all on function public.customer_ticket_unread() from public, anon;
revoke all on function public.customer_ticket_seen(uuid) from public, anon;
grant execute on function public.customer_ticket_unread() to authenticated;
grant execute on function public.customer_ticket_seen(uuid) to authenticated;

-- ------------------------------------------------------------ priority rules
create table if not exists private.ticket_priority_rules (
  scope      text not null check (scope in ('support', 'internal')),
  category   text not null check (category ~ '^[a-z_]{2,30}$'),
  impact     text not null check (impact in ('critical', 'high', 'other', 'info')),
  priority   smallint not null check (priority between 1 and 4),
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (scope, category, impact)
);
revoke all on private.ticket_priority_rules from public, anon, authenticated;

-- Defaults: critical (cannot access / use) P1, high P2, something else P3, information P4.
-- Money topics (payment, wallet, bank, earnings, refund) are never below P2 unless it is only a question.
insert into private.ticket_priority_rules (scope, category, impact, priority)
select s.scope, c.cat, i.impact,
       case i.impact when 'critical' then 1 when 'high' then 2
                     when 'other' then case when c.cat in ('payment', 'wallet', 'bank', 'earnings', 'refund') then 2 else 3 end
                     else 4 end
  from (values ('support'), ('internal')) s(scope)
  join lateral (select unnest(case when s.scope = 'support'
                  then array['order', 'payment', 'delivery', 'printing', 'wallet', 'account', 'product', 'app', 'other', 'bank', 'team', 'earnings']
                  else array['bug', 'feature', 'device', 'account', 'data', 'permission', 'purchase', 'discount', 'refund', 'leave', 'expense', 'other'] end) as cat) c on true
  cross join (values ('critical'), ('high'), ('other'), ('info')) i(impact)
on conflict do nothing;

create or replace function private.ticket_priority(p_scope text, p_category text, p_impact text)
returns smallint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select r.priority from private.ticket_priority_rules r where r.scope = p_scope and r.category = p_category and r.impact = p_impact),
    case coalesce(p_impact, 'other') when 'critical' then 1 when 'high' then 2 when 'info' then 4 else 3 end)::smallint
$$;
revoke all on function private.ticket_priority(text, text, text) from public;

-- ------------------------------------------------------------ support tickets: impact + priority
alter table public.support_tickets
  add column if not exists impact text not null default 'other' check (impact in ('critical', 'high', 'other', 'info')),
  add column if not exists priority smallint not null default 3 check (priority between 1 and 4),
  add column if not exists priority_set_by uuid references auth.users(id) on delete set null,
  add column if not exists waiting_since timestamptz,
  add column if not exists reminders_sent smallint not null default 0;
update public.support_tickets set impact = 'high' where request_kind = 'bank_change' and impact = 'other' and priority_set_by is null;
update public.support_tickets set priority = private.ticket_priority('support', category, impact) where priority_set_by is null;
update public.support_tickets set waiting_since = last_message_at where status = 'waiting_customer' and waiting_since is null;
create index if not exists support_tickets_queue_priority_idx on public.support_tickets (level, priority, created_at) where status in ('open', 'in_progress');

create or replace function private.support_ticket_defaults()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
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
revoke all on function private.support_ticket_defaults() from public;
drop trigger if exists support_tickets_defaults on public.support_tickets;
create trigger support_tickets_defaults before insert or update of status on public.support_tickets
  for each row execute function private.support_ticket_defaults();

-- A new staff answer while waiting restarts the 72 h clock.
create or replace function private.support_message_waiting_reset()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.from_staff and not new.internal and new.author_id is not null then
    update public.support_tickets set waiting_since = now(), reminders_sent = 0
     where id = new.ticket_id and status = 'waiting_customer' and waiting_since is distinct from now();
  end if;
  return null;
end;
$$;
revoke all on function private.support_message_waiting_reset() from public;
drop trigger if exists support_ticket_messages_waiting_reset on public.support_ticket_messages;
create trigger support_ticket_messages_waiting_reset after insert on public.support_ticket_messages
  for each row execute function private.support_message_waiting_reset();

-- The requester says how bad it is, right after opening the ticket (once, within 15 minutes).
create or replace function public.ticket_set_impact(p_ticket_id uuid, p_impact text)
returns smallint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_t public.support_tickets;
begin
  if p_impact not in ('critical', 'high', 'other', 'info') then perform private.app_error('invalid_request', 'impact'); end if;
  select * into v_t from public.support_tickets where id = p_ticket_id for update;
  if v_t.id is null or v_t.user_id is distinct from (select auth.uid()) then perform private.app_error('not_found'); end if;
  if v_t.priority_set_by is not null or v_t.created_at < now() - interval '15 minutes' then return v_t.priority; end if;
  update public.support_tickets set impact = p_impact, priority = private.ticket_priority('support', v_t.category, p_impact)
   where id = v_t.id returning priority into v_t.priority;
  return v_t.priority;
end;
$$;
revoke all on function public.ticket_set_impact(uuid, text) from public, anon;
grant execute on function public.ticket_set_impact(uuid, text) to authenticated;

-- Staff change the priority (people who may work the ticket's level).
create or replace function public.admin_ticket_set_priority(p_ticket_id uuid, p_priority integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_t public.support_tickets;
begin
  if p_priority is null or p_priority not between 1 and 4 then perform private.app_error('invalid_request', 'priority'); end if;
  select * into v_t from public.support_tickets where id = p_ticket_id for update;
  if not found then perform private.app_error('not_found'); end if;
  if not private.ticket_writable(v_t.level) then perform private.app_error('forbidden', 'level'); end if;
  if v_t.priority = p_priority then return; end if;
  update public.support_tickets set priority = p_priority, priority_set_by = (select auth.uid()) where id = v_t.id;
  insert into public.support_ticket_messages (ticket_id, author_id, from_staff, internal, body)
  values (v_t.id, (select auth.uid()), true, true, 'Priority changed: P' || v_t.priority || ' → P' || p_priority);
  perform private.audit('ticket_priority_changed', 'support_ticket', v_t.id::text, jsonb_build_object('priority', v_t.priority),
    jsonb_build_object('priority', p_priority), jsonb_build_object('ticket_number', v_t.ticket_number));
end;
$$;
revoke all on function public.admin_ticket_set_priority(uuid, integer) from public, anon;
grant execute on function public.admin_ticket_set_priority(uuid, integer) to authenticated;

-- ------------------------------------------------------------ internal tickets: priority by rules
-- Stored values stay urgent / high / normal / low (= P1 / P2 / P3 / P4); the request form's choice is the impact.
alter table public.internal_tickets add column if not exists impact text check (impact in ('critical', 'high', 'other', 'info'));
alter table public.internal_tickets add column if not exists priority_set_by uuid references public.profiles(id) on delete set null;
create or replace function private.internal_priority_text(p smallint)
returns text
language sql
immutable
set search_path = ''
as $$ select case p when 1 then 'urgent' when 2 then 'high' when 4 then 'low' else 'normal' end $$;
revoke all on function private.internal_priority_text(smallint) from public;

create or replace function private.internal_ticket_priority()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.impact := coalesce(new.impact, case new.priority when 'urgent' then 'critical' when 'high' then 'high' when 'low' then 'info' else 'other' end);
  new.priority := private.internal_priority_text(private.ticket_priority('internal', new.category, new.impact));
  return new;
end;
$$;
revoke all on function private.internal_ticket_priority() from public;
drop trigger if exists internal_tickets_priority on public.internal_tickets;
create trigger internal_tickets_priority before insert on public.internal_tickets
  for each row execute function private.internal_ticket_priority();

create or replace function public.admin_internal_ticket_set_priority(p_ticket_id uuid, p_priority integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.internal_tickets;
  v_new text;
begin
  if p_priority is null or p_priority not between 1 and 4 then perform private.app_error('invalid_request', 'priority'); end if;
  select * into v from public.internal_tickets where id = p_ticket_id for update;
  if not found then perform private.app_error('not_found'); end if;
  if not private.can_see_internal_ticket(v) then perform private.app_error('not_found'); end if;
  -- Engineering sets it on engineering tickets; Super Admin (who decides access / approval tickets) on all.
  if not (coalesce(private.current_role_key(), '') = 'super_admin'
          or (v.kind = 'engineering' and private.has_permission('internal_tickets.engineering'))) then
    perform private.app_error('forbidden');
  end if;
  v_new := private.internal_priority_text(p_priority::smallint);
  if v.priority = v_new then return; end if;
  update public.internal_tickets set priority = v_new, priority_set_by = (select auth.uid()), last_activity_at = now(), last_activity_by = (select auth.uid())
   where id = v.id;
  perform private.audit('internal_ticket_priority_changed', 'internal_ticket', v.id::text, jsonb_build_object('priority', v.priority),
    jsonb_build_object('priority', v_new), jsonb_build_object('number', v.number));
end;
$$;
revoke all on function public.admin_internal_ticket_set_priority(uuid, integer) from public, anon;
grant execute on function public.admin_internal_ticket_set_priority(uuid, integer) to authenticated;

-- ------------------------------------------------------------ editing the rules (queue.manage)
create or replace function public.admin_priority_rules()
returns table (scope text, category text, impact text, priority smallint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_permission('queue.manage');
  return query select r.scope, r.category, r.impact, r.priority from private.ticket_priority_rules r order by r.scope, r.category, r.impact;
end;
$$;
create or replace function public.admin_set_priority_rule(p_scope text, p_category text, p_impact text, p_priority integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old smallint;
begin
  perform private.require_permission('queue.manage');
  if p_priority is null or p_priority not between 1 and 4 then perform private.app_error('invalid_request', 'priority'); end if;
  select priority into v_old from private.ticket_priority_rules where scope = p_scope and category = p_category and impact = p_impact for update;
  if not found then perform private.app_error('not_found'); end if;
  update private.ticket_priority_rules set priority = p_priority, updated_by = (select auth.uid()), updated_at = now()
   where scope = p_scope and category = p_category and impact = p_impact;
  perform private.audit('priority_rule_changed', 'settings', p_scope || ':' || p_category || ':' || p_impact,
    jsonb_build_object('priority', v_old), jsonb_build_object('priority', p_priority), null);
end;
$$;
revoke all on function public.admin_priority_rules() from public, anon;
revoke all on function public.admin_set_priority_rule(text, text, text, integer) from public, anon;
grant execute on function public.admin_priority_rules() to authenticated;
grant execute on function public.admin_set_priority_rule(text, text, text, integer) to authenticated;

-- Couriers / shops see the priority on their tickets.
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
             'unread', private.ticket_unread(t.id, v_uid), 'priority', t.priority)
             order by t.last_message_at desc)
      from (select * from public.support_tickets t
             where t.source = v_who ->> 'party'
               and (t.user_id = v_uid or (v_who ->> 'party' = 'shop' and (v_who ->> 'is_owner')::boolean and t.shop_id = (v_who ->> 'shop_id')::uuid))
             order by t.last_message_at desc limit 100) t), '[]'::jsonb);
end;
$$;
revoke all on function public.partner_tickets() from public, anon;
grant execute on function public.partner_tickets() to authenticated;

-- ------------------------------------------------------------ queues + assignment by priority
drop function if exists public.admin_ticket_queue(integer, text, text);
create function public.admin_ticket_queue(p_level integer, p_state text default 'active', p_search text default null)
returns table (
  id uuid, ticket_number text, source text, shop text, requester text, member_id text, category text, subject text, status text,
  request_kind text, request_status text, assigned_name text, created_at timestamptz, last_message_at timestamptz, level_changed_at timestamptz,
  waiting_on_us boolean, priority smallint, impact text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_q text := nullif(btrim(coalesce(p_search, '')), '');
  v_state text := coalesce(p_state, 'active');
begin
  if p_level is null or p_level not between 1 and 3 or not private.ticket_readable(p_level::smallint) then perform private.app_error('forbidden'); end if;
  return query
    select t.id, t.ticket_number, t.source, s.name, coalesce(c.full_name, p.full_name), private.member_of(t.user_id), t.category, t.subject, t.status,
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
            or private.member_of(t.user_id) = v_q or coalesce(c.full_name, p.full_name) ilike '%' || v_q || '%')
     order by case when t.status in ('open', 'in_progress') then 0 else 1 end, t.priority,
              case t.status when 'open' then 0 when 'in_progress' then 1 when 'waiting_customer' then 2 else 3 end, t.created_at
     limit 500;
end;
$$;
revoke all on function public.admin_ticket_queue(integer, text, text) from public, anon;
grant execute on function public.admin_ticket_queue(integer, text, text) to authenticated;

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
  for v_level in 1..3 loop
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
revoke all on function private.assign_waiting_tickets() from public;

-- ------------------------------------------------------------ reminders after 24 h / 48 h, closed after 72 h
create table if not exists private.job_marks (
  name   text primary key,
  ran_at timestamptz not null
);
revoke all on private.job_marks from public, anon, authenticated;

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
  insert into private.job_marks (name, ran_at) values ('close_stale_tickets', now())
  on conflict (name) do update set ran_at = excluded.ran_at;
  return n;
end;
$$;
revoke all on function public.close_stale_tickets() from public, anon;
grant execute on function public.close_stale_tickets() to authenticated, service_role;

-- Staff activity also runs the reminders (at most every 10 minutes), so they are on time without a frequent cron.
create or replace function public.staff_heartbeat()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then return; end if;
  if not private.screen_locked() then
    update public.profiles set last_active_at = now()
     where id = (select auth.uid()) and is_active and removed_at is null;
  end if;
  perform private.expire_idle_duty();
  if exists (select 1 from private.ticket_agents where available) then perform private.assign_waiting_tickets(); end if;
  if not exists (select 1 from private.job_marks where name = 'close_stale_tickets' and ran_at > now() - interval '10 minutes') then
    perform public.close_stale_tickets();
  end if;
end;
$$;
revoke all on function public.staff_heartbeat() from public, anon;
grant execute on function public.staff_heartbeat() to authenticated;

-- ------------------------------------------------------------ escalation template for Engineering
insert into public.internal_ticket_templates (kind, name, category, labels, body_hint, sort_order)
select 'engineering', 'Escalation from support', 'bug',
       '["Ticket / order number", "Affected service", "Troubleshooting already done", "What is expected from Engineering (why escalate)"]'::jsonb,
       'What the customer / courier / shop sees, since when, and how many people are affected.', 50
 where not exists (select 1 from public.internal_ticket_templates where kind = 'engineering' and name = 'Escalation from support');
