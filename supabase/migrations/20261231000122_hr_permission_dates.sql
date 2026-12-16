-- 0122: HR permission, HR details + documents together, start / end dates (requested 2026-12-15).
--   * New permission hr.manage (Super Admin only by default): HR details (ID numbers, address, emergency contact…) and the
--     documents of staff, couriers and shop users. Nobody else sees them — not staff.manage, app_users.manage or
--     documents.manage holders, and not the person themselves. documents.manage keeps vehicles and shop documents.
--   * End date (+ reason) for people who left, and start / end dates for partner shops. People and shops whose end date
--     has passed no longer get expiry alerts / HR tickets (open ones resolve themselves).
-- Needs 0121.

insert into public.admin_permissions (key, description) values
  ('hr.manage', 'HR: personal details, ID numbers and documents of staff, couriers and shop users')
on conflict (key) do nothing;
insert into public.role_permissions (role_id, permission_key)
select r.id, 'hr.manage' from public.admin_roles r where r.key = 'super_admin'
on conflict do nothing;

-- ------------------------------------------------------------ dates
alter table public.staff_hr
  add column if not exists end_date date,
  add column if not exists end_reason text check (char_length(end_reason) <= 300);
alter table public.staff_hr drop constraint if exists staff_hr_end_after_start;
alter table public.staff_hr add constraint staff_hr_end_after_start check (end_date is null or start_date is null or end_date >= start_date);

alter table public.shop_legal
  add column if not exists start_date date,
  add column if not exists end_date date,
  add column if not exists end_reason text check (char_length(end_reason) <= 300);
alter table public.shop_legal drop constraint if exists shop_legal_end_after_start;
alter table public.shop_legal add constraint shop_legal_end_after_start check (end_date is null or start_date is null or end_date >= start_date);

create or replace function private.person_left(p_profile uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select exists (select 1 from public.staff_hr h where h.profile_id = p_profile and h.end_date <= current_date) $$;
revoke all on function private.person_left(uuid) from public;

create or replace function private.shop_left(p_shop uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select exists (select 1 from public.shop_legal l where l.shop_id = p_shop and l.end_date <= current_date) $$;
revoke all on function private.shop_left(uuid) from public;

-- ------------------------------------------------------------ HR details: hr.manage only
drop policy if exists staff_hr_read on public.staff_hr;
create policy staff_hr_read on public.staff_hr for select to authenticated
  using ((select private.has_permission('hr.manage')));

create or replace function public.admin_save_staff_hr(p_profile uuid, p jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_fayda text := nullif(btrim(coalesce(p ->> 'fayda_number', '')), '');
  v_passport text := nullif(upper(btrim(coalesce(p ->> 'passport_number', ''))), '');
  v_start date := nullif(p ->> 'start_date', '')::date;
  v_end date := nullif(p ->> 'end_date', '')::date;
begin
  perform private.require_permission('hr.manage');
  if not exists (select 1 from public.profiles where id = p_profile) then perform private.app_error('not_found'); end if;
  if v_fayda is null and v_passport is null then perform private.app_error('id_number_required'); end if;
  if v_end is not null and v_start is not null and v_end < v_start then perform private.app_error('invalid_request', 'end date'); end if;
  insert into public.staff_hr (profile_id, address, city, emergency_name, emergency_phone, fayda_number, fayda_expiry, passport_number, passport_expiry,
                               date_of_birth, nationality, job_title, start_date, end_date, end_reason, notes, updated_at, updated_by)
  values (p_profile, nullif(btrim(p ->> 'address'), ''), nullif(btrim(p ->> 'city'), ''), nullif(btrim(p ->> 'emergency_name'), ''),
          nullif(p ->> 'emergency_phone', ''), v_fayda, case when v_fayda is not null then nullif(p ->> 'fayda_expiry', '')::date end,
          v_passport, case when v_passport is not null then nullif(p ->> 'passport_expiry', '')::date end,
          nullif(p ->> 'date_of_birth', '')::date, nullif(btrim(coalesce(p ->> 'nationality', '')), ''),
          nullif(btrim(p ->> 'job_title'), ''), v_start, v_end, case when v_end is not null then nullif(btrim(coalesce(p ->> 'end_reason', '')), '') end,
          nullif(btrim(p ->> 'notes'), ''), now(), auth.uid())
  on conflict (profile_id) do update set
    address = excluded.address, city = excluded.city, emergency_name = excluded.emergency_name, emergency_phone = excluded.emergency_phone,
    fayda_number = excluded.fayda_number, fayda_expiry = excluded.fayda_expiry, passport_number = excluded.passport_number,
    passport_expiry = excluded.passport_expiry, date_of_birth = excluded.date_of_birth, nationality = excluded.nationality,
    job_title = excluded.job_title, start_date = excluded.start_date, end_date = excluded.end_date, end_reason = excluded.end_reason,
    notes = excluded.notes, updated_at = now(), updated_by = auth.uid();
  -- Logged without the values (ID numbers stay out of the Activity log and Telegram); the end date is logged.
  perform private.audit('staff_hr_updated', 'staff_hr', p_profile::text, null, null,
    jsonb_strip_nulls(jsonb_build_object('user_id', private.member_of(p_profile), 'end_date', v_end)));
end;
$$;

-- ------------------------------------------------------------ shop start / end dates
do $$
declare
  v_def text := pg_get_functiondef('public.admin_save_shop_legal(uuid, jsonb)'::regprocedure);
begin
  if position('start_date' in v_def) > 0 then return; end if;
  v_def := replace(v_def, 'owner_address, notes, updated_at, updated_by)', 'owner_address, notes, start_date, end_date, end_reason, updated_at, updated_by)');
  v_def := replace(v_def, 'nullif(btrim(coalesce(p ->> ''notes'', '''')), ''''), now(), (select auth.uid()))',
    'nullif(btrim(coalesce(p ->> ''notes'', '''')), ''''), nullif(p ->> ''start_date'', '''')::date, nullif(p ->> ''end_date'', '''')::date,'
    || ' case when nullif(p ->> ''end_date'', '''') is not null then nullif(btrim(coalesce(p ->> ''end_reason'', '''')), '''') end, now(), (select auth.uid()))');
  v_def := replace(v_def, 'notes = excluded.notes, updated_at = now()',
    'notes = excluded.notes, start_date = excluded.start_date, end_date = excluded.end_date, end_reason = excluded.end_reason, updated_at = now()');
  if (length(v_def) - length(replace(v_def, 'start_date', ''))) / length('start_date') <> 4 then
    raise exception '0122: admin_save_shop_legal changed';
  end if;
  execute v_def;
end;
$$;

-- ------------------------------------------------------------ documents of people: hr.manage; vehicles / shops: documents.manage
drop policy if exists documents_read on public.documents;
create policy documents_read on public.documents for select to authenticated
  using (case when profile_id is not null then (select private.has_permission('hr.manage'))
              else (select private.has_permission('documents.manage')) end);

drop policy if exists "staff documents: managers read" on storage.objects;
create policy "staff documents: managers read" on storage.objects for select to authenticated
  using (bucket_id = 'staff-documents' and case when name like 'staff/%' then (select private.has_permission('hr.manage'))
                                                else (select private.has_permission('documents.manage')) end);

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
  perform private.require_permission(case when v_profile is not null then 'hr.manage' else 'documents.manage' end);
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
  select * into d from public.documents where id = p_id;
  if not found then
    if not (private.has_permission('hr.manage') or private.has_permission('documents.manage')) then perform private.app_error('forbidden'); end if;
    perform private.app_error('not_found');
  end if;
  perform private.require_permission(case when d.profile_id is not null then 'hr.manage' else 'documents.manage' end);
  delete from public.documents where id = p_id;
  perform private.audit('document_deleted', 'document', p_id::text, null, null,
    jsonb_strip_nulls(jsonb_build_object('kind', d.kind, 'title', d.title, 'for_user_id', private.member_of(d.profile_id),
      'plate', (select plate_number from public.vehicles where id = d.vehicle_id), 'shop', (select name from public.partner_shops where id = d.shop_id))));
  return d.file_path;
end;
$$;

-- ------------------------------------------------------------ what expires: not for people / shops who left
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
     and (p.id is null or (p.is_active and p.removed_at is null and not private.person_left(p.id)))
     and (v.id is null or v.status <> 'retired') and (s.id is null or (s.is_active and not private.shop_left(s.id)))
  union all
  select 'vehicle_insurance', v.id, 'Insurance ' || coalesce(v.insurance_company, ''), v.plate_number, v.kind, v.insurance_expiry
    from public.vehicles v where v.status <> 'retired' and v.insurance_expiry <= current_date + p_days
  union all
  select 'vehicle_inspection', v.id, 'Annual inspection (Bolo)', v.plate_number, v.kind, v.inspection_expiry
    from public.vehicles v where v.status <> 'retired' and v.inspection_expiry <= current_date + p_days
  union all
  select 'courier_licence', p.id, 'Driving licence', p.full_name, cp.vehicle, cp.licence_expiry
    from public.courier_profiles cp join public.profiles p on p.id = cp.profile_id and p.is_active and p.removed_at is null
   where cp.licence_expiry <= current_date + p_days and not private.person_left(p.id)
  union all
  select 'courier_insurance', p.id, 'Vehicle insurance (courier''s own)', p.full_name, cp.vehicle, cp.insurance_expiry
    from public.courier_profiles cp join public.profiles p on p.id = cp.profile_id and p.is_active and p.removed_at is null
   where cp.insurance_expiry <= current_date + p_days and not private.person_left(p.id)
  union all
  select 'fayda', p.id, 'Fayda (national ID)', p.full_name, 'fayda', h.fayda_expiry
    from public.staff_hr h join public.profiles p on p.id = h.profile_id and p.is_active and p.removed_at is null
   where h.fayda_number is not null and h.fayda_expiry <= current_date + p_days and (h.end_date is null or h.end_date > current_date)
  union all
  select 'passport', p.id, 'Passport', p.full_name, 'passport', h.passport_expiry
    from public.staff_hr h join public.profiles p on p.id = h.profile_id and p.is_active and p.removed_at is null
   where h.passport_number is not null and h.passport_expiry <= current_date + p_days and (h.end_date is null or h.end_date > current_date)
  union all
  select 'shop_licence', s.id, 'Business licence', s.name, 'business_licence', l.licence_expiry
    from public.shop_legal l join public.partner_shops s on s.id = l.shop_id and s.is_active
   where l.licence_expiry <= current_date + p_days and (l.end_date is null or l.end_date > current_date)
  union all
  select 'shop_owner_id', s.id, 'Owner''s ' || case l.owner_id_type when 'fayda' then 'Fayda (national ID)' else 'passport' end,
         s.name || coalesce(' — ' || l.owner_full_name, ''), l.owner_id_type, l.owner_id_expiry
    from public.shop_legal l join public.partner_shops s on s.id = l.shop_id and s.is_active
   where l.owner_id_number is not null and l.owner_id_expiry <= current_date + p_days and (l.end_date is null or l.end_date > current_date)
  order by 6
$$;

-- The Expiring list: people's items need hr.manage; vehicles and shops need documents.manage.
create or replace function public.admin_expiring(p_days integer default 60)
returns table (item text, ref_id uuid, label text, who text, kind text, expires_on date)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_hr boolean := private.has_permission('hr.manage');
  v_docs boolean := private.has_permission('documents.manage');
begin
  if not (v_hr or v_docs) then perform private.require_permission('documents.manage'); end if;
  return query
    select e.* from private.expiring_items(least(greatest(coalesce(p_days, 60), 1), 365)) e
     where case when e.item in ('fayda', 'passport', 'courier_licence', 'courier_insurance')
                  or (e.item = 'document' and exists (select 1 from public.documents d where d.id = e.ref_id and d.profile_id is not null))
                then v_hr else v_docs end;
end;
$$;

-- App users → person: HR details and documents only for hr.manage; resolved-ticket note mentions people who left.
do $$
declare
  r record;
  v_def text;
begin
  for r in select * from (values
    ('public.admin_app_user(uuid)', '''hr'', (select to_jsonb(h) from public.staff_hr h where h.profile_id = p_user_id),',
       '''hr'', case when private.has_permission(''hr.manage'') then (select to_jsonb(h) from public.staff_hr h where h.profile_id = p_user_id) end, ''can_hr'', private.has_permission(''hr.manage''),'),
    ('public.admin_app_user(uuid)', 'order by d.created_at desc) from public.documents d where d.profile_id = p_user_id), ''[]'')',
       'order by d.created_at desc) from public.documents d where d.profile_id = p_user_id and private.has_permission(''hr.manage'')), ''[]'')'),
    ('private.expiry_ticket_scan()', 'The expiry date was updated (or the item was removed). Resolved automatically.',
       'The expiry date was updated, the item was removed, or the person / shop has left. Resolved automatically.')
  ) as t(fn, old_text, new_text)
  loop
    v_def := pg_get_functiondef(r.fn::regprocedure);
    if position(r.new_text in v_def) > 0 then continue; end if;
    if position(r.old_text in v_def) = 0 then raise exception '0122: text not found in %: %', r.fn, r.old_text; end if;
    execute replace(v_def, r.old_text, r.new_text);
  end loop;
end;
$$;

select private.expiry_ticket_scan();
