-- 0140: couriers need a vehicle from the register to start work; 3 wrong passwords lock any account.
--   * Vehicles: new permission vehicles.manage (create vehicles, give them to couriers). A bicycle needs no details.
--     One vehicle per courier: giving a courier a vehicle takes back the one they had. The courier's "delivers by"
--     (courier_profiles.vehicle, plate, make, model, insurance) now always comes from the register.
--     Going on duty (courier app or Duty board) is refused without an active vehicle (no_vehicle); taking the
--     vehicle back, or setting it to in repair / retired, ends the courier's shift.
--     Existing courier vehicle details are copied into the register once (owner: courier).
--   * Sign-in lock: 3 wrong passwords in a row (within 24 hours) lock the account (customers, couriers, shops and
--     staff). A locked account cannot even try a password. Setting a new password from the email link, or staff with
--     security.manage pressing Unlock, opens it again. Each lock: Telegram security alert + activity log.
-- Re-runnable.

-- ------------------------------------------------------------ vehicles: permission
insert into public.admin_permissions (key, description) values
  ('vehicles.manage', 'Vehicles: add vehicles to the register and give them to couriers (needed to start work)')
on conflict (key) do nothing;
insert into public.role_permissions (role_id, permission_key)
select distinct rp.role_id, 'vehicles.manage' from public.role_permissions rp
 where rp.permission_key in ('documents.manage', 'couriers.manage')
on conflict do nothing;
insert into public.role_permissions (role_id, permission_key)
select r.id, 'vehicles.manage' from public.admin_roles r where r.key = 'super_admin'
on conflict do nothing;

drop policy if exists vehicles_read on public.vehicles;
create policy vehicles_read on public.vehicles for select to authenticated
  using ((select private.has_permission('documents.manage')) or (select private.has_permission('vehicles.manage'))
         or assigned_to = (select auth.uid()));

alter table public.courier_profiles drop constraint if exists courier_profiles_vehicle_check;
alter table public.courier_profiles add constraint courier_profiles_vehicle_check
  check (vehicle in ('on_foot', 'bicycle', 'motorcycle', 'car', 'three_wheeler'));

-- ------------------------------------------------------------ the courier's vehicle comes from the register
create or replace function private.courier_vehicle(p_courier uuid)
returns public.vehicles
language sql
stable
security definer
set search_path = ''
as $$
  select v.* from public.vehicles v where v.assigned_to = p_courier and v.status = 'active' order by v.updated_at desc limit 1
$$;
revoke all on function private.courier_vehicle(uuid) from public, anon, authenticated;

-- Copies the courier's active vehicle onto their courier profile; no active vehicle → off duty.
create or replace function private.sync_courier_vehicle(p_courier uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.vehicles;
  v_was_on boolean;
begin
  if p_courier is null or not exists (select 1 from public.profiles pr join public.admin_roles r on r.id = pr.role_id
                                       where pr.id = p_courier and r.key = 'courier') then
    return;
  end if;
  v := private.courier_vehicle(p_courier);
  insert into public.courier_profiles (profile_id) values (p_courier) on conflict (profile_id) do nothing;
  select on_duty into v_was_on from public.courier_profiles where profile_id = p_courier;
  update public.courier_profiles set
    vehicle = v.kind, plate_number = v.plate_number, vehicle_make = v.make, vehicle_model = v.model,
    insurance_company = v.insurance_company, insurance_policy = v.insurance_policy, insurance_expiry = v.insurance_expiry,
    on_duty = case when v.id is null then false else on_duty end,
    on_duty_since = case when v.id is null then null else on_duty_since end
   where profile_id = p_courier;
  if v.id is null and v_was_on then
    perform private.notify_courier(p_courier, 'message', 'Your shift has ended',
      'Your vehicle was taken back or is not available. Ask the office for a vehicle before you start work again.', null);
    perform private.audit('courier_off_duty_no_vehicle', 'courier', p_courier::text, null, null,
      jsonb_build_object('user_id', private.member_of(p_courier)));
  end if;
end;
$$;
revoke all on function private.sync_courier_vehicle(uuid) from public, anon, authenticated;

create or replace function private.vehicles_sync_trg()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then perform private.sync_courier_vehicle(old.assigned_to); end if;
  if tg_op in ('INSERT', 'UPDATE') and new.assigned_to is distinct from (case when tg_op = 'UPDATE' then old.assigned_to end) then
    perform private.sync_courier_vehicle(new.assigned_to);
  end if;
  return null;
end;
$$;
revoke all on function private.vehicles_sync_trg() from public, anon, authenticated;
drop trigger if exists vehicles_sync_courier on public.vehicles;
create trigger vehicles_sync_courier after insert or update or delete on public.vehicles
  for each row execute function private.vehicles_sync_trg();

-- Going on duty needs an active vehicle (courier app and Duty board alike).
create or replace function private.courier_duty_needs_vehicle()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.on_duty and (tg_op = 'INSERT' or not old.on_duty) and (private.courier_vehicle(new.profile_id)).id is null then
    perform private.app_error('no_vehicle');
  end if;
  return new;
end;
$$;
revoke all on function private.courier_duty_needs_vehicle() from public, anon, authenticated;
drop trigger if exists courier_profiles_duty_vehicle on public.courier_profiles;
create trigger courier_profiles_duty_vehicle before insert or update of on_duty on public.courier_profiles
  for each row execute function private.courier_duty_needs_vehicle();

-- Save a vehicle (register). vehicles.manage (or documents.manage, as before). One vehicle per courier.
create or replace function public.admin_save_vehicle(p_id uuid, p jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_kind text := p ->> 'kind';
  v_plate text := nullif(upper(btrim(coalesce(p ->> 'plate_number', ''))), '');
  v_assigned uuid := nullif(p ->> 'assigned_to', '')::uuid;
  v_status text := coalesce(nullif(p ->> 'status', ''), 'active');
begin
  if not (private.has_permission('vehicles.manage') or private.has_permission('documents.manage')) then
    perform private.app_error('forbidden');
  end if;
  if v_kind not in ('motorcycle', 'car', 'bicycle', 'three_wheeler') or (v_kind <> 'bicycle' and v_plate is null)
     or coalesce(p ->> 'owner', 'company') not in ('company', 'courier')
     or v_status not in ('active', 'in_repair', 'retired') then
    perform private.app_error('invalid_request');
  end if;
  if v_plate is not null and v_plate !~ '^[A-Z0-9 -]{2,20}$' then perform private.app_error('invalid_request', 'plate'); end if;
  if v_assigned is not null and not exists (select 1 from public.profiles where id = v_assigned and removed_at is null and is_active) then
    perform private.app_error('invalid_assignee');
  end if;
  if v_plate is not null and exists (select 1 from public.vehicles where plate_number = v_plate and id is distinct from p_id) then
    perform private.app_error('invalid_request', 'plate taken');
  end if;
  if p_id is null then
    insert into public.vehicles (kind, owner, plate_number) values (v_kind, coalesce(p ->> 'owner', 'company'), v_plate) returning id into v_id;
  else
    v_id := p_id;
    if not exists (select 1 from public.vehicles where id = v_id) then perform private.app_error('not_found'); end if;
  end if;
  update public.vehicles set
    kind = v_kind, owner = coalesce(p ->> 'owner', 'company'), plate_number = v_plate,
    make = nullif(btrim(coalesce(p ->> 'make', '')), ''), model = nullif(btrim(coalesce(p ->> 'model', '')), ''),
    year = nullif(p ->> 'year', '')::integer, colour = nullif(btrim(coalesce(p ->> 'colour', '')), ''),
    chassis_number = nullif(upper(btrim(coalesce(p ->> 'chassis_number', ''))), ''), engine_number = nullif(upper(btrim(coalesce(p ->> 'engine_number', ''))), ''),
    libre_number = nullif(upper(btrim(coalesce(p ->> 'libre_number', ''))), ''),
    insurance_company = nullif(btrim(coalesce(p ->> 'insurance_company', '')), ''), insurance_policy = nullif(btrim(coalesce(p ->> 'insurance_policy', '')), ''),
    insurance_expiry = nullif(p ->> 'insurance_expiry', '')::date, inspection_expiry = nullif(p ->> 'inspection_expiry', '')::date,
    assigned_to = v_assigned, status = v_status, notes = nullif(btrim(coalesce(p ->> 'notes', '')), '')
  where id = v_id;
  -- One vehicle per courier: the one they had goes back (after the new one is theirs) to the office.
  if v_assigned is not null then
    update public.vehicles set assigned_to = null where assigned_to = v_assigned and id <> v_id and status <> 'retired'
       and exists (select 1 from public.profiles pr join public.admin_roles r on r.id = pr.role_id where pr.id = v_assigned and r.key = 'courier');
  end if;
  perform private.audit(case when p_id is null then 'vehicle_added' else 'vehicle_updated' end, 'vehicle', v_id::text, null, null,
    jsonb_strip_nulls(jsonb_build_object('kind', v_kind, 'plate', v_plate, 'assigned_user_id', private.member_of(v_assigned), 'status', v_status)));
  return v_id;
end;
$$;
revoke all on function public.admin_save_vehicle(uuid, jsonb) from public, anon;
grant execute on function public.admin_save_vehicle(uuid, jsonb) to authenticated;

-- Give a courier a vehicle (or take it back: p_vehicle null). p_new_bicycle: add a bicycle (no details) and give it.
create or replace function public.admin_assign_vehicle(p_courier uuid, p_vehicle uuid default null, p_new_bicycle boolean default false)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := p_vehicle;
  v public.vehicles;
begin
  perform private.require_permission('vehicles.manage');
  if not exists (select 1 from public.profiles pr join public.admin_roles r on r.id = pr.role_id
                  where pr.id = p_courier and r.key = 'courier' and pr.removed_at is null) then
    perform private.app_error('not_found');
  end if;
  if coalesce(p_new_bicycle, false) then
    insert into public.vehicles (kind, owner) values ('bicycle', 'company') returning id into v_id;
    perform private.audit('vehicle_added', 'vehicle', v_id::text, null, null, jsonb_build_object('kind', 'bicycle'));
  end if;
  if v_id is null then
    update public.vehicles set assigned_to = null where assigned_to = p_courier and status <> 'retired';
    perform private.audit('vehicle_taken_back', 'courier', p_courier::text, null, null, jsonb_build_object('user_id', private.member_of(p_courier)));
    return null;
  end if;
  select * into v from public.vehicles where id = v_id for update;
  if not found then perform private.app_error('not_found'); end if;
  if v.status <> 'active' then perform private.app_error('invalid_request', 'vehicle not active'); end if;
  update public.vehicles set assigned_to = p_courier where id = v_id;
  update public.vehicles set assigned_to = null where assigned_to = p_courier and id <> v_id and status <> 'retired';
  perform private.audit('vehicle_assigned', 'vehicle', v_id::text, null, null,
    jsonb_strip_nulls(jsonb_build_object('kind', v.kind, 'plate', v.plate_number, 'assigned_user_id', private.member_of(p_courier),
      'previous_user_id', private.member_of(v.assigned_to))));
  return v_id;
end;
$$;
revoke all on function public.admin_assign_vehicle(uuid, uuid, boolean) from public, anon;
grant execute on function public.admin_assign_vehicle(uuid, uuid, boolean) to authenticated;

-- Courier details (couriers.manage): phone and driving licence. The vehicle is given under Vehicles.
create or replace function public.admin_update_courier(p_courier uuid, p jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_user_permission($1, 'couriers.manage');
  if not exists (select 1 from public.profiles pr join public.admin_roles r on r.id = pr.role_id where pr.id = p_courier and r.key = 'courier') then
    perform private.app_error('not_found');
  end if;
  insert into public.courier_profiles (profile_id) values (p_courier) on conflict (profile_id) do nothing;
  update public.courier_profiles set
    phone = nullif(p ->> 'phone', ''),
    licence_number = nullif(upper(btrim(coalesce(p ->> 'licence_number', ''))), ''),
    licence_expiry = nullif(p ->> 'licence_expiry', '')::date
  where profile_id = p_courier;
  perform private.audit('courier_details_updated', 'courier', p_courier::text, null, null, jsonb_build_object('user_id', private.member_of(p_courier)));
end;
$$;

-- Vehicles to choose from for a courier: active ones that are free or already theirs.
create or replace function public.admin_vehicle_choices(p_courier uuid)
returns table (id uuid, kind text, plate_number text, make text, model text, owner text, assigned_to uuid, holder text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_permission('vehicles.manage');
  return query
    select v.id, v.kind, v.plate_number, v.make, v.model, v.owner, v.assigned_to, pr.full_name
      from public.vehicles v left join public.profiles pr on pr.id = v.assigned_to
     where v.status = 'active' and (v.assigned_to is null or v.assigned_to = p_courier)
     order by (v.assigned_to = p_courier) desc nulls last, v.kind, v.plate_number nulls last;
end;
$$;
revoke all on function public.admin_vehicle_choices(uuid) from public, anon;
grant execute on function public.admin_vehicle_choices(uuid) to authenticated;

-- One-off: copy couriers' own vehicle details into the register (motorcycle / car with a valid free plate; bicycles).
insert into public.vehicles (kind, owner, plate_number, make, model, insurance_company, insurance_policy, insurance_expiry, assigned_to)
select cp.vehicle, 'courier', case when cp.vehicle = 'bicycle' then null else upper(btrim(cp.plate_number)) end,
       cp.vehicle_make, cp.vehicle_model, cp.insurance_company, cp.insurance_policy, cp.insurance_expiry, cp.profile_id
  from public.courier_profiles cp
  join public.profiles pr on pr.id = cp.profile_id and pr.removed_at is null
 where cp.vehicle in ('bicycle', 'motorcycle', 'car', 'three_wheeler')
   and (cp.vehicle = 'bicycle' or (upper(btrim(coalesce(cp.plate_number, ''))) ~ '^[A-Z0-9 -]{2,20}$'
        and not exists (select 1 from public.vehicles x where x.plate_number = upper(btrim(cp.plate_number)))))
   and not exists (select 1 from public.vehicles x where x.assigned_to = cp.profile_id and x.status = 'active');

-- Couriers already on duty without a vehicle keep this shift; the next start needs one.

-- ------------------------------------------------------------ sign-in lock (3 wrong passwords)
create table if not exists public.login_lockouts (
  email          text primary key check (email = lower(email) and char_length(email) between 3 and 254),
  user_id        uuid references auth.users(id) on delete cascade,
  failures       integer not null default 0 check (failures >= 0),
  last_failed_at timestamptz,
  locked_at      timestamptz,
  last_where     text check (char_length(last_where) <= 40),
  unlocked_at    timestamptz,
  unlocked_by    uuid references public.profiles(id) on delete set null,
  unlock_reason  text check (unlock_reason in ('password_reset', 'staff'))
);
create index if not exists login_lockouts_locked_idx on public.login_lockouts (locked_at) where locked_at is not null;
alter table public.login_lockouts enable row level security;
revoke all on public.login_lockouts from anon, authenticated;
grant select on public.login_lockouts to authenticated;
drop policy if exists login_lockouts_staff_read on public.login_lockouts;
create policy login_lockouts_staff_read on public.login_lockouts for select to authenticated
  using ((select private.has_permission('security.manage')));

create or replace function private.account_kind(p_user uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select case r.key when 'courier' then 'courier' when 'partner' then 'shop' else 'staff' end
                     from public.profiles pr join public.admin_roles r on r.id = pr.role_id where pr.id = p_user and pr.removed_at is null),
                  case when p_user is not null then 'customer' end)
$$;
revoke all on function private.account_kind(uuid) from public, anon, authenticated;

-- Server only (after the rate limit): is this sign-in name locked?
create or replace function public.login_is_locked(p_email text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.login_lockouts where email = lower(btrim(p_email)) and locked_at is not null)
$$;
revoke all on function public.login_is_locked(text) from public, anon, authenticated;
grant execute on function public.login_is_locked(text) to service_role;

-- Server only: a wrong password. Returns true when this one locked the account.
create or replace function public.login_record_failure(p_email text, p_where text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_user uuid;
  r public.login_lockouts;
begin
  if char_length(v_email) < 3 or char_length(v_email) > 254 then return false; end if;
  select id into v_user from auth.users where lower(email) = v_email limit 1;
  insert into public.login_lockouts as l (email, user_id, failures, last_failed_at, last_where)
  values (v_email, v_user, 1, now(), left(p_where, 40))
  on conflict (email) do update set
    user_id = coalesce(excluded.user_id, l.user_id),
    failures = case when l.locked_at is not null then l.failures
                    when l.last_failed_at < now() - interval '24 hours' then 1 else l.failures + 1 end,
    last_failed_at = now(), last_where = excluded.last_where
  returning * into r;
  if r.locked_at is null and r.failures >= 3 then
    update public.login_lockouts set locked_at = now() where email = v_email;
    -- Unknown sign-in names are locked too (same answer), but only real accounts are reported.
    if v_user is not null then
      perform private.enqueue_notification('account_locked', 'account_locked:' || v_email || ':' || extract(epoch from now())::bigint,
        jsonb_strip_nulls(jsonb_build_object('user_id', private.member_of(v_user), 'account', private.account_kind(v_user),
          'email', case when private.account_kind(v_user) = 'customer' then null else v_email end,
          'where', p_where, 'failures', r.failures)));
      perform private.audit('account_locked', 'account', v_user::text, null, null,
        jsonb_build_object('user_id', private.member_of(v_user), 'account', private.account_kind(v_user), 'where', p_where));
    end if;
    return true;
  end if;
  return false;
end;
$$;
revoke all on function public.login_record_failure(text, text) from public, anon, authenticated;
grant execute on function public.login_record_failure(text, text) to service_role;

-- Server only: the right password — the count starts again (a locked account never gets this far).
create or replace function public.login_record_success(p_email text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.login_lockouts where email = lower(btrim(p_email)) and locked_at is null
$$;
revoke all on function public.login_record_success(text) from public, anon, authenticated;
grant execute on function public.login_record_success(text) to service_role;

-- Signed in from the password-reset email link and set a new password: the account opens again.
create or replace function public.account_unlock_after_reset()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := (select lower(email) from auth.users where id = (select auth.uid()));
begin
  if v_email is null then return; end if;
  if exists (select 1 from public.login_lockouts where email = v_email and locked_at is not null) then
    perform private.audit('account_unlocked', 'account', (select auth.uid())::text, null, null,
      jsonb_build_object('user_id', private.member_of((select auth.uid())), 'how', 'password_reset'));
  end if;
  delete from public.login_lockouts where email = v_email;
end;
$$;
revoke all on function public.account_unlock_after_reset() from public, anon;
grant execute on function public.account_unlock_after_reset() to authenticated;

-- Staff (security.manage): locked accounts and Unlock.
create or replace function public.admin_locked_accounts()
returns table (email text, user_id uuid, member_id text, full_name text, account text, failures integer,
               locked_at timestamptz, last_failed_at timestamptz, last_where text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_permission('security.manage');
  return query
    select l.email, l.user_id, private.member_of(l.user_id)::text,
           coalesce((select pr.full_name from public.profiles pr where pr.id = l.user_id),
                    (select ca.full_name from public.customer_accounts ca where ca.id = l.user_id)),
           coalesce(private.account_kind(l.user_id), 'unknown'), l.failures, l.locked_at, l.last_failed_at, l.last_where
      from public.login_lockouts l
     where l.locked_at is not null
     order by l.locked_at desc
     limit 500;
end;
$$;
revoke all on function public.admin_locked_accounts() from public, anon;
grant execute on function public.admin_locked_accounts() to authenticated;

create or replace function public.admin_unlock_account(p_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.login_lockouts;
begin
  perform private.require_permission('security.manage');
  delete from public.login_lockouts where email = lower(btrim(p_email)) and locked_at is not null returning * into r;
  if r.email is null then perform private.app_error('not_found'); end if;
  perform private.audit('account_unlocked', 'account', coalesce(r.user_id::text, r.email), null, null,
    jsonb_strip_nulls(jsonb_build_object('user_id', private.member_of(r.user_id), 'how', 'staff')));
end;
$$;
revoke all on function public.admin_unlock_account(text) from public, anon;
grant execute on function public.admin_unlock_account(text) to authenticated;

-- Security events: a lock is recorded too.
alter table public.security_events drop constraint if exists security_events_kind_check;
alter table public.security_events add constraint security_events_kind_check check (kind in (
  'admin_login_failed', 'admin_login_not_staff', 'admin_mfa_failed', 'admin_login_success', 'customer_login_failed',
  'staff_customer_login', 'login_blocked', 'signup_blocked', 'rate_limited', 'upload_blocked', 'scan_unavailable', 'account_locked'));

-- Telegram: the lock alert goes to the security group.
create or replace function private.telegram_group(p_event text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_event in ('security_event', 'security_alert', 'admin_action', 'security_test', 'promotion_alert', 'account_pending', 'delivery_pin_alert', 'document_expiry', 'internal_ticket', 'partner_request', 'ticket_level', 'partner_application', 'account_locked') then 'security'
    when p_event in ('low_stock', 'out_of_stock', 'stock_test') then 'stock'
    when p_event in ('receipt_record', 'receipts_test', 'excel_export') then 'receipts'
    when p_event in ('delivery_update', 'delivery_test') then 'delivery'
    when p_event in ('support_ticket', 'support_reply', 'support_rating', 'support_test') then 'support'
    when p_event in ('shop_order_paid', 'shop_telegram_test', 'shop_telegram_linked', 'shop_telegram_group_removed') then 'shops'
    when p_event in ('ops_shop_overdue', 'ops_shop_cancelled', 'ops_no_courier', 'operations_test') then 'operations'
    else 'orders'
  end
$$;
