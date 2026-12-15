-- 0121: HR and Finance queues, identity details and documents, automatic HR tickets for expiring documents (requested 2026-12-15).
--   * Two more ticket queues: 4 = HR (queue.hr), 5 = Finance (queue.finance). Only their own members (and people with that
--     permission) see them; support.view does not. Tickets move between any queues with a note.
--   * Identity (HR details) for every staff member, courier and shop user (owner or agent): Fayda and / or passport
--     number with expiry dates, date of birth, nationality. At least one ID number is needed to save.
--   * Shops: business licence (number, issue and expiry dates), TIN, trade name and the owner's personal details and ID.
--     Shop documents (business licence, TIN certificate, trade registration, owner ID…) in the private documents bucket.
--   * Every expiring (within 30 days) or expired document / ID / licence opens one automatic HR ticket per item and date,
--     saying what expires for whom. When the date is updated (or the item removed) the ticket resolves itself.
--   * Customers: an optional ID section (Fayda / passport) behind a switch in Manage services — switched OFF.
-- Needs 0120.

-- ------------------------------------------------------------ permissions
insert into public.admin_permissions (key, description) values
  ('queue.hr', 'Work the HR ticket queue (identity documents and staff matters)'),
  ('queue.finance', 'Work the Finance ticket queue')
on conflict (key) do nothing;
insert into public.role_permissions (role_id, permission_key)
select r.id, k from public.admin_roles r cross join (values ('queue.hr'), ('queue.finance')) x(k) where r.key = 'super_admin'
on conflict do nothing;
insert into public.role_permissions (role_id, permission_key)
select distinct rp.role_id, 'queue.finance' from public.role_permissions rp where rp.permission_key = 'finance.payouts'
on conflict do nothing;

-- ------------------------------------------------------------ queue names / permissions
create or replace function private.queue_name(p_level integer)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_level when 1 then 'L1' when 2 then 'L2' when 3 then 'L3' when 4 then 'HR' when 5 then 'Finance' else 'L' || p_level end
$$;
revoke all on function private.queue_name(integer) from public;

create or replace function private.queue_permission(p_level integer)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_level when 1 then 'queue.level_one' when 2 then 'queue.level_two' when 3 then 'queue.level_three'
                      when 4 then 'queue.hr' when 5 then 'queue.finance' end
$$;
revoke all on function private.queue_permission(integer) from public;

-- ------------------------------------------------------------ tickets: levels 4 / 5, automatic (system) tickets
alter table public.support_tickets drop constraint if exists support_tickets_level_check;
alter table public.support_tickets add constraint support_tickets_level_check check (level between 1 and 5);
alter table private.ticket_queue_members drop constraint if exists ticket_queue_members_level_check;
alter table private.ticket_queue_members add constraint ticket_queue_members_level_check check (level between 1 and 5);

alter table public.support_tickets alter column user_id drop not null;
alter table public.support_tickets
  add column if not exists about_profile uuid references public.profiles(id) on delete set null,
  add column if not exists about_shop uuid references public.partner_shops(id) on delete set null;
alter table public.support_tickets drop constraint if exists support_tickets_source_check;
alter table public.support_tickets add constraint support_tickets_source_check check (source in ('customer', 'courier', 'shop', 'system'));
alter table public.support_tickets drop constraint if exists support_tickets_system_check;
alter table public.support_tickets add constraint support_tickets_system_check check ((source = 'system') = (user_id is null));
alter table public.support_tickets drop constraint if exists support_tickets_category_check;
alter table public.support_tickets add constraint support_tickets_category_check check (
  category in ('order', 'payment', 'delivery', 'printing', 'wallet', 'account', 'product', 'app', 'other', 'bank', 'team', 'earnings', 'documents'));

create or replace function private.ticket_readable(p_level smallint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_level between 1 and 3 then
      private.has_permission('support.view') or private.has_permission('queue.level_one')
      or (p_level >= 2 and private.has_permission('queue.level_two')) or private.has_permission('queue.level_three')
    when p_level = 4 then private.has_permission('queue.hr')
    when p_level = 5 then private.has_permission('queue.finance')
    else false end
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
    when 4 then private.has_permission('queue.hr')
    when 5 then private.has_permission('queue.finance')
    else false end
$$;

create or replace function private.profile_ticket_writable(p_profile uuid, p_level smallint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case p_level
    when 1 then private.profile_has_permission(p_profile, 'support.manage') or private.profile_has_permission(p_profile, 'queue.level_one')
    when 2 then private.profile_has_permission(p_profile, 'queue.level_two')
    when 3 then private.profile_has_permission(p_profile, 'queue.level_three')
    when 4 then private.profile_has_permission(p_profile, 'queue.hr')
    when 5 then private.profile_has_permission(p_profile, 'queue.finance')
    else false end
$$;

create or replace function public.admin_ticket_counts()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_object_agg('l' || l, case when private.ticket_readable(l::smallint)
           then (select count(*) from public.support_tickets where level = l and status in ('open', 'in_progress')) end)
    from generate_series(1, 5) l
$$;

-- Automatic tickets: nobody to answer — staff messages stay internal notes and the ticket never waits for a requester.
create or replace function private.support_ticket_defaults()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.source = 'system' and new.status = 'waiting_customer' then new.status := 'in_progress'; end if;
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

create or replace function private.system_ticket_message()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.from_staff and exists (select 1 from public.support_tickets t where t.id = new.ticket_id and t.source = 'system') then
    new.internal := true;
  end if;
  return new;
end;
$$;
revoke all on function private.system_ticket_message() from public;
drop trigger if exists support_ticket_messages_system on public.support_ticket_messages;
create trigger support_ticket_messages_system before insert on public.support_ticket_messages
  for each row execute function private.system_ticket_message();

-- Move a ticket to any other queue (L1 / L2 / L3 / HR / Finance) with a note.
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
  if p_level is null or p_level not between 1 and 5 or p_level = v_t.level then perform private.app_error('invalid_request', 'level'); end if;
  if v_t.status = 'closed' then perform private.app_error('invalid_transition', 'closed'); end if;
  if char_length(v_note) < 3 then perform private.app_error('note_required'); end if;
  if char_length(v_note) > 1000 then perform private.app_error('invalid_request', 'note'); end if;
  insert into public.support_ticket_messages (ticket_id, author_id, from_staff, internal, body)
  values (v_t.id, (select auth.uid()), true, true, 'Moved from ' || private.queue_name(v_t.level) || ' to ' || private.queue_name(p_level) || ': ' || v_note);
  update public.support_tickets
     set level = p_level, level_changed_at = now(), assigned_to = null,
         status = case when status in ('resolved', 'waiting_customer') then 'open' else status end, resolved_at = null
   where id = v_t.id;
  perform private.audit(case when p_level > 3 or v_t.level > 3 then 'ticket_moved' when p_level > v_t.level then 'ticket_escalated' else 'ticket_moved_down' end,
    'support_ticket', v_t.id::text,
    jsonb_build_object('level', v_t.level, 'queue', private.queue_name(v_t.level)), jsonb_build_object('level', p_level, 'queue', private.queue_name(p_level)),
    jsonb_build_object('ticket_number', v_t.ticket_number, 'note', left(v_note, 300)));
  perform private.enqueue_notification('ticket_level', 'ticket_level:' || v_t.id || ':' || extract(epoch from clock_timestamp())::text,
    jsonb_build_object('ticket_id', v_t.id, 'number', v_t.ticket_number, 'subject', v_t.subject, 'from_level', v_t.level, 'to_level', p_level,
                       'from_queue', private.queue_name(v_t.level), 'to_queue', private.queue_name(p_level),
                       'note', left(v_note, 1000), 'source', v_t.source, 'by', private.actor_name((select auth.uid())),
                       'user_id', private.member_of(v_t.user_id)));
end;
$$;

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
  for v_level in 1..5 loop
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

-- Who / which shop an automatic ticket is about (for the ticket page).
create or replace function private.ticket_about(p_t public.support_tickets)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when p_t.about_profile is not null or p_t.about_shop is not null then jsonb_strip_nulls(jsonb_build_object(
    'profile_id', p_t.about_profile,
    'name', (select full_name from public.profiles where id = p_t.about_profile),
    'member_id', private.member_of(p_t.about_profile),
    'role', (select r.key from public.profiles p join public.admin_roles r on r.id = p.role_id where p.id = p_t.about_profile),
    'shop_id', p_t.about_shop,
    'shop', (select name from public.partner_shops where id = p_t.about_shop))) end
$$;
revoke all on function private.ticket_about(public.support_tickets) from public;

-- Small, exact edits of longer functions (re-runnable: an edit already made is skipped; a changed function stops the file).
do $$
declare
  r record;
  v_def text;
begin
  for r in select * from (values
    ('public.admin_ticket_queue(integer, text, text)', 'p_level not between 1 and 3', 'p_level not between 1 and 5'),
    ('public.admin_queue_member_set(uuid, integer, boolean)', 'p_level not between 1 and 3', 'p_level not between 1 and 5'),
    ('public.admin_queue_members()', 'generate_series(1, 3)', 'generate_series(1, 5)'),
    ('public.admin_queue_members()', 'or private.profile_ticket_writable(p.id, 3::smallint))',
       'or private.profile_ticket_writable(p.id, 3::smallint) or private.profile_ticket_writable(p.id, 4::smallint) or private.profile_ticket_writable(p.id, 5::smallint))'),
    ('public.admin_ticket(uuid)', 'case v_t.level when 1 then ''queue.level_one'' when 2 then ''queue.level_two'' else ''queue.level_three'' end',
       'private.queue_permission(v_t.level)'),
    ('public.admin_ticket(uuid)', '''assigned_name'', private.actor_name(v_t.assigned_to),',
       '''about'', private.ticket_about(v_t), ''assigned_name'', private.actor_name(v_t.assigned_to),')
  ) as t(fn, old_text, new_text)
  loop
    v_def := pg_get_functiondef(r.fn::regprocedure);
    if position(r.new_text in v_def) > 0 then continue; end if;
    if position(r.old_text in v_def) = 0 then raise exception '0121: text not found in %: %', r.fn, r.old_text; end if;
    execute replace(v_def, r.old_text, r.new_text);
  end loop;
end;
$$;

-- ------------------------------------------------------------ identity (HR details) of staff, couriers and shop users
alter table public.staff_hr
  add column if not exists fayda_expiry date,
  add column if not exists passport_expiry date,
  add column if not exists date_of_birth date check (date_of_birth between '1900-01-01' and '2100-01-01'),
  add column if not exists nationality text check (char_length(nationality) <= 60);

create or replace function public.admin_save_staff_hr(p_profile uuid, p jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_fayda text := nullif(btrim(coalesce(p ->> 'fayda_number', '')), '');
  v_passport text := nullif(upper(btrim(coalesce(p ->> 'passport_number', ''))), '');
begin
  perform private.require_user_permission(p_profile, 'staff.manage');
  if not exists (select 1 from public.profiles where id = p_profile) then perform private.app_error('not_found'); end if;
  if v_fayda is null and v_passport is null then perform private.app_error('id_number_required'); end if;
  insert into public.staff_hr (profile_id, address, city, emergency_name, emergency_phone, fayda_number, fayda_expiry, passport_number, passport_expiry,
                               date_of_birth, nationality, job_title, start_date, notes, updated_at, updated_by)
  values (p_profile, nullif(btrim(p ->> 'address'), ''), nullif(btrim(p ->> 'city'), ''), nullif(btrim(p ->> 'emergency_name'), ''),
          nullif(p ->> 'emergency_phone', ''), v_fayda, case when v_fayda is not null then nullif(p ->> 'fayda_expiry', '')::date end,
          v_passport, case when v_passport is not null then nullif(p ->> 'passport_expiry', '')::date end,
          nullif(p ->> 'date_of_birth', '')::date, nullif(btrim(coalesce(p ->> 'nationality', '')), ''),
          nullif(btrim(p ->> 'job_title'), ''), nullif(p ->> 'start_date', '')::date, nullif(btrim(p ->> 'notes'), ''), now(), auth.uid())
  on conflict (profile_id) do update set
    address = excluded.address, city = excluded.city, emergency_name = excluded.emergency_name, emergency_phone = excluded.emergency_phone,
    fayda_number = excluded.fayda_number, fayda_expiry = excluded.fayda_expiry, passport_number = excluded.passport_number,
    passport_expiry = excluded.passport_expiry, date_of_birth = excluded.date_of_birth, nationality = excluded.nationality,
    job_title = excluded.job_title, start_date = excluded.start_date, notes = excluded.notes, updated_at = now(), updated_by = auth.uid();
  -- Logged without the values (ID numbers stay out of the Activity log and Telegram).
  perform private.audit('staff_hr_updated', 'staff_hr', p_profile::text, null, null, jsonb_build_object('user_id', private.member_of(p_profile)));
end;
$$;

-- ------------------------------------------------------------ shops: business licence + owner's details
create table if not exists public.shop_legal (
  shop_id                 uuid primary key references public.partner_shops(id) on delete cascade,
  trade_name              text check (char_length(trade_name) <= 120),
  business_licence_number text check (char_length(business_licence_number) <= 40),
  licence_issued_on       date,
  licence_expiry          date,
  tin_number              text check (tin_number ~ '^[0-9]{6,15}$'),
  owner_full_name         text check (char_length(owner_full_name) <= 120),
  owner_phone             text check (owner_phone ~ '^\+251[79][0-9]{8}$'),
  owner_id_type           text check (owner_id_type in ('fayda', 'passport')),
  owner_id_number         text check (owner_id_number ~ '^[A-Z0-9]{6,16}$'),
  owner_id_expiry         date,
  owner_date_of_birth     date check (owner_date_of_birth between '1900-01-01' and '2100-01-01'),
  owner_address           text check (char_length(owner_address) <= 300),
  notes                   text check (char_length(notes) <= 1000),
  updated_at              timestamptz not null default now(),
  updated_by              uuid references auth.users(id) on delete set null,
  check ((owner_id_type is null) = (owner_id_number is null))
);
alter table public.shop_legal enable row level security;
revoke all on public.shop_legal from anon, authenticated;
grant select on public.shop_legal to authenticated;
drop policy if exists shop_legal_read on public.shop_legal;
create policy shop_legal_read on public.shop_legal for select to authenticated
  using ((select private.has_permission('partners.manage')) or (select private.has_permission('documents.manage')));

create or replace function public.admin_save_shop_legal(p_shop uuid, p jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_type text := nullif(p ->> 'owner_id_type', '');
  v_number text := nullif(upper(btrim(coalesce(p ->> 'owner_id_number', ''))), '');
begin
  perform private.require_permission('partners.manage');
  if not exists (select 1 from public.partner_shops where id = p_shop) then perform private.app_error('not_found'); end if;
  if v_number is not null and v_type is null then perform private.app_error('invalid_request', 'id type'); end if;
  if v_number is null then v_type := null; end if;
  if (v_type = 'fayda' and v_number !~ '^[0-9]{12,16}$') or (v_type = 'passport' and v_number !~ '^[A-Z0-9]{6,12}$') then
    perform private.app_error('invalid_request', 'id number');
  end if;
  insert into public.shop_legal (shop_id, trade_name, business_licence_number, licence_issued_on, licence_expiry, tin_number,
                                 owner_full_name, owner_phone, owner_id_type, owner_id_number, owner_id_expiry, owner_date_of_birth,
                                 owner_address, notes, updated_at, updated_by)
  values (p_shop, nullif(btrim(coalesce(p ->> 'trade_name', '')), ''), nullif(upper(btrim(coalesce(p ->> 'business_licence_number', ''))), ''),
          nullif(p ->> 'licence_issued_on', '')::date, nullif(p ->> 'licence_expiry', '')::date, nullif(btrim(coalesce(p ->> 'tin_number', '')), ''),
          nullif(btrim(coalesce(p ->> 'owner_full_name', '')), ''), nullif(p ->> 'owner_phone', ''), v_type, v_number,
          case when v_number is not null then nullif(p ->> 'owner_id_expiry', '')::date end, nullif(p ->> 'owner_date_of_birth', '')::date,
          nullif(btrim(coalesce(p ->> 'owner_address', '')), ''), nullif(btrim(coalesce(p ->> 'notes', '')), ''), now(), (select auth.uid()))
  on conflict (shop_id) do update set
    trade_name = excluded.trade_name, business_licence_number = excluded.business_licence_number, licence_issued_on = excluded.licence_issued_on,
    licence_expiry = excluded.licence_expiry, tin_number = excluded.tin_number, owner_full_name = excluded.owner_full_name,
    owner_phone = excluded.owner_phone, owner_id_type = excluded.owner_id_type, owner_id_number = excluded.owner_id_number,
    owner_id_expiry = excluded.owner_id_expiry, owner_date_of_birth = excluded.owner_date_of_birth, owner_address = excluded.owner_address,
    notes = excluded.notes, updated_at = now(), updated_by = (select auth.uid());
  perform private.audit('shop_legal_updated', 'partner_shop', p_shop::text, null, null,
    jsonb_build_object('shop', (select name from public.partner_shops where id = p_shop)));
end;
$$;
revoke all on function public.admin_save_shop_legal(uuid, jsonb) from public, anon;
grant execute on function public.admin_save_shop_legal(uuid, jsonb) to authenticated;

-- ------------------------------------------------------------ shop documents
alter table public.documents add column if not exists shop_id uuid references public.partner_shops(id) on delete cascade;
create index if not exists documents_shop_idx on public.documents (shop_id) where shop_id is not null;
alter table public.documents drop constraint if exists documents_check;
alter table public.documents drop constraint if exists documents_one_owner_check;
alter table public.documents add constraint documents_one_owner_check
  check (num_nonnulls(profile_id, vehicle_id, shop_id) = 1);
alter table public.documents drop constraint if exists documents_file_path_check;
alter table public.documents add constraint documents_file_path_check
  check (file_path ~ '^(staff|vehicle|shop)/[0-9a-f-]{36}/[0-9a-f-]{36}\.(pdf|jpg|png|webp)$');
alter table public.documents drop constraint if exists documents_kind_check;
alter table public.documents add constraint documents_kind_check check (kind in (
  'fayda', 'passport', 'contract', 'driving_licence', 'cv', 'certificate', 'guarantee', 'medical', 'photo',
  'libre', 'insurance', 'inspection', 'purchase', 'other', 'business_licence', 'tin_certificate', 'trade_registration', 'owner_id'));

create or replace function public.admin_add_document(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_profile uuid := nullif(p ->> 'profile_id', '')::uuid;
  v_vehicle uuid := nullif(p ->> 'vehicle_id', '')::uuid;
  v_shop uuid := nullif(p ->> 'shop_id', '')::uuid;
begin
  perform private.require_permission('documents.manage');
  if num_nonnulls(v_profile, v_vehicle, v_shop) <> 1 then perform private.app_error('invalid_request'); end if;
  if v_profile is not null and not exists (select 1 from public.profiles where id = v_profile) then perform private.app_error('not_found'); end if;
  if v_vehicle is not null and not exists (select 1 from public.vehicles where id = v_vehicle) then perform private.app_error('not_found'); end if;
  if v_shop is not null and not exists (select 1 from public.partner_shops where id = v_shop) then perform private.app_error('not_found'); end if;
  if (p ->> 'file_path') !~ ('^' || case when v_profile is not null then 'staff/' || v_profile when v_vehicle is not null then 'vehicle/' || v_vehicle
                                         else 'shop/' || v_shop end || '/') then
    perform private.app_error('invalid_request', 'path');
  end if;
  insert into public.documents (profile_id, vehicle_id, shop_id, kind, title, file_path, mime, size_bytes, issued_on, expires_on, notes)
  values (v_profile, v_vehicle, v_shop, p ->> 'kind', btrim(p ->> 'title'), p ->> 'file_path', p ->> 'mime', (p ->> 'size_bytes')::integer,
          nullif(p ->> 'issued_on', '')::date, nullif(p ->> 'expires_on', '')::date, nullif(btrim(coalesce(p ->> 'notes', '')), ''))
  returning id into v_id;
  perform private.audit('document_added', 'document', v_id::text, null, null,
    jsonb_strip_nulls(jsonb_build_object('kind', p ->> 'kind', 'for_user_id', private.member_of(v_profile),
      'plate', (select plate_number from public.vehicles where id = v_vehicle), 'shop', (select name from public.partner_shops where id = v_shop),
      'expires_on', nullif(p ->> 'expires_on', ''))));
  return v_id;
end;
$$;

create or replace function public.admin_delete_document(p_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.documents;
begin
  perform private.require_permission('documents.manage');
  delete from public.documents where id = p_id returning * into d;
  if not found then perform private.app_error('not_found'); end if;
  perform private.audit('document_deleted', 'document', p_id::text, null, null,
    jsonb_strip_nulls(jsonb_build_object('kind', d.kind, 'title', d.title, 'for_user_id', private.member_of(d.profile_id),
      'plate', (select plate_number from public.vehicles where id = d.vehicle_id), 'shop', (select name from public.partner_shops where id = d.shop_id))));
  return d.file_path;
end;
$$;

-- ------------------------------------------------------------ what expires soon: + IDs, shop licences, shop documents
create or replace function private.expiring_items(p_days integer default 30)
returns table (item text, ref_id uuid, label text, who text, kind text, expires_on date)
language sql
stable
security definer
set search_path = ''
as $$
  select 'document', d.id, d.title, coalesce(p.full_name, v.plate_number, s.name), d.kind, d.expires_on
    from public.documents d left join public.profiles p on p.id = d.profile_id left join public.vehicles v on v.id = d.vehicle_id
    left join public.partner_shops s on s.id = d.shop_id
   where d.expires_on is not null and d.expires_on <= current_date + p_days
     and (p.id is null or (p.is_active and p.removed_at is null)) and (v.id is null or v.status <> 'retired') and (s.id is null or s.is_active)
  union all
  select 'vehicle_insurance', v.id, 'Insurance ' || coalesce(v.insurance_company, ''), v.plate_number, v.kind, v.insurance_expiry
    from public.vehicles v where v.status <> 'retired' and v.insurance_expiry <= current_date + p_days
  union all
  select 'vehicle_inspection', v.id, 'Annual inspection (Bolo)', v.plate_number, v.kind, v.inspection_expiry
    from public.vehicles v where v.status <> 'retired' and v.inspection_expiry <= current_date + p_days
  union all
  select 'courier_licence', p.id, 'Driving licence', p.full_name, cp.vehicle, cp.licence_expiry
    from public.courier_profiles cp join public.profiles p on p.id = cp.profile_id and p.is_active and p.removed_at is null
   where cp.licence_expiry <= current_date + p_days
  union all
  select 'courier_insurance', p.id, 'Vehicle insurance (courier''s own)', p.full_name, cp.vehicle, cp.insurance_expiry
    from public.courier_profiles cp join public.profiles p on p.id = cp.profile_id and p.is_active and p.removed_at is null
   where cp.insurance_expiry <= current_date + p_days
  union all
  select 'fayda', p.id, 'Fayda (national ID)', p.full_name, 'fayda', h.fayda_expiry
    from public.staff_hr h join public.profiles p on p.id = h.profile_id and p.is_active and p.removed_at is null
   where h.fayda_number is not null and h.fayda_expiry <= current_date + p_days
  union all
  select 'passport', p.id, 'Passport', p.full_name, 'passport', h.passport_expiry
    from public.staff_hr h join public.profiles p on p.id = h.profile_id and p.is_active and p.removed_at is null
   where h.passport_number is not null and h.passport_expiry <= current_date + p_days
  union all
  select 'shop_licence', s.id, 'Business licence', s.name, 'business_licence', l.licence_expiry
    from public.shop_legal l join public.partner_shops s on s.id = l.shop_id and s.is_active
   where l.licence_expiry <= current_date + p_days
  union all
  select 'shop_owner_id', s.id, 'Owner''s ' || case l.owner_id_type when 'fayda' then 'Fayda (national ID)' else 'passport' end,
         s.name || coalesce(' — ' || l.owner_full_name, ''), l.owner_id_type, l.owner_id_expiry
    from public.shop_legal l join public.partner_shops s on s.id = l.shop_id and s.is_active
   where l.owner_id_number is not null and l.owner_id_expiry <= current_date + p_days
  order by 6
$$;
revoke all on function private.expiring_items(integer) from public;

-- ------------------------------------------------------------ automatic HR tickets for expiring items
create table if not exists private.expiry_tickets (
  item       text not null,
  ref_id     uuid not null,
  expires_on date not null,
  ticket_id  uuid not null references public.support_tickets(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (item, ref_id, expires_on)
);
alter table private.expiry_tickets enable row level security;
revoke all on private.expiry_tickets from public, anon, authenticated;

create or replace function private.expiry_ticket_scan()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  x record;
  v_profile uuid;
  v_shop uuid;
  v_what text;
  v_whom text;
  v_days integer;
  v_id uuid;
  n integer := 0;
begin
  -- Renewed (new date) or removed: the open ticket resolves itself.
  for x in select e.item, e.ref_id, e.expires_on, e.ticket_id from private.expiry_tickets e
             join public.support_tickets t on t.id = e.ticket_id and t.status not in ('resolved', 'closed')
            where not exists (select 1 from private.expiring_items(30) i where i.item = e.item and i.ref_id = e.ref_id and i.expires_on = e.expires_on) loop
    insert into public.support_ticket_messages (ticket_id, author_id, from_staff, internal, body)
    values (x.ticket_id, null, true, true, 'The expiry date was updated (or the item was removed). Resolved automatically.');
    update public.support_tickets set status = 'resolved', resolved_at = now(), last_message_at = now() where id = x.ticket_id;
  end loop;

  for r in select i.* from private.expiring_items(30) i
            where not exists (select 1 from private.expiry_tickets e where e.item = i.item and e.ref_id = i.ref_id and e.expires_on = i.expires_on) loop
    v_profile := null;
    v_shop := null;
    case r.item
      when 'document' then
        select d.profile_id, d.shop_id into v_profile, v_shop from public.documents d where d.id = r.ref_id;
        if v_profile is null and v_shop is null then
          select v.assigned_to into v_profile from public.documents d join public.vehicles v on v.id = d.vehicle_id where d.id = r.ref_id;
        end if;
      when 'vehicle_insurance', 'vehicle_inspection' then
        select v.assigned_to into v_profile from public.vehicles v where v.id = r.ref_id;
      when 'shop_licence', 'shop_owner_id' then
        v_shop := r.ref_id;
      else
        v_profile := r.ref_id;
    end case;
    v_what := case r.item
      when 'document' then coalesce((select case d.kind
              when 'fayda' then 'Fayda (national ID)' when 'passport' then 'Passport' when 'driving_licence' then 'Driving licence'
              when 'contract' then 'Employment contract' when 'business_licence' then 'Business licence' when 'tin_certificate' then 'TIN certificate'
              when 'trade_registration' then 'Trade registration' when 'owner_id' then 'Owner''s ID' when 'insurance' then 'Insurance certificate'
              when 'inspection' then 'Annual inspection (Bolo)' when 'libre' then 'Libre' else 'Document' end
            from public.documents d where d.id = r.ref_id), 'Document') || ' document "' || r.label || '"'
      when 'vehicle_insurance' then 'Vehicle insurance'
      when 'vehicle_inspection' then 'Annual vehicle inspection (Bolo)'
      else r.label end;
    v_whom := coalesce(
      (select p.full_name || ' (' || coalesce(r2.name, 'staff') || coalesce(', User ID ' || private.member_of(p.id), '') || ')'
         from public.profiles p left join public.admin_roles r2 on r2.id = p.role_id where p.id = v_profile),
      (select 'shop ' || s.name from public.partner_shops s where s.id = v_shop),
      r.who, '—');
    if r.item in ('vehicle_insurance', 'vehicle_inspection') or (r.item = 'document' and exists (select 1 from public.documents d where d.id = r.ref_id and d.vehicle_id is not null)) then
      v_whom := 'vehicle ' || coalesce(r.who, '') || coalesce(' — ridden by ' || (select full_name from public.profiles where id = v_profile), '');
    end if;
    v_days := r.expires_on - current_date;
    insert into public.support_tickets (user_id, source, category, subject, details, level, impact, about_profile, about_shop, last_message_at)
    values (null, 'system', 'documents',
      left((case when v_days < 0 then 'Expired: ' else 'Expiring: ' end) || v_what || ' — ' || coalesce((select full_name from public.profiles where id = v_profile),
            (select name from public.partner_shops where id = v_shop), r.who, ''), 120),
      left('Automatic HR ticket. ' || v_what || ' of ' || v_whom || case when v_days < 0 then ' expired on ' || r.expires_on || ' (' || -v_days || ' days ago).'
           when v_days = 0 then ' expires today (' || r.expires_on || ').' else ' expires on ' || r.expires_on || ' (in ' || v_days || ' days).' end
           || E'\n\nPlease get the renewed document, upload it under Documents & vehicles and enter the new expiry date. '
           || 'This ticket resolves itself when the expiry date is updated.', 3000),
      4, case when v_days < 0 then 'high' else 'other' end, v_profile, v_shop, now())
    returning id into v_id;
    insert into private.expiry_tickets (item, ref_id, expires_on, ticket_id) values (r.item, r.ref_id, r.expires_on, v_id);
    perform private.audit('expiry_ticket_opened', 'support_ticket', v_id::text, null, null,
      jsonb_strip_nulls(jsonb_build_object('item', r.item, 'expires_on', r.expires_on, 'user_id', private.member_of(v_profile),
        'shop', (select name from public.partner_shops where id = v_shop))));
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke all on function private.expiry_ticket_scan() from public;

-- The delivery monitor's regular check also opens / resolves the HR expiry tickets.
do $$
declare
  v_def text := pg_get_functiondef('private.delivery_monitor_scan()'::regprocedure);
  v_old text := '  if not coalesce((private.setting(''delivery_monitor'') ->> ''enabled'')::boolean, true) then return 0; end if;';
begin
  if position('private.expiry_ticket_scan()' in v_def) > 0 then return; end if;
  if position(v_old in v_def) = 0 then raise exception '0121: delivery_monitor_scan changed'; end if;
  execute replace(v_def, v_old, '  perform private.expiry_ticket_scan();' || chr(10) || v_old);
end;
$$;

-- ------------------------------------------------------------ customers: optional ID (switched off in Manage services)
update public.website_settings set value = value || '{"customer_id": false}'::jsonb
 where key = 'services' and not (value ? 'customer_id');

create or replace function private.customer_id_on()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((private.setting('services') ->> 'customer_id')::boolean, false)
$$;
revoke all on function private.customer_id_on() from public;

create table if not exists private.customer_identity (
  user_id       uuid primary key references auth.users(id) on delete cascade,
  id_type       text not null check (id_type in ('fayda', 'passport')),
  id_number     text not null check (id_number ~ '^[A-Z0-9]{6,16}$'),
  id_expiry     date,
  date_of_birth date check (date_of_birth between '1900-01-01' and '2100-01-01'),
  updated_at    timestamptz not null default now()
);
alter table private.customer_identity enable row level security;
revoke all on private.customer_identity from public, anon, authenticated;

-- The customer's own ID details (and whether the section is switched on).
create or replace function public.customer_identity()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('enabled', private.customer_id_on(),
    'identity', (select jsonb_build_object('id_type', c.id_type, 'id_number', c.id_number, 'id_expiry', c.id_expiry,
                                           'date_of_birth', c.date_of_birth, 'updated_at', c.updated_at)
                   from private.customer_identity c where c.user_id = (select auth.uid()) and private.is_active_customer()))
$$;
revoke all on function public.customer_identity() from public, anon;
grant execute on function public.customer_identity() to authenticated;

create or replace function public.customer_save_identity(p jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_type text := p ->> 'id_type';
  v_number text := upper(btrim(coalesce(p ->> 'id_number', '')));
begin
  if v_uid is null or not private.is_active_customer() or not exists (select 1 from public.customer_accounts where id = v_uid)
     or exists (select 1 from public.profiles where id = v_uid) then
    perform private.app_error('forbidden');
  end if;
  if not private.customer_id_on() then perform private.app_error('service_unavailable', 'customer_id'); end if;
  if v_number = '' then
    delete from private.customer_identity where user_id = v_uid;
    return;
  end if;
  if v_type not in ('fayda', 'passport') or (v_type = 'fayda' and v_number !~ '^[0-9]{12,16}$') or (v_type = 'passport' and v_number !~ '^[A-Z0-9]{6,12}$') then
    perform private.app_error('invalid_request', 'id number');
  end if;
  insert into private.customer_identity (user_id, id_type, id_number, id_expiry, date_of_birth, updated_at)
  values (v_uid, v_type, v_number, nullif(p ->> 'id_expiry', '')::date, nullif(p ->> 'date_of_birth', '')::date, now())
  on conflict (user_id) do update set id_type = excluded.id_type, id_number = excluded.id_number, id_expiry = excluded.id_expiry,
    date_of_birth = excluded.date_of_birth, updated_at = now();
end;
$$;
revoke all on function public.customer_save_identity(jsonb) from public, anon;
grant execute on function public.customer_save_identity(jsonb) to authenticated;

-- Staff: a customer's ID details (customers.view), if they gave any.
create or replace function public.admin_customer_identity(p_user_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_permission('customers.view');
  return (select jsonb_build_object('id_type', c.id_type, 'id_number', c.id_number, 'id_expiry', c.id_expiry,
                                    'date_of_birth', c.date_of_birth, 'updated_at', c.updated_at)
            from private.customer_identity c where c.user_id = p_user_id);
end;
$$;
revoke all on function public.admin_customer_identity(uuid) from public, anon;
grant execute on function public.admin_customer_identity(uuid) to authenticated;

-- Open the tickets for what is already expiring.
select private.expiry_ticket_scan();
