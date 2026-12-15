-- =============================================================================
-- 0113 Courier & shop requests (tickets to Abiye) + locked bank accounts + product rights for shop agents.
--   * Bank accounts are LOCKED once saved: a courier / shop owner can add one the first time only. A change is a
--     request (new account + reason) that the Abiye office approves (finance.payouts, two-step login) or rejects.
--     Enforced by a trigger on payee_banks: only staff with finance.payouts can change an existing account.
--   * New shop agents: the owner no longer creates them. The owner sends a request with first name, last name,
--     phone, email (all required) and whether they may add products; Abiye (partners.manage) approves → account.
--   * Products: adding / editing products (and photos, pause / reactivate) is for the shop owner and agents with
--     "can manage products" (given by Abiye through a request). All staff still update stock and prepare orders.
--     The owner can take product rights away at once.
--   * Requests: private.partner_requests (RQ-1001…): kinds bank_change / new_agent / product_access / other.
--     partner_request_create, my_partner_requests (courier / shop apps); admin_partner_requests,
--     admin_partner_request_decide, admin_agent_request_check (Admin → Courier & shop requests).
--     Telegram (security & admin group) on new / decided requests; the requester hears back (courier app / email).
-- Needs 0104, 0108, 0109 and 0112.
-- =============================================================================

-- ---------- product rights ----------
alter table public.partner_staff add column if not exists can_manage_products boolean not null default false;

create or replace function private.product_editor_required()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v uuid := private.selling_shop_required();
begin
  if not exists (select 1 from public.partner_staff where profile_id = (select auth.uid()) and shop_id = v and (is_owner or can_manage_products)) then
    perform private.app_error('forbidden', 'products');
  end if;
  return v;
end;
$$;
revoke all on function private.product_editor_required() from public;

-- What the signed-in shop person may do (Business app).
create or replace function public.merchant_access()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('is_owner', ps.is_owner, 'can_manage_products', ps.is_owner or ps.can_manage_products)
    from public.partner_staff ps where ps.profile_id = (select auth.uid()) and ps.shop_id = private.partner_shop_required();
$$;

-- Owner: take product rights away from an agent (giving them is a request to Abiye).
create or replace function public.merchant_remove_product_access(p_profile uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop uuid := private.shop_owner_required();
begin
  update public.partner_staff set can_manage_products = false where profile_id = p_profile and shop_id = v_shop and not is_owner and can_manage_products;
  if not found then perform private.app_error('not_found'); end if;
  perform private.audit('shop_agent_products_removed', 'partner_shop', v_shop::text, null, null,
    jsonb_build_object('agent_user_id', private.member_of(p_profile), 'shop', (select name from public.partner_shops where id = v_shop)));
end;
$$;

-- ---------- locked bank accounts ----------
create or replace function private.payee_bank_locked()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Database maintenance (no signed-in user) and the Abiye finance office may change an account; nobody else.
  if (select auth.uid()) is not null and not private.has_permission('finance.payouts') then
    perform private.app_error('bank_locked');
  end if;
  return new;
end;
$$;
revoke all on function private.payee_bank_locked() from public;
drop trigger if exists payee_banks_locked on public.payee_banks;
create trigger payee_banks_locked before update on public.payee_banks for each row execute function private.payee_bank_locked();

-- ---------- requests ----------
create sequence if not exists private.partner_request_seq start 1001;

create table if not exists private.partner_requests (
  id             uuid primary key default gen_random_uuid(),
  number         bigint not null unique default nextval('private.partner_request_seq'),
  party          text not null check (party in ('courier', 'shop')),
  shop_id        uuid references public.partner_shops(id) on delete cascade,
  requested_by   uuid not null references public.profiles(id) on delete cascade,
  kind           text not null check (kind in ('bank_change', 'new_agent', 'product_access', 'other')),
  details        jsonb not null default '{}'::jsonb,
  message        text check (char_length(message) <= 1000),
  status         text not null default 'open' check (status in ('open', 'approved', 'rejected', 'closed')),
  decided_by     uuid references public.profiles(id),
  decided_at     timestamptz,
  decision_note  text check (char_length(decision_note) <= 1000),
  created_at     timestamptz not null default now(),
  check ((party = 'shop') = (shop_id is not null))
);
create index if not exists partner_requests_open_idx on private.partner_requests (status, created_at);
create index if not exists partner_requests_by_idx on private.partner_requests (requested_by, created_at desc);
alter table private.partner_requests enable row level security;
revoke all on private.partner_requests from public, anon, authenticated;
revoke all on sequence private.partner_request_seq from public, anon, authenticated;

-- Who is asking: a courier, or someone of a partner shop.
create or replace function private.request_party()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_staff public.partner_staff;
begin
  if exists (select 1 from public.profiles p join public.admin_roles r on r.id = p.role_id
              where p.id = v_uid and r.key = 'courier' and p.is_active and p.removed_at is null) and private.has_permission('deliveries.own') then
    return jsonb_build_object('party', 'courier');
  end if;
  select ps.* into v_staff from public.partner_staff ps join public.profiles p on p.id = ps.profile_id
   where ps.profile_id = v_uid and p.is_active and p.removed_at is null;
  if v_staff.shop_id is null or not private.has_permission('partner.own') then perform private.app_error('forbidden'); end if;
  return jsonb_build_object('party', 'shop', 'shop_id', v_staff.shop_id, 'is_owner', v_staff.is_owner);
end;
$$;
revoke all on function private.request_party() from public;

create or replace function private.request_kind_label(p_kind text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_kind when 'bank_change' then 'Bank account change' when 'new_agent' then 'New shop agent'
                     when 'product_access' then 'Product rights for an agent' else 'Question / other' end
$$;

-- Courier / shop app: send a request to Abiye.
create or replace function public.partner_request_create(p_kind text, p_details jsonb, p_message text)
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
  v_msg text := nullif(btrim(coalesce(p_message, '')), '');
  v_d jsonb := '{}'::jsonb;
  v_num text;
  v_email text;
  v_phone text;
  v_row private.partner_requests;
begin
  if p_kind not in ('bank_change', 'new_agent', 'product_access', 'other') then perform private.app_error('invalid_request', 'kind'); end if;
  if char_length(coalesce(v_msg, '')) > 1000 then perform private.app_error('invalid_request', 'message'); end if;
  if v_party = 'courier' and p_kind not in ('bank_change', 'other') then perform private.app_error('forbidden'); end if;
  if v_party = 'shop' and p_kind <> 'other' and not v_owner then perform private.app_error('forbidden'); end if;
  if (select count(*) from private.partner_requests where requested_by = v_uid and status = 'open') >= 5 then
    perform private.app_error('request_open', 'too many');
  end if;

  if p_kind = 'bank_change' then
    v_num := regexp_replace(btrim(coalesce(p_details ->> 'account_number', '')), '\s+', ' ', 'g');
    if char_length(btrim(coalesce(p_details ->> 'bank_name', ''))) not between 2 and 80
       or char_length(btrim(coalesce(p_details ->> 'account_holder', ''))) not between 2 and 120
       or v_num !~ '^[0-9][0-9 -]{4,32}[0-9]$' then
      perform private.app_error('invalid_request', 'bank');
    end if;
    if v_msg is null or char_length(v_msg) < 5 then perform private.app_error('invalid_request', 'reason'); end if;
    if exists (select 1 from private.partner_requests where kind = 'bank_change' and status = 'open'
                and party = v_party and (case when v_party = 'courier' then requested_by = v_uid else shop_id = v_shop end)) then
      perform private.app_error('request_open', 'bank');
    end if;
    v_d := jsonb_build_object('bank_name', btrim(p_details ->> 'bank_name'), 'account_holder', btrim(p_details ->> 'account_holder'), 'account_number', v_num);
  elsif p_kind = 'new_agent' then
    v_email := lower(btrim(coalesce(p_details ->> 'email', '')));
    v_phone := btrim(coalesce(p_details ->> 'phone', ''));
    if char_length(btrim(coalesce(p_details ->> 'first_name', ''))) not between 1 and 60 or char_length(btrim(coalesce(p_details ->> 'last_name', ''))) not between 1 and 60 then
      perform private.app_error('invalid_name');
    end if;
    if v_phone !~ '^\+251[79][0-9]{8}$' then perform private.app_error('invalid_phone'); end if;
    if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email) > 254 then perform private.app_error('invalid_request', 'email'); end if;
    if exists (select 1 from auth.users where lower(email) = v_email) then perform private.app_error('invalid_request', 'email taken'); end if;
    if exists (select 1 from private.partner_requests where kind = 'new_agent' and status = 'open' and lower(details ->> 'email') = v_email) then
      perform private.app_error('request_open', 'agent');
    end if;
    if private.shop_team_full(v_shop) then perform private.app_error('invalid_request', 'too many agents'); end if;
    v_d := jsonb_build_object('first_name', btrim(p_details ->> 'first_name'), 'last_name', btrim(p_details ->> 'last_name'),
                              'phone', v_phone, 'email', v_email, 'can_manage_products', coalesce((p_details ->> 'can_manage_products')::boolean, false));
  elsif p_kind = 'product_access' then
    if coalesce(p_details ->> 'profile_id', '') !~ '^[0-9a-fA-F-]{36}$'
       or not exists (select 1 from public.partner_staff where profile_id = (p_details ->> 'profile_id')::uuid and shop_id = v_shop and not is_owner and not can_manage_products) then
      perform private.app_error('not_found');
    end if;
    if exists (select 1 from private.partner_requests where kind = 'product_access' and status = 'open' and details ->> 'profile_id' = p_details ->> 'profile_id') then
      perform private.app_error('request_open', 'products');
    end if;
    v_d := jsonb_build_object('profile_id', (p_details ->> 'profile_id')::uuid,
                              'name', (select full_name from public.profiles where id = (p_details ->> 'profile_id')::uuid));
  else
    if v_msg is null or char_length(v_msg) < 5 then perform private.app_error('invalid_request', 'message'); end if;
  end if;

  insert into private.partner_requests (party, shop_id, requested_by, kind, details, message)
  values (v_party, v_shop, v_uid, p_kind, v_d, v_msg) returning * into v_row;
  perform private.audit('partner_request_created', 'partner_request', v_row.id::text, null, null,
    jsonb_build_object('number', 'RQ-' || v_row.number, 'kind', p_kind, 'party', v_party, 'by_user_id', private.member_of(v_uid),
                       'shop', (select name from public.partner_shops where id = v_shop)));
  perform private.enqueue_notification('partner_request', 'partner_request:' || v_row.id || ':new',
    jsonb_build_object('number', 'RQ-' || v_row.number, 'kind', private.request_kind_label(p_kind), 'step', 'new', 'party', v_party,
                       'name', (select full_name from public.profiles where id = v_uid), 'user_id', private.member_of(v_uid),
                       'shop', (select name from public.partner_shops where id = v_shop)));
  return jsonb_build_object('id', v_row.id, 'number', 'RQ-' || v_row.number);
end;
$$;

-- What the requester (or the shop owner) sees: never a full new account number.
create or replace function private.request_public_details(p_kind text, p_details jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case when p_kind = 'bank_change' then private.mask_bank(p_details) else p_details - 'profile_id' end
$$;

create or replace function public.my_partner_requests()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_who jsonb := private.request_party();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', r.id, 'number', 'RQ-' || r.number, 'kind', r.kind, 'kind_label', private.request_kind_label(r.kind),
      'details', private.request_public_details(r.kind, r.details), 'message', r.message, 'status', r.status,
      'decision_note', r.decision_note, 'decided_at', r.decided_at, 'created_at', r.created_at,
      'by', (select full_name from public.profiles where id = r.requested_by), 'mine', r.requested_by = v_uid)
      order by r.created_at desc)
    from (select * from private.partner_requests r
           where case when v_who ->> 'party' = 'courier' then r.requested_by = v_uid
                      when (v_who ->> 'is_owner')::boolean then r.shop_id = (v_who ->> 'shop_id')::uuid
                      else r.requested_by = v_uid end
           order by r.created_at desc limit 100) r), '[]'::jsonb);
end;
$$;

-- ---------- Abiye office ----------
create or replace function private.request_permission(p_kind text, p_party text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when p_kind = 'bank_change' then 'finance.payouts'
              when p_kind in ('new_agent', 'product_access') then 'partners.manage'
              when p_party = 'courier' then 'couriers.manage' else 'partners.manage' end
$$;

create or replace function public.admin_partner_requests(p_open boolean default true)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (private.has_permission('finance.payouts') or private.has_permission('partners.manage') or private.has_permission('couriers.manage')) then
    perform private.app_error('forbidden');
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', r.id, 'number', 'RQ-' || r.number, 'party', r.party, 'kind', r.kind, 'kind_label', private.request_kind_label(r.kind),
      'details', r.details, 'message', r.message, 'status', r.status, 'decision_note', r.decision_note,
      'decided_at', r.decided_at, 'decided_by', (select full_name from public.profiles where id = r.decided_by), 'created_at', r.created_at,
      'requester', (select full_name from public.profiles where id = r.requested_by), 'requester_id', private.member_of(r.requested_by),
      'requester_phone', (select phone from public.profiles where id = r.requested_by),
      'shop', (select name from public.partner_shops where id = r.shop_id), 'shop_id', r.shop_id,
      'current_bank', case when r.kind = 'bank_change' then (select jsonb_build_object('bank_name', b.bank_name, 'account_holder', b.account_holder,
                         'account_number', b.account_number, 'updated_at', b.updated_at) from public.payee_banks b
                         where b.party = r.party and b.ref_id = coalesce(r.shop_id, r.requested_by)) end)
      order by r.created_at)
    from (select * from private.partner_requests r
           where (r.status = 'open') = coalesce(p_open, true)
             and private.has_permission(private.request_permission(r.kind, r.party))
           order by r.created_at desc limit 300) r), '[]'::jsonb);
end;
$$;

-- New agent: checks before the sign-in account is created (by the app, with the secret key).
create or replace function public.admin_agent_request_check(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v private.partner_requests;
begin
  perform private.require_permission('partners.manage');
  select * into v from private.partner_requests where id = p_id and kind = 'new_agent' and status = 'open';
  if v.id is null then perform private.app_error('not_found'); end if;
  if private.shop_team_full(v.shop_id) then perform private.app_error('invalid_request', 'too many agents'); end if;
  if exists (select 1 from auth.users where lower(email) = lower(v.details ->> 'email')) then perform private.app_error('invalid_request', 'email taken'); end if;
  return jsonb_build_object('email', lower(v.details ->> 'email'), 'full_name', (v.details ->> 'first_name') || ' ' || (v.details ->> 'last_name'));
end;
$$;

create or replace function public.admin_partner_request_decide(p_id uuid, p_approve boolean, p_note text, p_user uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v private.partner_requests;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_status text;
  v_end text;
  v_shop_name text;
  v_ref uuid;
  v_title text;
begin
  select * into v from private.partner_requests where id = p_id for update;
  if v.id is null then perform private.app_error('not_found'); end if;
  perform private.require_permission(private.request_permission(v.kind, v.party));
  if v.status <> 'open' then perform private.app_error('already_reviewed'); end if;
  if char_length(coalesce(v_note, '')) > 1000 then perform private.app_error('invalid_request', 'note'); end if;
  if (not coalesce(p_approve, false) or v.kind = 'other') and char_length(coalesce(v_note, '')) < 3 then perform private.app_error('note_required'); end if;
  v_shop_name := (select name from public.partner_shops where id = v.shop_id);
  v_status := case when not coalesce(p_approve, false) then 'rejected' when v.kind = 'other' then 'closed' else 'approved' end;

  if v_status = 'approved' and v.kind = 'bank_change' then
    v_ref := coalesce(v.shop_id, v.requested_by);
    insert into public.payee_banks (party, ref_id, bank_name, account_holder, account_number, updated_by)
    values (v.party, v_ref, v.details ->> 'bank_name', v.details ->> 'account_holder', v.details ->> 'account_number', v_uid)
    on conflict (party, ref_id) do update set bank_name = excluded.bank_name, account_holder = excluded.account_holder,
      account_number = excluded.account_number, updated_by = v_uid, updated_at = now();
    v_end := right(regexp_replace(v.details ->> 'account_number', '\D', '', 'g'), 4);
    perform private.audit('payee_bank_set', case when v.party = 'shop' then 'partner_shop' else 'profiles' end, v_ref::text, null, null,
      jsonb_build_object('party', v.party, 'by', 'admin_request', 'request', 'RQ-' || v.number, 'bank', v.details ->> 'bank_name', 'account_ending', v_end,
                         'name', coalesce(v_shop_name, (select full_name from public.profiles where id = v.requested_by))));
    if v.party = 'shop' then
      perform private.enqueue_customer_email('shop_bank_changed', 'shop_bank:' || v.shop_id || ':' || ps.profile_id || ':' || extract(epoch from clock_timestamp())::text,
                ps.profile_id, jsonb_build_object('shop', v_shop_name, 'bank', v.details ->> 'bank_name', 'account_ending', v_end, 'changed_by', 'the Abiye office (request RQ-' || v.number || ')'))
        from public.partner_staff ps join public.profiles p on p.id = ps.profile_id
       where ps.shop_id = v.shop_id and ps.is_owner and p.is_active and p.removed_at is null;
    end if;
  elsif v_status = 'approved' and v.kind = 'new_agent' then
    if p_user is null or not exists (select 1 from auth.users where id = p_user and lower(email) = lower(v.details ->> 'email') and created_at > now() - interval '10 minutes') then
      perform private.app_error('user_not_found');
    end if;
    if exists (select 1 from public.profiles where id = p_user) then perform private.app_error('invalid_request', 'account in use'); end if;
    if private.shop_team_full(v.shop_id) then perform private.app_error('invalid_request', 'too many agents'); end if;
    insert into public.profiles (id, full_name, phone, role_id, created_by)
    select p_user, (v.details ->> 'first_name') || ' ' || (v.details ->> 'last_name'), v.details ->> 'phone', r.id, v_uid from public.admin_roles r where r.key = 'partner';
    insert into public.partner_staff (profile_id, shop_id, can_manage_products) values (p_user, v.shop_id, coalesce((v.details ->> 'can_manage_products')::boolean, false));
    perform private.audit('shop_agent_added', 'partner_shop', v.shop_id::text, null, null,
      jsonb_build_object('agent_user_id', private.member_of(p_user), 'name', (v.details ->> 'first_name') || ' ' || (v.details ->> 'last_name'),
                         'shop', v_shop_name, 'request', 'RQ-' || v.number, 'can_manage_products', coalesce((v.details ->> 'can_manage_products')::boolean, false)));
  elsif v_status = 'approved' and v.kind = 'product_access' then
    update public.partner_staff set can_manage_products = true where profile_id = (v.details ->> 'profile_id')::uuid and shop_id = v.shop_id and not is_owner;
    if not found then perform private.app_error('not_found'); end if;
    perform private.audit('shop_agent_products_given', 'partner_shop', v.shop_id::text, null, null,
      jsonb_build_object('agent_user_id', private.member_of((v.details ->> 'profile_id')::uuid), 'shop', v_shop_name, 'request', 'RQ-' || v.number));
  end if;

  update private.partner_requests set status = v_status, decided_by = v_uid, decided_at = now(), decision_note = v_note where id = v.id;
  perform private.audit('partner_request_' || v_status, 'partner_request', v.id::text, null, null,
    jsonb_build_object('number', 'RQ-' || v.number, 'kind', v.kind, 'party', v.party, 'shop', v_shop_name, 'requester_user_id', private.member_of(v.requested_by)));
  perform private.enqueue_notification('partner_request', 'partner_request:' || v.id || ':' || v_status,
    jsonb_build_object('number', 'RQ-' || v.number, 'kind', private.request_kind_label(v.kind), 'step', v_status, 'party', v.party,
                       'name', (select full_name from public.profiles where id = v.requested_by), 'user_id', private.member_of(v.requested_by),
                       'shop', v_shop_name, 'by', (select full_name from public.profiles where id = v_uid)));
  v_title := 'Request RQ-' || v.number || ' ' || case v_status when 'approved' then 'approved' when 'rejected' then 'not approved' else 'answered' end;
  if v.party = 'courier' then
    perform private.notify_courier(v.requested_by, 'message', v_title,
      private.request_kind_label(v.kind) || case when v_note is not null then ': ' || v_note else '' end, null);
  else
    perform private.enqueue_customer_email('partner_request_decided', 'partner_request:' || v.id || ':decided', v.requested_by,
      jsonb_build_object('number', 'RQ-' || v.number, 'kind', private.request_kind_label(v.kind), 'status', v_status, 'note', v_note, 'shop', v_shop_name));
  end if;
  return jsonb_build_object('number', 'RQ-' || v.number, 'status', v_status);
end;
$$;

-- ---------- product editing: owner + agents with product rights (stock stays open to everyone in the shop) ----------

create or replace function public.merchant_create_product(p jsonb, p_stock integer)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop uuid := private.product_editor_required();
  f jsonb := private.merchant_product_fields(p);
  v_slug text;
  v_id uuid;
begin
  if p_stock is null or p_stock < 0 or p_stock > 100000 then perform private.app_error('invalid_request', 'stock'); end if;
  v_slug := btrim(left(btrim(regexp_replace(lower(f ->> 'name_en'), '[^a-z0-9]+', '-', 'g'), '-'), 60), '-');
  v_slug := coalesce(nullif(v_slug, ''), 'item') || '-' || substr(md5(gen_random_uuid()::text), 1, 6);
  insert into public.products (slug, sku, name_en, name_am, description_en, description_am, brand, category_id, price_etb, sale_price_etb,
                               stock_quantity, track_inventory, status, shop_id, review_status, submitted_at, created_by, updated_by)
  values (v_slug, 'S-' || upper(substr(md5(gen_random_uuid()::text), 1, 10)), f ->> 'name_en', f ->> 'name_am', f ->> 'description_en',
          f ->> 'description_am', f ->> 'brand', (f ->> 'category_id')::uuid, (f ->> 'price_etb')::numeric, (f ->> 'sale_price_etb')::numeric,
          p_stock, true, 'draft', v_shop, 'pending', now(), auth.uid(), auth.uid())
  returning id into v_id;
  perform private.audit('merchant_product_submitted', 'product', v_id::text, null, null,
    jsonb_build_object('shop_id', v_shop, 'name', f ->> 'name_en', 'price_etb', f ->> 'price_etb'));
  return v_id;
end;
$$;

create or replace function public.merchant_update_product(p_id uuid, p jsonb)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop uuid := private.product_editor_required();
  f jsonb := private.merchant_product_fields(p);
  r public.products;
begin
  select * into r from public.products where id = p_id and shop_id = v_shop and status <> 'archived' for update;
  if r.id is null then perform private.app_error('not_found'); end if;
  if r.approved_at is null then
    update public.products set name_en = f ->> 'name_en', name_am = f ->> 'name_am', description_en = f ->> 'description_en',
           description_am = f ->> 'description_am', brand = f ->> 'brand', category_id = (f ->> 'category_id')::uuid,
           price_etb = (f ->> 'price_etb')::numeric, sale_price_etb = (f ->> 'sale_price_etb')::numeric,
           review_status = 'pending', review_note = null, submitted_at = now(), updated_by = auth.uid()
     where id = p_id;
    perform private.audit('merchant_product_submitted', 'product', p_id::text, null, null, jsonb_build_object('shop_id', v_shop, 'resent', true));
    return 'submitted';
  end if;
  insert into public.product_change_requests (product_id, shop_id, changes)
  values (p_id, v_shop, f)
  on conflict (product_id) where status = 'pending' do update set changes = excluded.changes, updated_at = now(), submitted_by = auth.uid();
  perform private.audit('merchant_change_submitted', 'product', p_id::text, null, null, jsonb_build_object('shop_id', v_shop));
  return 'change_requested';
end;
$$;

create or replace function public.merchant_set_product_state(p_id uuid, p_state text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop uuid := private.product_editor_required();
  r public.products;
begin
  select * into r from public.products where id = p_id and shop_id = v_shop for update;
  if r.id is null or r.status = 'archived' then perform private.app_error('not_found'); end if;
  if p_state = 'listed' then
    if r.review_status <> 'approved' then perform private.app_error('invalid_request', 'not approved'); end if;
    update public.products set status = 'active', updated_by = auth.uid() where id = p_id;
  elsif p_state = 'hidden' then
    update public.products set status = 'draft', updated_by = auth.uid() where id = p_id;
  elsif p_state = 'removed' then
    update public.products set status = 'archived', updated_by = auth.uid() where id = p_id;
    update public.product_change_requests set status = 'rejected', review_note = 'Removed by the shop', reviewed_at = now()
     where product_id = p_id and status = 'pending';
  else
    perform private.app_error('invalid_request');
  end if;
  perform private.audit('merchant_product_' || p_state, 'product', p_id::text, null, null, jsonb_build_object('shop_id', v_shop));
end;
$$;

create or replace function public.merchant_add_image(p_product uuid, p_path text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop uuid := private.product_editor_required();
  v_n integer;
  v_id uuid;
begin
  if not exists (select 1 from public.products where id = p_product and shop_id = v_shop and status <> 'archived') then
    perform private.app_error('not_found');
  end if;
  if p_path !~ ('^shops/' || v_shop::text || '/' || p_product::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$') then
    perform private.app_error('invalid_request', 'path');
  end if;
  select count(*) into v_n from public.product_images where product_id = p_product;
  if v_n >= 8 then perform private.app_error('invalid_request', 'too many photos'); end if;
  insert into public.product_images (product_id, storage_path, sort_order, is_primary, approved)
  values (p_product, p_path, v_n, v_n = 0, false)
  returning id into v_id;
  -- A photo for a live product shows up in the approval list as a change.
  if exists (select 1 from public.products where id = p_product and approved_at is not null) then
    insert into public.product_change_requests (product_id, shop_id) values (p_product, v_shop)
    on conflict (product_id) where status = 'pending' do update set updated_at = now();
  end if;
  return v_id;
end;
$$;

create or replace function public.merchant_remove_image(p_image uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop uuid := private.product_editor_required();
  i public.product_images;
begin
  select pi.* into i from public.product_images pi join public.products p on p.id = pi.product_id
   where pi.id = p_image and p.shop_id = v_shop for update of pi;
  if i.id is null then perform private.app_error('not_found'); end if;
  if i.approved and exists (select 1 from public.products where id = i.product_id and status = 'active')
     and not exists (select 1 from public.product_images where product_id = i.product_id and approved and id <> i.id) then
    perform private.app_error('invalid_request', 'last photo');
  end if;
  delete from public.product_images where id = p_image;
  if i.is_primary then
    update public.product_images set is_primary = true
     where id = (select id from public.product_images where product_id = i.product_id order by approved desc, sort_order limit 1);
  end if;
  -- A pending "new photos only" change with no new photos left is dropped.
  delete from public.product_change_requests r
   where r.product_id = i.product_id and r.status = 'pending' and r.changes = '{}'::jsonb
     and not exists (select 1 from public.product_images x where x.product_id = i.product_id and not x.approved);
  return i.storage_path;
end;
$$;

-- ---------- owners no longer add agents themselves ----------
revoke all on function public.merchant_prepare_agent(text, text) from public, anon, authenticated;
revoke all on function public.merchant_add_agent(uuid, uuid) from public, anon, authenticated;

-- Team list: product rights.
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
             'product_request_open', exists (select 1 from private.partner_requests r where r.kind = 'product_access' and r.status = 'open' and r.details ->> 'profile_id' = p.id::text))
             order by ps.is_owner desc, p.is_active desc, p.full_name)
      from public.partner_staff ps join public.profiles p on p.id = ps.profile_id join auth.users u on u.id = p.id
     where ps.shop_id = v_shop and p.removed_at is null), '[]'::jsonb);
end;
$$;

-- Telegram: requests go to the security & admin group (like internal requests).
CREATE OR REPLACE FUNCTION private.telegram_group(p_event text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select case
    when p_event in ('security_event', 'security_alert', 'admin_action', 'security_test', 'promotion_alert', 'account_pending', 'delivery_pin_alert', 'document_expiry', 'internal_ticket', 'partner_request') then 'security'
    when p_event in ('low_stock', 'out_of_stock', 'stock_test') then 'stock'
    when p_event in ('receipt_record', 'receipts_test', 'excel_export') then 'receipts'
    when p_event in ('printing_document', 'printing_test') then 'printing'
    when p_event in ('delivery_update', 'delivery_test') then 'delivery'
    when p_event in ('support_ticket', 'support_reply', 'support_rating', 'support_test') then 'support'
    when p_event in ('shop_order_paid', 'shop_telegram_test', 'shop_telegram_linked', 'shop_telegram_group_removed') then 'shops'
    else 'orders'
  end
$function$;

revoke all on function public.merchant_access() from public, anon;
revoke all on function public.merchant_remove_product_access(uuid) from public, anon;
revoke all on function public.partner_request_create(text, jsonb, text) from public, anon;
revoke all on function public.my_partner_requests() from public, anon;
revoke all on function public.admin_partner_requests(boolean) from public, anon;
revoke all on function public.admin_agent_request_check(uuid) from public, anon;
revoke all on function public.admin_partner_request_decide(uuid, boolean, text, uuid) from public, anon;
revoke all on function public.merchant_team() from public, anon;
grant execute on function public.merchant_access() to authenticated;
grant execute on function public.merchant_remove_product_access(uuid) to authenticated;
grant execute on function public.partner_request_create(text, jsonb, text) to authenticated;
grant execute on function public.my_partner_requests() to authenticated;
grant execute on function public.admin_partner_requests(boolean) to authenticated;
grant execute on function public.admin_agent_request_check(uuid) to authenticated;
grant execute on function public.admin_partner_request_decide(uuid, boolean, text, uuid) to authenticated;
grant execute on function public.merchant_team() to authenticated;
revoke all on function private.request_party() from public;
revoke all on function private.request_public_details(text, jsonb) from public;
revoke all on function private.request_permission(text, text) from public;
revoke all on function private.request_kind_label(text) from public;

-- ------------------------------------------------------------ Admin: give / remove an agent's product rights directly
create or replace function public.admin_set_product_access(p_profile uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop uuid;
begin
  perform private.require_permission('partners.manage');
  update public.partner_staff set can_manage_products = coalesce(p_on, false)
   where profile_id = p_profile and not is_owner returning shop_id into v_shop;
  if v_shop is null then perform private.app_error('not_found'); end if;
  perform private.audit(case when p_on then 'shop_agent_products_given' else 'shop_agent_products_removed' end, 'partner_shop', v_shop::text, null, null,
    jsonb_build_object('staff_user_id', private.member_of(p_profile), 'shop', (select name from public.partner_shops where id = v_shop), 'by', 'admin'));
end;
$$;

drop function if exists public.admin_partner_staff();
create function public.admin_partner_staff()
returns table (id uuid, member_id text, full_name text, email text, is_active boolean, shop_id uuid, shop text, is_owner boolean, can_manage_products boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_permission('partners.manage');
  return query
    select p.id, private.member_of(p.id), p.full_name, u.email::text, p.is_active, ps.shop_id, s.name, coalesce(ps.is_owner, false),
           coalesce(ps.is_owner or ps.can_manage_products, false)
      from public.profiles p
      join public.admin_roles r on r.id = p.role_id and r.key = 'partner'
      join auth.users u on u.id = p.id
      left join public.partner_staff ps on ps.profile_id = p.id
      left join public.partner_shops s on s.id = ps.shop_id
     where p.removed_at is null
     order by s.name nulls first, ps.is_owner desc, p.full_name;
end;
$$;

revoke all on function public.admin_set_product_access(uuid, boolean) from public, anon;
revoke all on function public.admin_partner_staff() from public, anon;
grant execute on function public.admin_set_product_access(uuid, boolean) to authenticated;
grant execute on function public.admin_partner_staff() to authenticated;
