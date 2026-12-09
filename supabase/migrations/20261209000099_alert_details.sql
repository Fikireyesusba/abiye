-- =============================================================================
-- 0099 Monitoring alerts with details.
--   Every Grafana alert now also carries, for its latest items (up to 5): the exact time, what happened,
--   the item (order / top-up / ticket number, SKU, plate), the user it is about (User ID), who triggered it
--   (User ID + role) and the reason. Still never names, emails, phones or order contents.
--   private.alert_details() builds the list; metrics_snapshot_for() adds it as 'alert_details';
--   /api/metrics turns it into the `details` label of abiye_alert.
--   Only fixed values (times, numbers) are used, so an alert's text changes only when something new happens.
-- Re-run safe (create or replace only).
-- =============================================================================

-- Role name of an audit entry's role key ('super_admin' → 'Super Admin').
create or replace function private.role_name(p_key text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select r.name from public.admin_roles r where r.key = p_key), nullif(p_key, ''))
$$;
revoke all on function private.role_name(text) from public;

-- Role name of a person (null for customers).
create or replace function private.person_role(p_user uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select r.name from public.profiles p join public.admin_roles r on r.id = p.role_id where p.id = p_user
$$;
revoke all on function private.person_role(uuid) from public;

-- One detail entry; empty fields are left out.
create or replace function private.alert_item(p_at timestamptz, p_what text, p_ref text, p_user text, p_by text, p_role text, p_reason text)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_strip_nulls(jsonb_build_object('at', p_at, 'what', nullif(p_what, ''), 'ref', nullif(p_ref, ''),
    'user', nullif(p_user, ''), 'by', nullif(p_by, ''), 'role', nullif(p_role, ''), 'reason', nullif(p_reason, '')))
$$;
revoke all on function private.alert_item(timestamptz, text, text, text, text, text, text) from public;

-- Why a sign-in failed, in words (from the security event's kind + metadata).
create or replace function private.signin_reason(p_kind text, p_meta jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select concat_ws(' · ',
    case p_kind
      when 'customer_login_failed' then 'wrong email / phone or password'
      when 'admin_login_failed' then 'wrong email or password'
      when 'admin_mfa_failed' then 'wrong two-step code'
      when 'admin_login_not_staff' then case when p_meta ->> 'where' = 'wrong_address' then 'staff account used on the wrong address' else 'not a staff account' end
      when 'staff_customer_login' then 'staff account used on the customer site'
      else replace(p_kind, '_', ' ') end,
    case p_meta ->> 'code' when 'invalid_credentials' then null when 'unknown' then null else p_meta ->> 'code' end,
    case when p_meta ->> 'where' in ('staff_password_change', 'account_password_change') then 'while changing the password'
         when p_meta ->> 'where' = 'data_reset' then 'while resetting data' end,
    case when (p_meta ->> 'setup')::boolean then 'while setting up two-step login' end)
$$;
revoke all on function private.signin_reason(text, jsonb) from public;

-- Who a sensitive admin change was about: a User ID when the entry is about a person, else the item's number / key.
create or replace function private.audit_subject(p_entity_type text, p_entity_id text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_entity_id ~ '^[0-9a-fA-F-]{36}$' and exists (select 1 from auth.users u where u.id = p_entity_id::uuid)
      then private.member_of(p_entity_id::uuid)
    when p_entity_type = 'bank_accounts' then 'bank account'
    when p_entity_type = 'website_settings' then 'setting ' || p_entity_id
    when p_entity_type = 'role_permissions' then 'permission set'
    when p_entity_id ~ '^[0-9a-fA-F-]{36}$' then null
    else left(p_entity_id, 40)
  end
$$;
revoke all on function private.audit_subject(text, text) from public;

-- Latest items (max 5, newest first) of each alert with time, user, who and reason.
create or replace function private.alert_details()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'payments_waiting_1h', (select coalesce(jsonb_agg(x.j order by x.at desc), '[]'::jsonb) from (
        select s.submitted_at as at, private.alert_item(s.submitted_at, 'receipt sent, ' || s.amount_expected_etb::text || ' ETB', o.order_number::text,
                 private.member_of(o.user_id), private.member_of(o.user_id), 'customer', 'not verified for 1 h+') as j
          from public.payment_submissions s join public.orders o on o.id = s.order_id
         where s.status = 'pending' and s.submitted_at < now() - interval '60 minutes'
         order by s.submitted_at desc limit 5) x),
    'topups_waiting_1h', (select coalesce(jsonb_agg(x.j order by x.at desc), '[]'::jsonb) from (
        select t.created_at as at, private.alert_item(t.created_at, 'top-up ' || t.amount_etb::text || ' ETB', t.topup_number::text,
                 private.member_of(t.user_id), private.member_of(t.user_id), 'customer', 'not verified for 1 h+') as j
          from public.wallet_topups t where t.status = 'pending' and t.created_at < now() - interval '60 minutes'
         order by t.created_at desc limit 5) x),
    'no_courier_30m', (select coalesce(jsonb_agg(x.j order by x.at desc), '[]'::jsonb) from (
        select o.payment_verified_at as at, private.alert_item(o.payment_verified_at, 'paid, ' || coalesce(o.partner_snapshot ->> 'name', o.city, 'delivery'),
                 o.order_number::text, private.member_of(o.user_id), private.member_of(o.payment_verified_by), private.person_role(o.payment_verified_by),
                 'no courier 30 min+ after payment') as j
          from public.orders o
         where o.payment_status = 'verified' and (o.fulfillment_method = 'delivery' or o.partner_shop_id is not null)
           and o.status in ('confirmed', 'processing') and o.courier_id is null and o.payment_verified_at < now() - interval '30 minutes'
         order by o.payment_verified_at desc limit 5) x),
    'waiting_courier', (select coalesce(jsonb_agg(x.j order by x.at desc), '[]'::jsonb) from (
        select o.payment_verified_at as at, private.alert_item(o.payment_verified_at, 'paid, ' || coalesce(o.partner_snapshot ->> 'name', o.city, 'delivery'),
                 o.order_number::text, private.member_of(o.user_id), private.member_of(o.payment_verified_by), private.person_role(o.payment_verified_by),
                 'waiting for a courier') as j
          from public.orders o
         where o.payment_status = 'verified' and (o.fulfillment_method = 'delivery' or o.partner_shop_id is not null)
           and o.status in ('confirmed', 'processing') and o.courier_id is null and o.payment_verified_at is not null
         order by o.payment_verified_at desc limit 5) x),
    'late', (select coalesce(jsonb_agg(x.j order by x.at desc), '[]'::jsonb) from (
        select d.since as at, private.alert_item(d.since, coalesce(d.shop, d.city), d.order_number,
                 (select private.member_of(o.user_id) from public.orders o where o.id = d.order_id),
                 private.member_of(d.courier_id), case when d.courier_id is not null then 'courier' end,
                 case d.kind when 'not_dispatched' then 'no courier sent in time'
                             when 'not_picked_up' then 'courier has not picked it up'
                             when 'delivery_late' then 'delivery is late'
                             when 'not_collected' then 'not collected at the partner shop'
                             else replace(d.kind, '_', ' ') end) as j
          from private.delivery_overdue() d
         order by d.since desc limit 5) x),
    'locked', (select coalesce(jsonb_agg(x.j order by x.at desc), '[]'::jsonb) from (
        select coalesce(p.created_at, o.updated_at) as at,
               private.alert_item(coalesce(p.created_at, o.updated_at), 'order locked', o.order_number::text, private.member_of(o.user_id),
                 private.member_of(p.actor_id), coalesce(private.person_role(p.actor_id), private.role_name(p.actor_role)),
                 greatest(o.delivery_code_tries, o.handoff_tries)::text || ' wrong PINs' || coalesce(' (' || (p.metadata ->> 'app') || ' app)', '')) as j
          from public.orders o
          left join lateral (select a.* from public.audit_logs a where a.action = 'pin_wrong' and a.entity_id = o.id::text
                              order by a.created_at desc limit 1) p on true
         where o.status in ('out_for_delivery', 'ready_for_pickup') and (o.delivery_code_tries >= 5 or o.handoff_tries >= 5)
         order by 1 desc limit 5) x),
    'sold_out', (select coalesce(jsonb_agg(x.j order by x.at desc), '[]'::jsonb) from (
        select p.updated_at as at, private.alert_item(p.updated_at, 'sold out', p.sku, null, private.member_of(p.updated_by),
                 private.person_role(p.updated_by), 'stock 0') as j
          from public.products p where p.status = 'active' and p.track_inventory and p.stock_quantity <= 0
         order by p.updated_at desc limit 5) x),
    'low_stock', (select coalesce(jsonb_agg(x.j order by x.at desc), '[]'::jsonb) from (
        select p.updated_at as at, private.alert_item(p.updated_at, 'low stock', p.sku, null, private.member_of(p.updated_by),
                 private.person_role(p.updated_by), 'stock ' || p.stock_quantity || ' (limit ' || p.low_stock_threshold || ')') as j
          from public.products p where p.status = 'active' and p.track_inventory and p.stock_quantity > 0 and p.stock_quantity <= p.low_stock_threshold
         order by p.updated_at desc limit 5) x),
    'documents_expiring', (select coalesce(jsonb_agg(x.j order by x.at), '[]'::jsonb) from (
        select e.expires_on::timestamptz as at, private.alert_item(e.expires_on::timestamptz, coalesce(e.kind, e.item), private.expiring_ref(e.item, e.ref_id, e.who),
                 null, null, null, 'expires ' || to_char(e.expires_on, 'DD Mon YYYY')) as j
          from private.expiring_items(30) e where e.expires_on >= current_date
         order by e.expires_on limit 5) x),
    'documents_expired', (select coalesce(jsonb_agg(x.j order by x.at desc), '[]'::jsonb) from (
        select e.expires_on::timestamptz as at, private.alert_item(e.expires_on::timestamptz, coalesce(e.kind, e.item), private.expiring_ref(e.item, e.ref_id, e.who),
                 null, null, null, 'expired ' || to_char(e.expires_on, 'DD Mon YYYY')) as j
          from private.expiring_items(0) e where e.expires_on < current_date
         order by e.expires_on desc limit 5) x),
    'accounts_waiting_2h', (select coalesce(jsonb_agg(x.j order by x.at desc), '[]'::jsonb) from (
        select c.created_at as at, private.alert_item(c.created_at, 'new account', null, c.member_id::text, c.member_id::text, 'customer',
                 'waiting for approval 2 h+') as j
          from public.customer_accounts c
         where c.approval_status = 'pending' and not exists (select 1 from public.profiles p where p.id = c.id)
           and c.created_at < now() - interval '2 hours'
         order by c.created_at desc limit 5) x),
    'support_open', (select coalesce(jsonb_agg(x.j order by x.at desc), '[]'::jsonb) from (
        select t.created_at as at, private.alert_item(t.created_at, replace(t.category::text, '_', ' '), t.ticket_number::text,
                 private.member_of(t.user_id), private.member_of(t.user_id), 'customer', t.status::text) as j
          from public.support_tickets t where t.status in ('open', 'in_progress')
         order by t.created_at desc limit 5) x),
    'refunds_due_1d', (select coalesce(jsonb_agg(x.j order by x.at desc), '[]'::jsonb) from (
        select coalesce(o.cancelled_at, o.updated_at) as at,
               private.alert_item(coalesce(o.cancelled_at, o.updated_at), private.order_refund_due(o)::text || ' ETB to give back', o.order_number::text,
                 private.member_of(o.user_id), coalesce(private.member_of(c.actor_id), 'system'),
                 coalesce(private.person_role(c.actor_id), case when c.actor_id = o.user_id then 'customer' end, private.role_name(c.actor_role)),
                 coalesce('cancelled: ' || nullif(c.metadata ->> 'reason', ''), 'cancelled after payment, not refunded for 1 day+')) as j
          from public.orders o
          left join lateral (select a.* from public.audit_logs a where a.entity_id = o.id::text and a.after_data ->> 'status' = 'cancelled'
                              order by a.created_at desc limit 1) c on true
         where o.status = 'cancelled' and o.payment_verified_at is not null and private.order_refund_due(o) > 0
           and coalesce(o.cancelled_at, o.updated_at) < now() - interval '1 day'
         order by 1 desc limit 5) x),
    'signin_customer', (select coalesce(jsonb_agg(x.j order by x.at desc), '[]'::jsonb) from (
        select s.created_at as at,
               private.alert_item(s.created_at, 'failed sign-in', case when s.ip_hash is not null then 'network ' || left(s.ip_hash, 6) end,
                 coalesce(private.member_of(s.user_id), private.member_of_email(s.email), 'no account'), null, null,
                 private.signin_reason(s.kind, s.metadata)) as j
          from public.security_events s where s.kind = 'customer_login_failed' and s.created_at > now() - interval '15 minutes'
         order by s.created_at desc limit 5) x),
    'signin_staff', (select coalesce(jsonb_agg(x.j order by x.at desc), '[]'::jsonb) from (
        select s.created_at as at,
               private.alert_item(s.created_at, 'failed staff sign-in', case when s.ip_hash is not null then 'network ' || left(s.ip_hash, 6) end,
                 coalesce(private.member_of(s.user_id), private.member_of_email(s.email), 'no account'), null,
                 private.person_role(coalesce(s.user_id, (select u.id from auth.users u where lower(u.email) = lower(s.email) limit 1))),
                 private.signin_reason(s.kind, s.metadata)) as j
          from public.security_events s
         where s.kind in ('admin_login_failed', 'admin_mfa_failed', 'admin_login_not_staff', 'staff_customer_login')
           and s.created_at > now() - interval '15 minutes'
         order by s.created_at desc limit 5) x),
    'suspicious_emails', (select coalesce(jsonb_agg(x.j order by x.at desc), '[]'::jsonb) from (
        select y.last_at as at, private.alert_item(y.last_at, y.n || ' security event(s) in 24 h', null,
                 coalesce(private.member_of_email(y.e), 'no account'), null, null,
                 'risk score ' || private.email_risk_24h(y.e) || ' · ' || y.kinds) as j
          from (select lower(s.email) as e, max(s.created_at) as last_at, count(*) as n,
                       string_agg(distinct replace(s.kind, '_', ' '), ', ') as kinds
                  from public.security_events s
                 where s.created_at > now() - interval '24 hours' and s.email is not null and s.kind <> 'admin_login_success'
                 group by 1) y
         where not private.email_is_blocked(y.e) and private.email_risk_24h(y.e) >= 6
         order by y.last_at desc limit 5) x),
    'admin_changes', (select coalesce(jsonb_agg(x.j order by x.at desc), '[]'::jsonb) from (
        select a.created_at as at,
               private.alert_item(a.created_at, a.action || ':' || a.entity_type, null, private.audit_subject(a.entity_type, a.entity_id),
                 coalesce(private.member_of(a.actor_id), 'system'), coalesce(private.role_name(a.actor_role), private.person_role(a.actor_id)),
                 left(coalesce(nullif(a.metadata ->> 'reason', ''), nullif(a.metadata ->> 'note', ''),
                   (select 'changed: ' || string_agg(k, ', ' order by k) from jsonb_object_keys(coalesce(a.after_data, '{}'::jsonb)) k
                     where a.before_data is not null and k not in ('updated_at', 'updated_by', 'created_at', 'search_vector')
                       and a.before_data -> k is distinct from a.after_data -> k)), 120)) as j
          from public.audit_logs a
         where a.created_at > now() - interval '15 minutes' and private.is_sensitive_admin_action(a.action, a.entity_type)
         order by a.created_at desc limit 5) x)
  )
$$;
revoke all on function private.alert_details() from public;

-- The Grafana link: same snapshot plus the details.
create or replace function public.metrics_snapshot_for(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_hash text := private.setting('monitoring') ->> 'metrics_token_hash';
begin
  if v_hash is null or p_token is null or char_length(p_token) not between 32 and 200
     or encode(sha256(convert_to(p_token, 'UTF8')), 'hex') <> v_hash then
    perform private.app_error('forbidden');
  end if;
  return public.metrics_snapshot() || jsonb_build_object('alert_details', private.alert_details());
end;
$$;
revoke all on function public.metrics_snapshot_for(text) from public;
grant execute on function public.metrics_snapshot_for(text) to anon, authenticated, service_role;

-- ------------------------------------------------------------ quiet "last active" clock
-- Since 0095 the admin records when a staff member was last active (profiles.last_active_at). The activity log
-- recorded each tick as "Staff member changed" and Grafana counted it as a sensitive admin change. Skip updates
-- that change nothing else (same rule as the delivery monitor's clock in 0088).
create or replace function private.audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id text;
  v_old jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_new jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
begin
  if tg_op = 'UPDATE' then
    -- Nothing changed (only the update time), or only the monitor's own "last checked" clock: not an admin action.
    if (v_new - 'updated_at' - 'updated_by') = (v_old - 'updated_at' - 'updated_by') then return new; end if;
    if tg_table_name = 'website_settings'
       and jsonb_set(v_new - 'updated_at' - 'updated_by', '{value}', (v_new -> 'value') - 'last_scan_at')
         = jsonb_set(v_old - 'updated_at' - 'updated_by', '{value}', (v_old -> 'value') - 'last_scan_at') then
      return new;
    end if;
    -- 0099: only the "last active" clock of a staff member moved.
    if tg_table_name = 'profiles'
       and (v_new - 'updated_at' - 'updated_by' - 'last_active_at') = (v_old - 'updated_at' - 'updated_by' - 'last_active_at') then
      return new;
    end if;
  end if;
  v_id := coalesce(coalesce(v_new, v_old) ->> 'id', coalesce(v_new, v_old) ->> 'key');
  perform private.audit(lower(tg_op), tg_table_name, v_id, v_old, v_new);
  return coalesce(new, old);
end;
$$;
