-- 0167: dates in texts written by the database (notifications, alerts, HR tickets, bills) are dd.mm.yyyy
-- (22.09.2026) like everywhere else in Abiye, instead of "22 Sep 2026" or "2026-09-22". Texts saved before stay as they are.

CREATE OR REPLACE FUNCTION private.alert_details()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
          from public.products p where p.status = 'active' and p.track_inventory and p.shop_id = private.house_shop_id() and p.stock_quantity <= 0
         order by p.updated_at desc limit 5) x),
    'low_stock', (select coalesce(jsonb_agg(x.j order by x.at desc), '[]'::jsonb) from (
        select p.updated_at as at, private.alert_item(p.updated_at, 'low stock', p.sku, null, private.member_of(p.updated_by),
                 private.person_role(p.updated_by), 'stock ' || p.stock_quantity || ' (limit ' || p.low_stock_threshold || ')') as j
          from public.products p where p.status = 'active' and p.track_inventory and p.shop_id = private.house_shop_id() and p.stock_quantity > 0 and p.stock_quantity <= p.low_stock_threshold
         order by p.updated_at desc limit 5) x),
    'documents_expiring', (select coalesce(jsonb_agg(x.j order by x.at), '[]'::jsonb) from (
        select e.expires_on::timestamptz as at, private.alert_item(e.expires_on::timestamptz, coalesce(e.kind, e.item), private.expiring_ref(e.item, e.ref_id, e.who),
                 null, null, null, 'expires ' || to_char(e.expires_on, 'DD.MM.YYYY')) as j
          from private.expiring_items(30) e where e.expires_on >= current_date
         order by e.expires_on limit 5) x),
    'documents_expired', (select coalesce(jsonb_agg(x.j order by x.at desc), '[]'::jsonb) from (
        select e.expires_on::timestamptz as at, private.alert_item(e.expires_on::timestamptz, coalesce(e.kind, e.item), private.expiring_ref(e.item, e.ref_id, e.who),
                 null, null, null, 'expired ' || to_char(e.expires_on, 'DD.MM.YYYY')) as j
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
$function$;

CREATE OR REPLACE FUNCTION private.bill_shop_month(p_shop uuid, p_month date, p_by uuid)
 RETURNS numeric
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_month date := date_trunc('month', p_month)::date;
  v jsonb;
  v_amount numeric;
  v_earning bigint;
  v_paid integer;
begin
  if v_month >= date_trunc('month', private.today_local())::date then perform private.app_error('invalid_request', 'month not finished'); end if;
  if exists (select 1 from private.shop_licence_bills where shop_id = p_shop and month = v_month) then return 0; end if;
  v := private.licence_month(p_shop, v_month);
  v_amount := (v ->> 'amount_etb')::numeric;
  v_paid := (select count(distinct x ->> 'user_id') from jsonb_array_elements(v -> 'lines') x where x ->> 'kind' = 'paid');
  if v_amount > 0 then
    insert into public.partner_earnings (shop_id, order_number, amount_etb, kind, reason, created_by, earned_at)
    values (p_shop, 'LICENCES', -v_amount, 'licence',
            'User licences ' || to_char(v_month, 'MM.YYYY') || ': ' || v_paid || ' extra user(s) × ' || (v ->> 'price_etb') || ' ETB / month',
            p_by, ((v_month + interval '1 month')::timestamp at time zone 'Europe/Warsaw'))
    returning id into v_earning;
  end if;
  insert into private.shop_licence_bills (shop_id, month, price_etb, amount_etb, lines, earning_id, billed_by)
  values (p_shop, v_month, (v ->> 'price_etb')::numeric, v_amount, v -> 'lines', v_earning, p_by);
  perform private.audit('shop_licences_billed', 'partner_shop', p_shop::text, null, null,
    jsonb_build_object('shop', (select name from public.partner_shops where id = p_shop), 'month', to_char(v_month, 'YYYY-MM'),
                       'amount_etb', v_amount, 'extra_users', v_paid));
  return v_amount;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_finance_pay(p_party text, p_id uuid, p_period_end date, p_amount numeric, p_reference text, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_end date;
  v_cut timestamptz;
  v_sum numeric(12,2);
  v_n integer;
  v_id uuid;
  v_ref text := nullif(btrim(coalesce(p_reference, '')), '');
  v_bank jsonb;
  v_name text;
begin
  perform private.require_permission('finance.payouts');
  if not private.mfa_verified() then perform private.app_error('forbidden'); end if;
  v_end := private.check_period(p_period_end);
  v_cut := private.period_cutoff(v_end);
  if v_ref is null or char_length(v_ref) not between 3 and 80 then perform private.app_error('invalid_request', 'reference'); end if;
  if char_length(coalesce(p_note, '')) > 300 then perform private.app_error('invalid_request', 'note'); end if;
  select jsonb_build_object('bank_name', b.bank_name, 'account_holder', b.account_holder, 'account_number', b.account_number) into v_bank
    from public.payee_banks b where b.party = p_party and b.ref_id = p_id;

  if p_party = 'shop' then
    select name into v_name from public.partner_shops where id = p_id for update;
    if v_name is null then perform private.app_error('not_found'); end if;
    perform 1 from public.partner_earnings where shop_id = p_id and payout_id is null for update;
    select coalesce(sum(amount_etb), 0), count(*) into v_sum, v_n from private.finance_shop_rows(p_id, v_cut);
    if v_n = 0 or v_sum <= 0 then perform private.app_error('invalid_amount', 'nothing to pay'); end if;
    if p_amount is distinct from v_sum then perform private.app_error('invalid_amount', 'changed'); end if;
    insert into public.partner_payouts (shop_id, amount_etb, orders, reference, note, period_end, bank_snapshot)
    values (p_id, v_sum, v_n, v_ref, nullif(btrim(coalesce(p_note, '')), ''), v_end, v_bank)
    returning id into v_id;
    update public.partner_earnings set payout_id = v_id where id in (select r.id from private.finance_shop_rows(p_id, v_cut) r);
    perform private.audit('finance_paid', 'partner_shop', p_id::text, null, null,
      jsonb_build_object('party', 'shop', 'name', v_name, 'amount_etb', v_sum, 'lines', v_n, 'period_end', v_end, 'reference', v_ref));
  elsif p_party = 'courier' then
    if not exists (select 1 from public.profiles p join public.admin_roles r on r.id = p.role_id where p.id = p_id and r.key = 'courier') then perform private.app_error('not_found'); end if;
    select full_name into v_name from public.profiles where id = p_id for update;
    perform 1 from public.courier_earnings where courier_id = p_id and payout_id is null for update;
    select coalesce(sum(amount_etb), 0), count(*) into v_sum, v_n from private.finance_courier_rows(p_id, v_cut);
    if v_n = 0 or v_sum <= 0 then perform private.app_error('invalid_amount', 'nothing to pay'); end if;
    if p_amount is distinct from v_sum then perform private.app_error('invalid_amount', 'changed'); end if;
    insert into public.courier_payouts (courier_id, amount_etb, deliveries, reference, note, period_end, bank_snapshot)
    values (p_id, v_sum, v_n, v_ref, nullif(btrim(coalesce(p_note, '')), ''), v_end, v_bank)
    returning id into v_id;
    update public.courier_earnings set payout_id = v_id where id in (select r.id from private.finance_courier_rows(p_id, v_cut) r);
    perform private.notify_courier(p_id, 'payout', 'Payment sent: ' || v_sum || ' ETB',
      'For your deliveries up to ' || to_char(v_end, 'DD.MM.YYYY') || ' · ref ' || v_ref, null);
    perform private.audit('finance_paid', 'profiles', p_id::text, null, null,
      jsonb_build_object('party', 'courier', 'name', v_name, 'courier_user_id', private.member_of(p_id), 'amount_etb', v_sum, 'lines', v_n,
                         'period_end', v_end, 'reference', v_ref));
  else
    perform private.app_error('invalid_request');
  end if;
  return jsonb_build_object('payout_id', v_id, 'amount_etb', v_sum, 'lines', v_n, 'period_end', v_end);
end;
$function$;

CREATE OR REPLACE FUNCTION private.expiry_ticket_scan()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    values (x.ticket_id, null, true, true, 'The expiry date was updated, the item was removed, or the person / shop has left. Resolved automatically.');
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
      left('Automatic HR ticket. ' || v_what || ' of ' || v_whom || case when v_days < 0 then ' expired on ' || to_char(r.expires_on, 'DD.MM.YYYY') || ' (' || -v_days || ' days ago).'
           when v_days = 0 then ' expires today (' || to_char(r.expires_on, 'DD.MM.YYYY') || ').' else ' expires on ' || to_char(r.expires_on, 'DD.MM.YYYY') || ' (in ' || v_days || ' days).' end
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
$function$;
