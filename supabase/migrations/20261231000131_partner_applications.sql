-- 0131: "Sell on Abiye" / "Deliver with Abiye" applications from the public website.
--   * public.partner_applications (AP-1001…): a shop or courier application with contact details, city and a few
--     questions. Saved only by the website server (public.submit_partner_application, service_role) after its own
--     validation and rate limits; one open application per phone and kind.
--   * Staff read them under Admin → Applications: shop applications need partners.manage, courier applications
--     couriers.manage. admin_review_application sets the status (new → contacted → approved / rejected) and a
--     note; admin_delete_application removes one (personal data). Both are recorded in the activity log.
--   * A new application is announced in the Security & admin Telegram group (number, kind, city — no name or phone).
-- Re-runnable.

create sequence if not exists private.partner_application_seq start 1001;

create table if not exists public.partner_applications (
  id              uuid primary key default gen_random_uuid(),
  number          text not null unique default ('AP-' || nextval('private.partner_application_seq')),
  kind            text not null check (kind in ('shop', 'courier')),
  full_name       text not null check (char_length(btrim(full_name)) between 2 and 120),
  phone           text not null check (phone ~ '^\+251[79][0-9]{8}$'),
  email           text check (email is null or (char_length(email) <= 254 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  city            text not null check (char_length(btrim(city)) between 2 and 60),
  business_name   text check (business_name is null or char_length(btrim(business_name)) between 2 and 120),
  products        text check (products is null or char_length(products) <= 500),
  has_licence     boolean not null default false,
  vehicle         text check (vehicle is null or vehicle in ('motorbike', 'car', 'bicycle', 'on_foot', 'other')),
  message         text check (message is null or char_length(message) <= 1000),
  locale          text not null default 'en' check (locale in ('en', 'am')),
  status          text not null default 'new' check (status in ('new', 'contacted', 'approved', 'rejected')),
  staff_note      text check (staff_note is null or char_length(staff_note) <= 1000),
  reviewed_by     uuid references public.profiles(id) on delete set null,
  reviewed_at     timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint partner_applications_shop_name check (kind <> 'shop' or business_name is not null),
  constraint partner_applications_courier_vehicle check (kind <> 'courier' or vehicle is not null)
);
create index if not exists partner_applications_kind_status_idx on public.partner_applications (kind, status, created_at desc);
create index if not exists partner_applications_phone_idx on public.partner_applications (phone, kind);
drop trigger if exists partner_applications_updated_at on public.partner_applications;
create trigger partner_applications_updated_at before update on public.partner_applications
  for each row execute function private.set_updated_at();

alter table public.partner_applications enable row level security;
revoke all on public.partner_applications from anon, authenticated;
grant select on public.partner_applications to authenticated;
drop policy if exists partner_applications_staff_read on public.partner_applications;
create policy partner_applications_staff_read on public.partner_applications for select to authenticated using (
  (kind = 'shop' and (select private.has_permission('partners.manage')))
  or (kind = 'courier' and (select private.has_permission('couriers.manage')))
);

-- ---- Submit (website server only, after validation and rate limits)
create or replace function public.submit_partner_application(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind  text := p ->> 'kind';
  v_phone text := btrim(coalesce(p ->> 'phone', ''));
  v_row   public.partner_applications;
begin
  if v_kind is null or v_kind not in ('shop', 'courier') then perform private.app_error('invalid_request', 'kind'); end if;
  if v_phone !~ '^\+251[79][0-9]{8}$' then perform private.app_error('invalid_phone', null); end if;
  if exists (select 1 from public.partner_applications
             where phone = v_phone and kind = v_kind and status in ('new', 'contacted')) then
    perform private.app_error('application_exists', null);
  end if;
  begin
    insert into public.partner_applications (kind, full_name, phone, email, city, business_name, products, has_licence, vehicle, message, locale)
    values (v_kind, btrim(p ->> 'full_name'), v_phone, nullif(lower(btrim(coalesce(p ->> 'email', ''))), ''), btrim(p ->> 'city'),
            case when v_kind = 'shop' then nullif(btrim(coalesce(p ->> 'business_name', '')), '') end,
            case when v_kind = 'shop' then nullif(btrim(coalesce(p ->> 'products', '')), '') end,
            coalesce((p ->> 'has_licence')::boolean, false),
            case when v_kind = 'courier' then p ->> 'vehicle' end,
            nullif(btrim(coalesce(p ->> 'message', '')), ''),
            case when p ->> 'locale' = 'am' then 'am' else 'en' end)
    returning * into v_row;
  exception when check_violation or not_null_violation or invalid_text_representation then
    perform private.app_error('invalid_request', sqlerrm);
  end;
  perform private.enqueue_notification('partner_application', 'partner_application:' || v_row.id,
    jsonb_build_object('number', v_row.number, 'kind', v_row.kind, 'city', v_row.city, 'business_name', v_row.business_name,
                       'vehicle', v_row.vehicle, 'has_licence', v_row.has_licence, 'at', v_row.created_at), null, null);
  return jsonb_build_object('number', v_row.number);
end;
$$;
revoke all on function public.submit_partner_application(jsonb) from public, anon, authenticated;
grant execute on function public.submit_partner_application(jsonb) to service_role;

-- ---- Review (staff with the matching permission)
create or replace function private.require_application_access(p_kind text)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not ((p_kind = 'shop' and private.has_permission('partners.manage'))
          or (p_kind = 'courier' and private.has_permission('couriers.manage'))) then
    perform private.app_error('forbidden', null);
  end if;
end;
$$;
revoke all on function private.require_application_access(text) from public, anon, authenticated;

create or replace function public.admin_review_application(p_id uuid, p_status text, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old public.partner_applications;
  v_new public.partner_applications;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  select * into v_old from public.partner_applications where id = p_id for update;
  if not found then perform private.app_error('not_found', null); end if;
  perform private.require_application_access(v_old.kind);
  if p_status is null or p_status not in ('new', 'contacted', 'approved', 'rejected') then perform private.app_error('invalid_request', 'status'); end if;
  if char_length(coalesce(v_note, '')) > 1000 then perform private.app_error('invalid_request', 'note'); end if;
  update public.partner_applications
     set status = p_status, staff_note = v_note, reviewed_by = auth.uid(), reviewed_at = now()
   where id = p_id returning * into v_new;
  perform private.audit('application_reviewed', 'partner_application', v_new.number,
    jsonb_build_object('status', v_old.status), jsonb_build_object('status', v_new.status, 'note', v_new.staff_note),
    jsonb_build_object('kind', v_new.kind));
end;
$$;
revoke all on function public.admin_review_application(uuid, text, text) from public, anon;
grant execute on function public.admin_review_application(uuid, text, text) to authenticated, service_role;

create or replace function public.admin_delete_application(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.partner_applications;
begin
  select * into v from public.partner_applications where id = p_id for update;
  if not found then perform private.app_error('not_found', null); end if;
  perform private.require_application_access(v.kind);
  delete from public.partner_applications where id = p_id;
  -- Only the number, kind and status are kept in the log (no personal details).
  perform private.audit('application_deleted', 'partner_application', v.number,
    jsonb_build_object('status', v.status), null, jsonb_build_object('kind', v.kind));
end;
$$;
revoke all on function public.admin_delete_application(uuid) from public, anon;
grant execute on function public.admin_delete_application(uuid) to authenticated, service_role;

-- ---- Telegram: new applications go to the Security & admin group
CREATE OR REPLACE FUNCTION private.telegram_group(p_event text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select case
    when p_event in ('security_event', 'security_alert', 'admin_action', 'security_test', 'promotion_alert', 'account_pending', 'delivery_pin_alert', 'document_expiry', 'internal_ticket', 'partner_request', 'ticket_level', 'partner_application') then 'security'
    when p_event in ('low_stock', 'out_of_stock', 'stock_test') then 'stock'
    when p_event in ('receipt_record', 'receipts_test', 'excel_export') then 'receipts'
    when p_event in ('delivery_update', 'delivery_test') then 'delivery'
    when p_event in ('support_ticket', 'support_reply', 'support_rating', 'support_test') then 'support'
    when p_event in ('shop_order_paid', 'shop_telegram_test', 'shop_telegram_linked', 'shop_telegram_group_removed') then 'shops'
    else 'orders'
  end
$function$;
