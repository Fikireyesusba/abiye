-- =============================================================================
-- 0098 APP USERS (customers, couriers, shop staff) + PERMISSIONS SECTION
--   * New permission app_users.manage ("App users: see and manage customers, couriers and shop staff"):
--     the Super Admin has it; give it to others (e.g. Engineering) by hand under Permissions → Per person.
--   * Holders see everything an app user sees in their app (read-only mirror) and manage the account:
--     details, access, password / two-step, sign-out everywhere, duty and cities, phone-alert devices,
--     notifications, shop link, wallet / earnings corrections (with a reason) and delete (no orders only).
--   * The permission works ONLY on app users: private.require_user_permission(target, permission) lets an
--     app_users.manage holder through when the target is a customer (no staff profile), a courier or a
--     shop-staff account — never for internal staff. Every change is recorded as the staff member.
--   * Existing admin functions that act on one person accept that scoped check (patched below from their
--     installed definition, so nothing else in them changes).
-- =============================================================================

insert into public.admin_permissions (key, description)
values ('app_users.manage', 'App users: see and manage customers, couriers and shop staff')
on conflict (key) do nothing;
insert into public.role_permissions (role_id, permission_key)
select id, 'app_users.manage' from public.admin_roles where key = 'super_admin' on conflict do nothing;

-- What kind of app user someone is: 'customer' (no staff profile), 'courier', 'shop' — null for internal staff.
create or replace function private.app_user_kind(p_user uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_user is null then null
    when exists (select 1 from public.profiles p where p.id = p_user) then
      (select case r.key when 'courier' then 'courier' when 'partner' then 'shop' end
         from public.profiles p join public.admin_roles r on r.id = p.role_id where p.id = p_user)
    when exists (select 1 from auth.users u where u.id = p_user) then 'customer'
  end
$$;
revoke all on function private.app_user_kind(uuid) from public, anon, authenticated;

-- The permission check of functions that act on one person: the usual permission, or app_users.manage when
-- that person is an app user (customer / courier / shop staff). Internal staff always need the usual one.
create or replace function private.require_user_permission(p_user uuid, p_permission text)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.has_permission(p_permission)
     and private.has_permission('app_users.manage')
     and private.app_user_kind(p_user) is not null
     and p_user is distinct from (select auth.uid()) then
    if private.screen_locked() then perform private.app_error('screen_locked'); end if;
    return;
  end if;
  perform private.require_permission(p_permission);
end;
$$;
revoke all on function private.require_user_permission(uuid, text) from public, anon;
grant execute on function private.require_user_permission(uuid, text) to authenticated, service_role;

-- Creating an account: app_users.manage may create couriers and shop staff only.
create or replace function private.require_role_permission(p_role_key text)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.has_permission('staff.manage') and private.has_permission('app_users.manage') and p_role_key in ('courier', 'partner') then
    if private.screen_locked() then perform private.app_error('screen_locked'); end if;
    return;
  end if;
  perform private.require_permission('staff.manage');
end;
$$;
revoke all on function private.require_role_permission(text) from public, anon;
grant execute on function private.require_role_permission(text) to authenticated, service_role;

-- Patch the installed functions: swap their permission check for the scoped one (fails loudly if a check moved).
do $$
declare
  r record;
  v_def text;
  v_new text;
begin
  for r in select * from (values
    ('public.admin_customer_accounts(text, integer, uuid)', 'customers.view',    'p_user_id'),
    ('public.admin_customer_activity(uuid, integer)',        'customers.view',    '$1'),
    ('public.admin_set_customer_active(uuid, boolean, text)','customers.manage',  '$1'),
    ('public.admin_update_customer_details(uuid, text, text, text, date, text)', 'customers.manage', '$1'),
    ('public.admin_temporary_password(uuid)',                'customers.manage',  '$1'),
    ('public.admin_log_customer_action(uuid, text, jsonb)',  'customers.manage',  '$1'),
    ('public.admin_prepare_customer_delete(uuid)',           'customers.manage',  '$1'),
    ('public.admin_adjust_wallet(uuid, numeric, text)',      'wallet.adjust',     '$1'),
    ('public.admin_update_courier(uuid, jsonb)',             'couriers.manage',   '$1'),
    ('public.admin_set_partner_staff(uuid, uuid)',           'partners.manage',   '$1'),
    ('public.admin_update_staff_details(uuid, text, text, date, text)', 'staff.manage', '$1'),
    ('public.admin_save_staff_hr(uuid, jsonb)',              'staff.manage',      '$1'),
    ('public.admin_log_mfa_reset(uuid)',                     'staff.manage',      '$1'),
    ('public.admin_remove_staff(uuid)',                      'staff.manage',      '$1'),
    ('public.admin_sign_out_user(uuid)',                     'security.manage',   '$1'),
    ('public.admin_set_duty(uuid, boolean)',                 'staff.duty_manage', '$1')
  ) as t(fn, perm, arg)
  loop
    v_def := pg_get_functiondef(r.fn::regprocedure);
    v_new := replace(v_def, format('private.require_permission(%L)', r.perm), format('private.require_user_permission(%s, %L)', r.arg, r.perm));
    if v_new = v_def then
      -- Already patched (this file run before): nothing to do. Otherwise the check moved: stop.
      if position('private.require_user_permission(' in v_def) > 0 then continue; end if;
      raise exception '0098: permission check not found in %', r.fn;
    end if;
    execute v_new;
  end loop;

  v_def := pg_get_functiondef('public.admin_create_staff_profile(uuid, text, text)'::regprocedure);
  v_new := replace(v_def, 'private.require_permission(''staff.manage'')', 'private.require_role_permission(p_role_key)');
  if v_new <> v_def then
    execute v_new;
  elsif position('private.require_role_permission(' in v_def) = 0 then
    raise exception '0098: permission check not found in admin_create_staff_profile';
  end if;
end;
$$;

-- ---------------------------------------------------------------- lists
-- App users of one kind ('customer' | 'courier' | 'shop'), searchable by name, User ID, email or phone.
create or replace function public.admin_app_users(p_kind text, p_search text default null, p_limit integer default 200, p_offset integer default 0)
returns table (id uuid, member_id text, full_name text, email text, phone text, is_active boolean, created_at timestamptz,
               last_sign_in_at timestamptz, info text, total bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_q text := nullif(btrim(coalesce(p_search, '')), '');
  v_limit integer := greatest(1, least(coalesce(p_limit, 200), 500));
  v_offset integer := greatest(0, coalesce(p_offset, 0));
begin
  perform private.require_permission('app_users.manage');
  if p_kind = 'customer' then
    return query
      select u.id, c.member_id, c.full_name, u.email::text, c.phone, c.deactivated_at is null, u.created_at, u.last_sign_in_at,
             (select count(*) from public.orders o where o.user_id = u.id)::text || ' orders'
               || case when u.email_confirmed_at is null then ' · not confirmed' else '' end,
             count(*) over ()
        from auth.users u
        left join public.customer_accounts c on c.id = u.id
       where not exists (select 1 from public.profiles p where p.id = u.id)
         and (v_q is null or u.email ilike '%' || v_q || '%' or c.full_name ilike '%' || v_q || '%'
              or c.phone ilike '%' || v_q || '%' or c.member_id = v_q)
       order by u.created_at desc
       limit v_limit offset v_offset;
  elsif p_kind in ('courier', 'shop') then
    return query
      select p.id, private.member_of(p.id), p.full_name, u.email::text, coalesce(cp.phone, p.phone), p.is_active, p.created_at, u.last_sign_in_at,
             case when p_kind = 'courier' then case when cp.on_duty then 'On duty' else 'Off duty' end
                  else coalesce((select s.name from public.partner_staff ps join public.partner_shops s on s.id = ps.shop_id where ps.profile_id = p.id), 'No shop') end,
             count(*) over ()
        from public.profiles p
        join public.admin_roles r on r.id = p.role_id and r.key = case p_kind when 'courier' then 'courier' else 'partner' end
        join auth.users u on u.id = p.id
        left join public.courier_profiles cp on cp.profile_id = p.id
       where p.removed_at is null
         and (v_q is null or u.email ilike '%' || v_q || '%' or p.full_name ilike '%' || v_q || '%'
              or coalesce(cp.phone, p.phone, '') ilike '%' || v_q || '%' or private.member_of(p.id) = v_q)
       order by p.full_name, p.id
       limit v_limit offset v_offset;
  else
    perform private.app_error('invalid_request');
  end if;
end;
$$;
revoke all on function public.admin_app_users(text, text, integer, integer) from public, anon;
grant execute on function public.admin_app_users(text, text, integer, integer) to authenticated;

create or replace function public.admin_app_user_counts()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_permission('app_users.manage');
  return jsonb_build_object(
    'customer', (select count(*) from auth.users u where not exists (select 1 from public.profiles p where p.id = u.id)),
    'courier', (select count(*) from public.profiles p join public.admin_roles r on r.id = p.role_id where r.key = 'courier' and p.removed_at is null),
    'shop', (select count(*) from public.profiles p join public.admin_roles r on r.id = p.role_id where r.key = 'partner' and p.removed_at is null),
    'shop_unlinked', (select count(*) from public.profiles p join public.admin_roles r on r.id = p.role_id
                       where r.key = 'partner' and p.removed_at is null and not exists (select 1 from public.partner_staff ps where ps.profile_id = p.id)));
end;
$$;
revoke all on function public.admin_app_user_counts() from public, anon;
grant execute on function public.admin_app_user_counts() to authenticated;

-- ---------------------------------------------------------------- one person: everything their app shows
create or replace function public.admin_app_user(p_user_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_kind text;
  v_u auth.users;
  v_out jsonb;
  v_shop uuid;
begin
  perform private.require_permission('app_users.manage');
  v_kind := private.app_user_kind(p_user_id);
  if v_kind is null or p_user_id = (select auth.uid()) then perform private.app_error('not_found'); end if;
  select * into v_u from auth.users where id = p_user_id;

  v_out := jsonb_build_object(
    'kind', v_kind,
    'id', p_user_id,
    'email', v_u.email,
    'created_at', v_u.created_at,
    'email_confirmed_at', v_u.email_confirmed_at,
    'last_sign_in_at', v_u.last_sign_in_at,
    'banned_until', v_u.banned_until,
    'two_step', exists (select 1 from auth.mfa_factors f where f.user_id = p_user_id and f.status::text = 'verified'),
    'sessions', (select count(*) from auth.sessions s where s.user_id = p_user_id),
    'last_session_at', (select max(s.updated_at) from auth.sessions s where s.user_id = p_user_id),
    'member_id', private.member_of(p_user_id),
    'devices', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'user_agent', d.user_agent, 'created_at', d.created_at, 'last_used_at', d.last_used_at)
                                          order by d.created_at desc) from public.push_subscriptions d where d.user_id = p_user_id), '[]'),
    'installs', coalesce((select jsonb_agg(jsonb_build_object('platform', i.platform, 'first_seen', i.first_seen, 'last_seen', i.last_seen, 'opens', i.opens)
                                           order by i.last_seen desc) from public.app_installs i where i.user_id = p_user_id), '[]'),
    'tickets', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'ticket_number', t.ticket_number, 'subject', t.subject, 'status', t.status,
                                                             'category', t.category, 'created_at', t.created_at, 'last_message_at', t.last_message_at) order by t.created_at desc)
                          from (select * from public.support_tickets t where t.user_id = p_user_id order by t.created_at desc limit 50) t), '[]')
  );

  if v_kind = 'customer' then
    v_out := v_out || jsonb_build_object(
      'account', (select jsonb_build_object('full_name', c.full_name, 'phone', c.phone, 'date_of_birth', c.date_of_birth, 'sex', c.sex,
                                            'approval_status', c.approval_status, 'deactivated_at', c.deactivated_at, 'deactivation_reason', c.deactivation_reason,
                                            'deactivated_by_name', (select p.full_name from public.profiles p where p.id = c.deactivated_by),
                                            'default_address', c.default_address, 'wallet_balance_etb', c.wallet_balance_etb, 'accepted_terms_at', c.accepted_terms_at)
                    from public.customer_accounts c where c.id = p_user_id),
      'order_count', (select count(*) from public.orders o where o.user_id = p_user_id),
      'orders', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'order_number', o.order_number, 'total_etb', o.total_etb, 'status', o.status,
                                                              'payment_status', o.payment_status, 'fulfillment_method', o.fulfillment_method, 'city', o.city,
                                                              'address_line', o.address_line, 'created_at', o.created_at) order by o.created_at desc)
                          from (select * from public.orders o where o.user_id = p_user_id order by o.created_at desc limit 200) o), '[]'),
      'addresses', coalesce((select jsonb_agg(distinct (o.city || ' — ' || o.address_line)) from public.orders o
                              where o.user_id = p_user_id and o.address_line is not null), '[]'),
      'ledger', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'amount_etb', l.amount_etb, 'balance_after_etb', l.balance_after_etb,
                                                              'kind', l.kind, 'note', l.note, 'created_at', l.created_at) order by l.id desc)
                          from (select * from public.wallet_ledger l where l.user_id = p_user_id order by l.id desc limit 100) l), '[]'),
      'topups', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'topup_number', t.topup_number, 'amount_etb', t.amount_etb, 'status', t.status, 'created_at', t.created_at) order by t.created_at desc)
                          from (select * from public.wallet_topups t where t.user_id = p_user_id order by t.created_at desc limit 50) t), '[]'),
      'promos', coalesce((select jsonb_agg(jsonb_build_object('code', pr.code, 'title', pr.title_en, 'given_at', pc.created_at, 'used_at', pc.used_at,
                                                              'ends_at', pr.ends_at, 'active', pr.is_active and pr.revoked_at is null) order by pc.created_at desc)
                          from public.promotion_customers pc join public.promotions pr on pr.id = pc.promotion_id where pc.user_id = p_user_id), '[]')
    );
  else
    v_out := v_out || jsonb_build_object(
      'account', (select jsonb_build_object('full_name', p.full_name, 'phone', p.phone, 'date_of_birth', p.date_of_birth, 'sex', p.sex,
                                            'is_active', p.is_active, 'role_name', r.name, 'last_active_at', p.last_active_at)
                    from public.profiles p join public.admin_roles r on r.id = p.role_id where p.id = p_user_id),
      'hr', (select to_jsonb(h) from public.staff_hr h where h.profile_id = p_user_id),
      'documents', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'kind', d.kind, 'title', d.title, 'expires_on', d.expires_on, 'created_at', d.created_at)
                                              order by d.created_at desc) from public.documents d where d.profile_id = p_user_id), '[]')
    );
  end if;

  if v_kind = 'courier' then
    v_out := v_out || jsonb_build_object(
      'courier', (select to_jsonb(cp) from public.courier_profiles cp where cp.profile_id = p_user_id),
      'cities', coalesce((select jsonb_agg(jsonb_build_object('id', z.id, 'name', z.name_en, 'mine', z.id = any(coalesce(cp.available_zone_ids, '{}')))
                                           order by z.name_en)
                          from public.delivery_zones z left join public.courier_profiles cp on cp.profile_id = p_user_id where z.is_active), '[]'),
      'vehicles', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'kind', v.kind, 'make', v.make, 'model', v.model, 'plate_number', v.plate_number, 'status', v.status))
                            from public.vehicles v where v.assigned_to = p_user_id), '[]'),
      'deliveries', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'order_number', o.order_number, 'status', o.status, 'city', o.city,
                                                                  'assigned_at', o.courier_assigned_at, 'picked_up_at', o.picked_up_at,
                                                                  'delivered_at', o.delivered_at, 'fail_reason', o.delivery_fail_reason) order by o.courier_assigned_at desc nulls last)
                              from (select * from public.orders o where o.courier_id = p_user_id order by o.courier_assigned_at desc nulls last limit 200) o), '[]'),
      'delivery_count', (select count(*) from public.orders o where o.courier_id = p_user_id),
      'earnings', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'order_number', e.order_number, 'amount_etb', e.amount_etb, 'earned_at', e.earned_at,
                                                                'paid', e.payout_id is not null, 'kind', e.kind, 'reason', e.reason) order by e.earned_at desc)
                            from (select * from public.courier_earnings e where e.courier_id = p_user_id order by e.earned_at desc limit 200) e), '[]'),
      'unpaid_etb', (select coalesce(sum(e.amount_etb), 0) from public.courier_earnings e where e.courier_id = p_user_id and e.payout_id is null),
      'payouts', coalesce((select jsonb_agg(jsonb_build_object('amount_etb', x.amount_etb, 'deliveries', x.deliveries, 'reference', x.reference, 'paid_at', x.paid_at) order by x.paid_at desc)
                           from (select * from public.courier_payouts x where x.courier_id = p_user_id order by x.paid_at desc limit 50) x), '[]'),
      'notifications', coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'kind', n.kind, 'title', n.title, 'body', n.body, 'created_at', n.created_at, 'read_at', n.read_at) order by n.id desc)
                                 from (select * from public.courier_notifications n where n.courier_id = p_user_id order by n.id desc limit 100) n), '[]'),
      'unread', (select count(*) from public.courier_notifications n where n.courier_id = p_user_id and n.read_at is null)
    );
  elsif v_kind = 'shop' then
    select ps.shop_id into v_shop from public.partner_staff ps where ps.profile_id = p_user_id;
    v_out := v_out || jsonb_build_object(
      'shop', (select jsonb_build_object('id', s.id, 'name', s.name, 'address_line', s.address_line, 'phone', s.phone, 'is_active', s.is_active,
                                         'opening_hours', s.opening_hours, 'handling_fee_etb', s.handling_fee_etb,
                                         'city', (select z.name_en from public.delivery_zones z where z.id = s.zone_id))
                 from public.partner_shops s where s.id = v_shop),
      'shops', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'city', (select z.name_en from public.delivery_zones z where z.id = s.zone_id)) order by s.name)
                         from public.partner_shops s), '[]'),
      'shop_orders', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'order_number', o.order_number, 'status', o.status, 'at_shop_at', o.at_shop_at,
                                                                   'created_at', o.created_at) order by o.created_at desc)
                               from (select * from public.orders o where v_shop is not null and o.partner_shop_id = v_shop order by o.created_at desc limit 200) o), '[]'),
      'earnings', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'order_number', e.order_number, 'amount_etb', e.amount_etb, 'earned_at', e.earned_at,
                                                                'paid', e.payout_id is not null, 'kind', e.kind, 'reason', e.reason) order by e.earned_at desc)
                            from (select * from public.partner_earnings e where v_shop is not null and e.shop_id = v_shop order by e.earned_at desc limit 200) e), '[]'),
      'unpaid_etb', (select coalesce(sum(e.amount_etb), 0) from public.partner_earnings e where v_shop is not null and e.shop_id = v_shop and e.payout_id is null),
      'payouts', coalesce((select jsonb_agg(jsonb_build_object('amount_etb', x.amount_etb, 'orders', x.orders, 'reference', x.reference, 'paid_at', x.paid_at) order by x.paid_at desc)
                           from (select * from public.partner_payouts x where v_shop is not null and x.shop_id = v_shop order by x.paid_at desc limit 50) x), '[]')
    );
  end if;

  -- What happened to / by this person (activity log), newest first.
  v_out := v_out || jsonb_build_object('activity', coalesce((
    select jsonb_agg(jsonb_build_object('at', a.created_at, 'action', a.action, 'entity_type', a.entity_type, 'metadata', a.metadata,
                                        'by', case when a.actor_id = p_user_id then 'themselves'
                                                   else (select p.full_name from public.profiles p where p.id = a.actor_id) end) order by a.id desc)
      from (select * from public.audit_logs a
             where a.entity_id = p_user_id::text or a.actor_id = p_user_id
             order by a.id desc limit 200) a), '[]'));

  return v_out;
end;
$$;
revoke all on function public.admin_app_user(uuid) from public, anon;
grant execute on function public.admin_app_user(uuid) to authenticated;

-- ---------------------------------------------------------------- managing
-- Before a sign-in-service step (temporary password, two-step reset): check + record it. Returns the kind.
create or replace function public.admin_app_user_guard(p_user_id uuid, p_action text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind text := private.app_user_kind(p_user_id);
begin
  perform private.require_permission('app_users.manage');
  if v_kind is null or p_user_id = (select auth.uid()) then perform private.app_error('not_found'); end if;
  if p_action not in ('app_user_password_reset', 'app_user_two_step_reset', 'app_user_password_email') then perform private.app_error('invalid_request'); end if;
  if v_kind <> 'customer' and exists (select 1 from public.profiles where id = p_user_id and removed_at is not null) then
    perform private.app_error('not_found');
  end if;
  perform private.audit(p_action, 'app_user', p_user_id::text, null, null,
    jsonb_build_object('user_id', private.member_of(p_user_id), 'kind', v_kind));
  return v_kind;
end;
$$;
revoke all on function public.admin_app_user_guard(uuid, text) from public, anon;
grant execute on function public.admin_app_user_guard(uuid, text) to authenticated;

-- Courier / shop staff: switch access on or off (customers: admin_set_customer_active). Off = off duty too.
create or replace function public.admin_app_user_set_active(p_user_id uuid, p_active boolean, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind text := private.app_user_kind(p_user_id);
begin
  perform private.require_user_permission(p_user_id, 'staff.manage');
  if v_kind not in ('courier', 'shop') then perform private.app_error('not_found'); end if;
  if not coalesce(p_active, false) and char_length(btrim(coalesce(p_reason, ''))) not between 3 and 500 then
    perform private.app_error('invalid_reason');
  end if;
  update public.profiles set is_active = coalesce(p_active, false), on_duty = case when p_active then on_duty else false end
   where id = p_user_id and removed_at is null;
  if not found then perform private.app_error('not_found'); end if;
  if not coalesce(p_active, false) then
    update public.courier_profiles set on_duty = false, on_duty_since = null where profile_id = p_user_id;
  end if;
  perform private.audit(case when p_active then 'app_user_reactivated' else 'app_user_deactivated' end, 'app_user', p_user_id::text, null, null,
    jsonb_build_object('user_id', private.member_of(p_user_id), 'kind', v_kind, 'reason', nullif(btrim(coalesce(p_reason, '')), '')));
end;
$$;
revoke all on function public.admin_app_user_set_active(uuid, boolean, text) from public, anon;
grant execute on function public.admin_app_user_set_active(uuid, boolean, text) to authenticated;

-- Courier: the cities they deliver to (also while off duty, for the next time they go on duty).
create or replace function public.admin_app_user_set_cities(p_user_id uuid, p_zone_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_zones uuid[] := coalesce((select array_agg(z.id) from public.delivery_zones z where z.id = any(coalesce(p_zone_ids, '{}')) and z.is_active), '{}');
begin
  perform private.require_user_permission(p_user_id, 'couriers.manage');
  if private.app_user_kind(p_user_id) is distinct from 'courier' then perform private.app_error('not_found'); end if;
  insert into public.courier_profiles (profile_id, available_zone_ids) values (p_user_id, v_zones)
  on conflict (profile_id) do update set available_zone_ids = excluded.available_zone_ids;
  perform private.audit('app_user_cities_set', 'app_user', p_user_id::text, null, null,
    jsonb_build_object('user_id', private.member_of(p_user_id),
                       'cities', (select string_agg(z.name_en, ', ' order by z.name_en) from public.delivery_zones z where z.id = any(v_zones))));
end;
$$;
revoke all on function public.admin_app_user_set_cities(uuid, uuid[]) from public, anon;
grant execute on function public.admin_app_user_set_cities(uuid, uuid[]) to authenticated;

-- Remove one phone-alert device (or all of them with p_device_id null).
create or replace function public.admin_app_user_remove_device(p_user_id uuid, p_device_id uuid default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  perform private.require_permission('app_users.manage');
  if private.app_user_kind(p_user_id) is null or p_user_id = (select auth.uid()) then perform private.app_error('not_found'); end if;
  delete from public.push_subscriptions where user_id = p_user_id and (p_device_id is null or id = p_device_id);
  get diagnostics n = row_count;
  perform private.audit('app_user_device_removed', 'app_user', p_user_id::text, null, null,
    jsonb_build_object('user_id', private.member_of(p_user_id), 'devices', n));
  return n;
end;
$$;
revoke all on function public.admin_app_user_remove_device(uuid, uuid) from public, anon;
grant execute on function public.admin_app_user_remove_device(uuid, uuid) to authenticated;

-- Courier: mark all their notifications as read.
create or replace function public.admin_app_user_mark_read(p_user_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  perform private.require_permission('app_users.manage');
  if private.app_user_kind(p_user_id) is distinct from 'courier' or p_user_id = (select auth.uid()) then perform private.app_error('not_found'); end if;
  update public.courier_notifications set read_at = now() where courier_id = p_user_id and read_at is null;
  get diagnostics n = row_count;
  perform private.audit('app_user_notifications_read', 'app_user', p_user_id::text, null, null,
    jsonb_build_object('user_id', private.member_of(p_user_id), 'notifications', n));
  return n;
end;
$$;
revoke all on function public.admin_app_user_mark_read(uuid) from public, anon;
grant execute on function public.admin_app_user_mark_read(uuid) to authenticated;

-- Courier / shop staff earnings: bonus (+) or deduction (−) with a reason. Shop staff: their shop's earnings.
-- Needs two-step login (money). Shown in their app with the reason.
create or replace function public.admin_app_user_adjust_earning(p_user_id uuid, p_amount numeric, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind text := private.app_user_kind(p_user_id);
  v_reason text := btrim(coalesce(p_reason, ''));
  v_shop uuid;
begin
  perform private.require_permission('app_users.manage');
  if not private.mfa_verified() then perform private.app_error('forbidden'); end if;
  if v_kind not in ('courier', 'shop') or p_user_id = (select auth.uid()) then perform private.app_error('not_found'); end if;
  if p_amount is null or p_amount = 0 or abs(p_amount) > 100000 or p_amount <> round(p_amount, 2) then perform private.app_error('invalid_amount'); end if;
  if char_length(v_reason) not between 3 and 300 then perform private.app_error('invalid_reason'); end if;
  if v_kind = 'courier' then
    insert into public.courier_earnings (courier_id, order_id, order_number, amount_etb, kind, reason, created_by)
    values (p_user_id, null, 'ADJUSTMENT', p_amount, 'adjustment', v_reason, (select auth.uid()));
    perform private.notify_courier(p_user_id, 'payout', case when p_amount > 0 then 'Bonus: +' else 'Deduction: ' end || p_amount || ' ETB', left(v_reason, 500), null);
  else
    select shop_id into v_shop from public.partner_staff where profile_id = p_user_id;
    if v_shop is null then perform private.app_error('invalid_request', 'no shop'); end if;
    insert into public.partner_earnings (shop_id, order_id, order_number, amount_etb, kind, reason, created_by)
    values (v_shop, null, 'ADJUSTMENT', p_amount, 'adjustment', v_reason, (select auth.uid()));
  end if;
  perform private.audit('earning_adjusted', 'app_user', p_user_id::text, null, null,
    jsonb_build_object('amount_etb', p_amount, 'reason', v_reason, 'user_id', private.member_of(p_user_id), 'kind', v_kind,
                       'shop', (select name from public.partner_shops where id = v_shop)));
end;
$$;
revoke all on function public.admin_app_user_adjust_earning(uuid, numeric, text) from public, anon;
grant execute on function public.admin_app_user_adjust_earning(uuid, numeric, text) to authenticated;

-- Courier / shop staff: delete (kept for history, like staff) — only when they never had a delivery.
create or replace function public.admin_app_user_delete(p_user_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind text := private.app_user_kind(p_user_id);
begin
  perform private.require_user_permission(p_user_id, 'staff.manage');
  if v_kind not in ('courier', 'shop') then perform private.app_error('not_found'); end if;
  if exists (select 1 from public.orders where courier_id = p_user_id) then perform private.app_error('has_orders'); end if;
  delete from public.push_subscriptions where user_id = p_user_id;
  delete from public.partner_staff where profile_id = p_user_id;
  update public.courier_profiles set on_duty = false, on_duty_since = null where profile_id = p_user_id;
  return public.admin_remove_staff(p_user_id);
end;
$$;
revoke all on function public.admin_app_user_delete(uuid) from public, anon;
grant execute on function public.admin_app_user_delete(uuid) to authenticated;

-- ---------------------------------------------------------------- Permissions section
-- Who has which permission (set + personal), for the Permissions → Who has what overview (staff.manage).
create or replace function public.admin_permission_holders()
returns table (permission_key text, profile_id uuid, full_name text, member_id text, via text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_permission('staff.manage');
  return query
    select rp.permission_key, p.id, p.full_name, private.member_of(p.id), 'set: ' || r.name
      from public.profiles p join public.admin_roles r on r.id = p.role_id join public.role_permissions rp on rp.role_id = p.role_id
     where p.is_active and p.removed_at is null
    union all
    select pp.permission_key, p.id, p.full_name, private.member_of(p.id), 'personal'
      from public.profiles p join public.profile_permissions pp on pp.profile_id = p.id
     where p.is_active and p.removed_at is null
       and not exists (select 1 from public.role_permissions rp where rp.role_id = p.role_id and rp.permission_key = pp.permission_key)
     order by 1, 3;
end;
$$;
revoke all on function public.admin_permission_holders() from public, anon;
grant execute on function public.admin_permission_holders() to authenticated;
