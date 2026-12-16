-- 0130: printing service removed from Abiye (owner decision 2026-12-16: delete it from the database).
--   * Past printing jobs, their files list, status history and price list are deleted; past orders lose their printing
--     lines (order totals stay as they were paid). Tables, types, functions, triggers, policies, permissions, settings,
--     the Printing department and the printing help article are removed; every other function is rewritten without printing.
--   * Files in the storage bucket "printing-files" cannot be deleted with SQL: the owner deletes the bucket in
--     Supabase → Storage (the bucket row is removed here when it is already empty).
--   * The activity log keeps its old entries (it is append-only).
-- Re-runnable.

-- ---- Functions rewritten without printing
CREATE OR REPLACE FUNCTION private.activity_category(p_action text, p_entity_type text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select case
    when p_entity_type in ('security', 'audit', 'data', 'export') or p_action like 'export\_%' or p_action = 'user_signed_out' then 'security'
    when p_entity_type = 'payment_submission' or p_action like 'topup\_%' or p_action like 'payment\_%' or p_action = 'wallet_adjusted' then 'payments'
    when p_entity_type = 'order' then 'orders'
    when p_entity_type in ('customer_account', 'support_ticket') then 'customers'
    when p_entity_type in ('products', 'categories', 'promotions', 'delivery_zones', 'homepage_banners',
                           'product_review', 'product_images') then 'catalog'
    when p_entity_type in ('profiles', 'role_permissions', 'website_settings', 'bank_accounts', 'notification') then 'staff'
    else 'other'
  end
$function$;
CREATE OR REPLACE FUNCTION private.cancel_order_on_rejection()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.status <> 'payment_rejected' or old.status = 'payment_rejected' then return null; end if;
  perform private.release_order_stock(new.id);
  perform private.set_status_note('Payment rejected — order cancelled automatically');
  update public.orders set status = 'cancelled', cancelled_at = now() where id = new.id;
  return null;
end;
$function$;
CREATE OR REPLACE FUNCTION private.customer_email_filter()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.channel = 'email' and (
       new.event_type like 'customer\_order\_%' or new.event_type like 'customer\_topup\_%'
       or exists (select 1 from auth.users u where u.id = new.recipient_user_id and private.is_phone_login(u.email))) then
    return null;
  end if;
  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION private.order_item_service_check()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if exists (select 1 from public.orders o where o.id = new.order_id and o.channel = 'in_store') then return new; end if;
  if new.item_type = 'product' and not private.service_on('shop') then perform private.app_error('service_unavailable', 'shop'); end if;
  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION private.pay_order_from_wallet(p_order_id uuid, p_user uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v public.orders;
begin
  select * into v from public.orders where id = p_order_id for update;
  if not found or v.user_id is distinct from p_user then perform private.app_error('order_not_found'); end if;
  if v.payment_status = 'verified' and v.payment_method = 'wallet' then return; end if; -- idempotent replay
  if v.status <> 'awaiting_payment' or v.payment_status <> 'unpaid' then perform private.app_error('payment_not_allowed'); end if;
  perform private.wallet_post(p_user, -v.total_etb, 'order_payment', null, v.id, 'Order ' || v.order_number);
  perform private.set_status_note('Paid with account balance');
  update public.orders
     set status = 'confirmed', payment_status = 'verified', payment_method = 'wallet', payment_verified_at = now()
   where id = v.id;
  -- The "please pay by bank transfer" messages queued a moment ago no longer apply.
  delete from public.notifications_outbox
   where status = 'pending' and event_type = 'customer_order_placed' and payload ->> 'order_id' = v.id::text;
  -- Staff: a new paid order to prepare.
  perform private.enqueue_notification('wallet_order_paid', 'wallet_order:' || v.id,
    jsonb_build_object('order_id', v.id, 'order_number', v.order_number, 'total_etb', v.total_etb,
      'customer_name', v.customer_name, 'customer_phone', v.customer_phone, 'fulfillment_method', v.fulfillment_method,
      'city', v.city, 'address_line', v.address_line,
      'items', (select jsonb_agg(jsonb_build_object('name', i.name_en, 'quantity', i.quantity)) from public.order_items i where i.order_id = v.id)));
end;
$function$;
CREATE OR REPLACE FUNCTION private.payment_service_check()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.service_on('shop') and exists (select 1 from public.order_items i where i.order_id = new.order_id and i.item_type = 'product') then
    perform private.app_error('service_unavailable', 'shop');
  end if;
  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION private.subject_user(p_entity_type text, p_entity_id text)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case
    when p_entity_id !~ '^[0-9a-fA-F-]{36}$' then null
    when p_entity_type in ('customer_account', 'profiles') then p_entity_id::uuid
    when p_entity_type = 'order' then (select o.user_id from public.orders o where o.id = p_entity_id::uuid)
    when p_entity_type = 'payment_submission' then
      (select o.user_id from public.payment_submissions s join public.orders o on o.id = s.order_id where s.id = p_entity_id::uuid)
    when p_entity_type = 'wallet_topup' then (select t.user_id from public.wallet_topups t where t.id = p_entity_id::uuid)
    when p_entity_type = 'support_ticket' then (select t.user_id from public.support_tickets t where t.id = p_entity_id::uuid)
    else null
  end
$function$;
CREATE OR REPLACE FUNCTION private.telegram_enrich()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  p jsonb := coalesce(new.payload, '{}'::jsonb);
  v_uid uuid;
  v_by uuid;
  v_src bigint;
  v_audit public.audit_logs;
  v_uuid_re constant text := '^[0-9a-fA-F-]{36}$';
begin
  if new.channel <> 'telegram' then return new; end if;
  if coalesce(p ->> 'user_id', '') !~ '^[1-9][0-9]{5}$' then
    if coalesce(p ->> 'order_id', '') ~ v_uuid_re then
      select user_id into v_uid from public.orders where id = (p ->> 'order_id')::uuid;
    end if;
    if v_uid is null and coalesce(p ->> 'topup_id', '') ~ v_uuid_re then
      select user_id into v_uid from public.wallet_topups where id = (p ->> 'topup_id')::uuid;
    end if;
    if v_uid is null and coalesce(p ->> 'number', '') like 'TU-%' then
      select user_id into v_uid from public.wallet_topups where topup_number = p ->> 'number';
    end if;
    if v_uid is null and coalesce(p ->> 'ticket_id', '') ~ v_uuid_re then
      select user_id into v_uid from public.support_tickets where id = (p ->> 'ticket_id')::uuid;
    end if;
    if v_uid is null and new.event_type = 'admin_action' and new.dedupe_key like 'feed:admin:%' then
      select * into v_audit from public.audit_logs where id = nullif(split_part(new.dedupe_key, ':', 3), '')::bigint;
      v_uid := private.subject_user(v_audit.entity_type, v_audit.entity_id);
      v_by := v_audit.actor_id;
    end if;
    if v_uid is null and new.event_type = 'notification_copy' and new.dedupe_key like 'feed:copy:%' then
      v_src := nullif(split_part(new.dedupe_key, ':', 3), '')::bigint;
      select recipient_user_id into v_uid from public.notifications_outbox where id = v_src;
    end if;
    if v_uid is null and new.event_type in ('security_event', 'security_alert') and p ? 'email' then
      select id into v_uid from auth.users where lower(email) = lower(p ->> 'email');
    end if;
    if v_uid is not null then p := p || jsonb_build_object('user_id', private.member_of(v_uid)); end if;
  end if;
  if v_by is null and coalesce(p ->> 'decided_by', p ->> 'by', '') <> '' then
    select id into v_by from public.profiles where full_name = coalesce(p ->> 'decided_by', p ->> 'by') limit 1;
  end if;
  if v_by is not null and not p ? 'by_user_id' then p := p || jsonb_build_object('by_user_id', private.member_of(v_by)); end if;
  new.payload := p;
  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION private.telegram_filter()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.channel <> 'telegram' then return new; end if;
  if new.event_type in ('order_placed', 'order_status', 'order_cancelled', 'payment_rejected', 'notification_copy') then
    return null;
  end if;
  -- 0086: Grafana is the only source of monitoring and security alerts (no switch, no stock group any more).
  if new.event_type in ('delivery_alert', 'delivery_pin_alert', 'document_expiry', 'low_stock', 'out_of_stock', 'stock_test',
                        'security_event', 'security_alert', 'admin_action') then
    return null;
  end if;
  if new.event_type in ('new_order', 'payment_resubmitted') then
    if not private.feed_on('pending_payments') then
      return null;
    end if;
  end if;
  return new;
end;
$function$;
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
    when p_event in ('delivery_update', 'delivery_test') then 'delivery'
    when p_event in ('support_ticket', 'support_reply', 'support_rating', 'support_test') then 'support'
    when p_event in ('shop_order_paid', 'shop_telegram_test', 'shop_telegram_linked', 'shop_telegram_group_removed') then 'shops'
    else 'orders'
  end
$function$;
CREATE OR REPLACE FUNCTION public.admin_activity_by_category(p_category text DEFAULT NULL::text, p_search text DEFAULT NULL::text, p_limit integer DEFAULT 100, p_before_id bigint DEFAULT NULL::bigint, p_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_to timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS TABLE(id bigint, created_at timestamp with time zone, actor_id uuid, actor_name text, actor_role text, action text, entity_type text, entity_id text, entity_label text, before_data jsonb, after_data jsonb, metadata jsonb, category text, actor_member_id text, subject_member_id text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_q text := nullif(btrim(coalesce(p_search, '')), '');
  v_uid uuid;
begin
  perform private.require_permission('audit.view');
  if p_category is not null and p_category not in ('orders', 'payments', 'customers', 'catalog', 'staff', 'security', 'other') then
    perform private.app_error('invalid_request', 'category');
  end if;
  -- A 6-digit search is a User ID: everything that person did, and everything about them.
  if v_q ~ '^[0-9]{6}$' then select c.id into v_uid from public.customer_accounts c where c.member_id = v_q; end if;
  return query
    select a.id, a.created_at, a.actor_id, private.actor_name(a.actor_id), a.actor_role,
           a.action, a.entity_type, a.entity_id,
           case a.entity_type
             when 'order' then (select o.order_number from public.orders o where o.id::text = a.entity_id)
             when 'payment_submission' then (select o.order_number from public.payment_submissions s join public.orders o on o.id = s.order_id where s.id::text = a.entity_id)
             when 'customer_account' then coalesce(
               (select u.email::text from auth.users u where u.id::text = a.entity_id), a.before_data ->> 'email')
             when 'profiles' then private.actor_name(case when a.entity_id ~ '^[0-9a-f-]{36}$' then a.entity_id::uuid end)
             when 'products' then coalesce(a.after_data ->> 'name_en', a.before_data ->> 'name_en')
             when 'support_ticket' then (select t.ticket_number from public.support_tickets t where t.id::text = a.entity_id)
             else null
           end,
           a.before_data, a.after_data, a.metadata, private.activity_category(a.action, a.entity_type),
           private.member_of(a.actor_id), private.member_of(private.subject_user(a.entity_type, a.entity_id))
      from public.audit_logs a
     where (p_category is null or private.activity_category(a.action, a.entity_type) = p_category)
       and (p_before_id is null or a.id < p_before_id)
       and (p_from is null or a.created_at >= p_from) and (p_to is null or a.created_at < p_to)
       and (v_q is null
            or (v_uid is not null and (a.actor_id = v_uid or private.subject_user(a.entity_type, a.entity_id) = v_uid))
            or a.action ilike '%' || v_q || '%' or a.entity_id ilike '%' || v_q || '%'
            or private.actor_name(a.actor_id) ilike '%' || v_q || '%')
     order by a.id desc
     limit greatest(1, least(coalesce(p_limit, 100), 500));
end;
$function$;
CREATE OR REPLACE FUNCTION public.admin_activity_export(p_from timestamp with time zone, p_to timestamp with time zone, p_entity_type text DEFAULT NULL::text)
 RETURNS TABLE(id bigint, created_at timestamp with time zone, actor_name text, actor_role text, action text, entity_type text, entity_id text, entity_label text, before_data jsonb, after_data jsonb, metadata jsonb, actor_member_id text, subject_member_id text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.require_permission('audit.view');
  if p_from is null or p_to is null or p_to <= p_from then perform private.app_error('invalid_request'); end if;
  return query
    select a.id, a.created_at, private.actor_name(a.actor_id), a.actor_role, a.action, a.entity_type, a.entity_id,
           case a.entity_type
             when 'order' then (select o.order_number from public.orders o where o.id::text = a.entity_id)
             when 'customer_account' then coalesce((select u.email::text from auth.users u where u.id::text = a.entity_id), a.before_data ->> 'email')
             when 'products' then coalesce(a.after_data ->> 'name_en', a.before_data ->> 'name_en')
             when 'support_ticket' then (select t.ticket_number from public.support_tickets t where t.id::text = a.entity_id)
             else null
           end,
           a.before_data, a.after_data, a.metadata,
           private.member_of(a.actor_id), private.member_of(private.subject_user(a.entity_type, a.entity_id))
      from public.audit_logs a
     where a.created_at >= p_from and a.created_at < p_to
       and (p_entity_type is null or a.entity_type = p_entity_type)
     order by a.id
     limit 50000;
end;
$function$;
CREATE OR REPLACE FUNCTION public.admin_activity_log(p_entity_type text DEFAULT NULL::text, p_search text DEFAULT NULL::text, p_limit integer DEFAULT 100, p_before_id bigint DEFAULT NULL::bigint)
 RETURNS TABLE(id bigint, created_at timestamp with time zone, actor_id uuid, actor_name text, actor_role text, action text, entity_type text, entity_id text, entity_label text, before_data jsonb, after_data jsonb, metadata jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_q text := nullif(btrim(coalesce(p_search, '')), '');
begin
  perform private.require_permission('audit.view');
  return query
    select a.id, a.created_at, a.actor_id, private.actor_name(a.actor_id), a.actor_role,
           a.action, a.entity_type, a.entity_id,
           case a.entity_type
             when 'order' then (select o.order_number from public.orders o where o.id::text = a.entity_id)
             when 'customer_account' then coalesce(
               (select u.email::text from auth.users u where u.id::text = a.entity_id), a.before_data ->> 'email')
             when 'profiles' then private.actor_name(case when a.entity_id ~ '^[0-9a-f-]{36}$' then a.entity_id::uuid end)
             when 'products' then coalesce(a.after_data ->> 'name_en', a.before_data ->> 'name_en')
             else null
           end,
           a.before_data, a.after_data, a.metadata
      from public.audit_logs a
     where (p_entity_type is null or a.entity_type = p_entity_type)
       and (p_before_id is null or a.id < p_before_id)
       and (v_q is null or a.action ilike '%' || v_q || '%' or a.entity_id ilike '%' || v_q || '%'
            or private.actor_name(a.actor_id) ilike '%' || v_q || '%')
     order by a.id desc
     limit greatest(1, least(coalesce(p_limit, 100), 500));
end;
$function$;
CREATE OR REPLACE FUNCTION public.admin_analytics(p_from date, p_to date, p_bucket text DEFAULT 'day'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_money  boolean := private.has_permission('analytics.view');
  v_bucket text := case when p_bucket in ('day', 'week', 'month') then p_bucket else 'day' end;
  v_from   timestamptz;
  v_to     timestamptz;
  v_result jsonb;
begin
  if not (v_money or private.has_permission('reports.operational')) then
    perform private.app_error('forbidden', 'analytics.view');
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 731 then
    perform private.app_error('invalid_request');
  end if;
  v_from := p_from::timestamp at time zone 'Europe/Warsaw';
  v_to   := (p_to + 1)::timestamp at time zone 'Europe/Warsaw';

  with
  placed as (select * from public.orders where created_at >= v_from and created_at < v_to),
  paid as (select * from public.orders where payment_status = 'verified'
                    and payment_verified_at >= v_from and payment_verified_at < v_to),
  paid_items as (
    select i.*, p.category_id, coalesce(c.parent_id, c.id) as top_category
      from public.order_items i join paid o on o.id = i.order_id
      left join public.products p on p.id = i.product_id
      left join public.categories c on c.id = p.category_id),
  buckets as (
    select generate_series(date_trunc(v_bucket, p_from::timestamp), p_to::timestamp, ('1 ' || v_bucket)::interval)::date as b)
  select jsonb_build_object(
    'money', v_money,
    'bucket', v_bucket,
    'totals', jsonb_build_object(
      'orders_placed', (select count(*) from placed),
      'orders_paid', (select count(*) from paid),
      'orders_expired', (select count(*) from placed where status = 'expired'),
      'orders_cancelled', (select count(*) from placed where status = 'cancelled'),
      'items_sold', (select coalesce(sum(quantity), 0) from paid_items where item_type = 'product'),
      'revenue', case when v_money then (select coalesce(sum(total_etb), 0) from paid) end,
      'products_revenue', case when v_money then (select coalesce(sum(line_total_etb), 0) from paid_items where item_type = 'product') end,
      'delivery_fees', case when v_money then (select coalesce(sum(delivery_fee_etb), 0) from paid) end,
      'discounts', case when v_money then (select coalesce(sum(discount_etb), 0) from paid) end,
      'average_order', case when v_money then (select round(avg(total_etb), 2) from paid) end),
    'series', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'bucket', bk.b,
               'orders', (select count(*) from placed o
                           where date_trunc(v_bucket, (o.created_at at time zone 'Europe/Warsaw'))::date = bk.b),
               'paid', (select count(*) from paid o
                         where date_trunc(v_bucket, (o.payment_verified_at at time zone 'Europe/Warsaw'))::date = bk.b),
               'revenue', case when v_money then (select coalesce(sum(o.total_etb), 0) from paid o
                         where date_trunc(v_bucket, (o.payment_verified_at at time zone 'Europe/Warsaw'))::date = bk.b) end)
             order by bk.b), '[]'::jsonb)
        from buckets bk),
    'by_category', (
      select coalesce(jsonb_agg(x order by x.qty desc), '[]'::jsonb) from (
        select coalesce(c.name_en, 'Other') as name,
               c.department::text as department,
               sum(pi.quantity) as qty,
               case when v_money then sum(pi.line_total_etb) end as revenue
          from paid_items pi left join public.categories c on c.id = pi.top_category
         group by 1, 2) x),
    'best_sellers', (
      select coalesce(jsonb_agg(x order by x.qty desc, x.name), '[]'::jsonb) from (
        select pi.product_id, max(pi.name_en) as name, max(pi.sku) as sku, sum(pi.quantity) as qty,
               case when v_money then sum(pi.line_total_etb) end as revenue
          from paid_items pi where pi.item_type = 'product'
         group by pi.product_id
         order by sum(pi.quantity) desc
         limit 10) x),
    'statuses', (
      select coalesce(jsonb_object_agg(status, n), '{}'::jsonb)
        from (select status::text, count(*) as n from placed group by 1) s),
    'fulfillment', (
      select coalesce(jsonb_object_agg(fulfillment_method, n), '{}'::jsonb)
        from (select fulfillment_method::text, count(*) as n from placed group by 1) s),
    'promotions', (
      select coalesce(jsonb_agg(x order by x.orders desc), '[]'::jsonb) from (
        select pr.title_en as name, pr.code::text as code, count(*) as orders,
               case when v_money then sum(o.discount_etb) end as discount
          from placed o join public.promotions pr on pr.id = o.promotion_id
         where o.status not in ('expired', 'cancelled')
         group by pr.id) x),
    'inventory', jsonb_build_object(
      'active_products', (select count(*) from public.products where status = 'active'),
      'tracked', (select count(*) from public.products where status = 'active' and track_inventory and shop_id = private.house_shop_id()),
      'out_of_stock', (select count(*) from public.products where status = 'active' and track_inventory and shop_id = private.house_shop_id() and stock_quantity <= 0),
      'low_stock', (select count(*) from public.products where status = 'active' and track_inventory and shop_id = private.house_shop_id()
                      and stock_quantity > 0 and stock_quantity <= low_stock_threshold),
      'units_in_stock', (select coalesce(sum(stock_quantity), 0) from public.products where status = 'active' and track_inventory and shop_id = private.house_shop_id()),
      'stock_value', case when v_money then (select coalesce(sum(stock_quantity * coalesce(sale_price_etb, price_etb)), 0)
                       from public.products where status = 'active' and track_inventory and shop_id = private.house_shop_id()) end)
  ) into v_result;
  return v_result;
end;
$function$;
CREATE OR REPLACE FUNCTION public.admin_customer_activity(p_user_id uuid, p_limit integer DEFAULT 200)
 RETURNS TABLE(at timestamp with time zone, kind text, action text, actor_name text, reference text, details jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_id text := p_user_id::text;
begin
  perform private.require_user_permission($1, 'customers.view');
  return query
  select * from (
    -- Admin actions and the customer's own profile changes
    select a.created_at, case when a.actor_id = p_user_id then 'account' else 'admin' end, a.action,
           private.actor_name(a.actor_id), null::text,
           jsonb_strip_nulls(jsonb_build_object('before', a.before_data, 'after', a.after_data,
             'metadata', nullif(a.metadata, '{}'::jsonb), 'actor_role', a.actor_role))
      from public.audit_logs a
     where a.entity_type = 'customer_account' and a.entity_id = v_id
    union all
    -- Supabase Auth events (sign-up, sign-in, password changes ...)
    select e.created_at, 'auth', e.payload ->> 'action',
           case when e.payload ->> 'actor_id' = v_id then null else nullif(e.payload ->> 'actor_username', '') end,
           null, jsonb_strip_nulls(jsonb_build_object('ip', nullif(e.ip_address, '')))
      from auth.audit_log_entries e
     where (e.payload ->> 'actor_id' = v_id or e.payload -> 'traits' ->> 'user_id' = v_id)
       and coalesce(e.payload ->> 'action', '') not in ('token_refreshed', 'token_revoked')
    union all
    select o.created_at, 'order', 'order_placed', null, o.order_number,
           jsonb_build_object('order_id', o.id, 'total_etb', o.total_etb, 'status', o.status)
      from public.orders o where o.user_id = p_user_id
    union all
    select h.created_at, 'order', 'order_status', private.actor_name(h.changed_by), o.order_number,
           jsonb_strip_nulls(jsonb_build_object('order_id', o.id, 'from', h.from_status, 'to', h.to_status, 'note', h.note))
      from public.order_status_history h join public.orders o on o.id = h.order_id
     where o.user_id = p_user_id and h.from_status is not null
    union all
    select s.submitted_at, 'payment', 'payment_submitted', null, o.order_number,
           jsonb_build_object('order_id', o.id, 'amount_etb', s.amount_expected_etb)
      from public.payment_submissions s join public.orders o on o.id = s.order_id
     where o.user_id = p_user_id
    union all
    select s.reviewed_at, 'payment', 'payment_' || s.status::text, private.actor_name(s.reviewed_by), o.order_number,
           jsonb_strip_nulls(jsonb_build_object('order_id', o.id, 'note', s.review_note))
      from public.payment_submissions s join public.orders o on o.id = s.order_id
     where o.user_id = p_user_id and s.reviewed_at is not null
  ) t (at, kind, action, actor_name, reference, details)
  order by t.at desc
  limit greatest(1, least(coalesce(p_limit, 200), 1000));
end;
$function$;
CREATE OR REPLACE FUNCTION public.admin_dashboard_stats(p_days integer DEFAULT 14)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid       uuid := (select auth.uid());
  v_all       boolean := private.has_permission('orders.view_all');
  v_assigned  boolean := private.has_permission('orders.view_assigned');
  v_revenue   boolean := private.has_permission('analytics.view');
  v_days      integer := greatest(1, least(coalesce(p_days, 14), 90));
  v_today     date := (now() at time zone 'Europe/Warsaw')::date;
  v_result    jsonb;
begin
  perform private.require_permission('dashboard.view');

  with visible as (
    -- An order exists once its payment is accepted (verified or later refunded).
    select o.*, coalesce(o.payment_verified_at, o.created_at) as accepted_at from public.orders o
    where (v_all or (v_assigned and o.assigned_to = v_uid))
      and o.payment_status in ('verified', 'refunded')
  )
  select jsonb_build_object(
    -- Paid orders that were later cancelled are not counted (shown separately).
    'orders_total', (select count(*) from visible where status <> 'cancelled'),
    'orders_today', (select count(*) from visible where status <> 'cancelled' and (accepted_at at time zone 'Europe/Warsaw')::date = v_today),
    'orders_cancelled_paid', (select count(*) from visible where status = 'cancelled'),
    'awaiting_processing', (select count(*) from visible where status in ('confirmed', 'processing')),
    'awaiting_payment', 0,
    'pending_payments', case when private.has_permission('payments.view')
        then (select count(*) from public.payment_submissions where status = 'pending') end,
    'products_active', case when private.has_permission('products.view')
        then (select count(*) from public.products where status = 'active') end,
    'low_stock', case when private.has_permission('products.view') or private.has_permission('inventory.manage')
        then (select count(*) from public.products where status = 'active' and track_inventory and shop_id = private.house_shop_id()
              and stock_quantity > 0 and stock_quantity <= low_stock_threshold) end,
    'out_of_stock', case when private.has_permission('products.view') or private.has_permission('inventory.manage')
        then (select count(*) from public.products where status = 'active' and track_inventory and shop_id = private.house_shop_id() and stock_quantity = 0) end,
    -- Revenue = paid orders − refunds, without orders cancelled after payment (same rule as Grafana).
    'revenue_verified_total', case when v_revenue
        then (select coalesce(sum(private.order_net_revenue(o)), 0) from public.orders o where o.payment_status in ('verified', 'refunded')) end,
    'revenue_verified_period', case when v_revenue
        then (select coalesce(sum(private.order_net_revenue(o)), 0) from public.orders o where o.payment_status in ('verified', 'refunded')
              and (o.payment_verified_at at time zone 'Europe/Warsaw')::date > v_today - v_days) end,
    'revenue_gross_total', case when v_revenue
        then (select coalesce(sum(total_etb), 0) from public.orders where payment_status in ('verified', 'refunded')) end,
    'refunds_total', case when v_revenue then (select coalesce(sum(amount_etb), 0) from public.order_refunds) end,
    'cancelled_paid_etb', case when v_revenue
        then (select coalesce(sum(total_etb), 0) from public.orders where payment_status in ('verified', 'refunded') and status = 'cancelled') end,
    'refunds_due_etb', case when v_revenue
        then (select coalesce(sum(private.order_refund_due(o)), 0) from public.orders o where o.status = 'cancelled' and o.payment_verified_at is not null) end,
    'daily', (
      select jsonb_agg(jsonb_build_object(
               'day', d.day,
               'orders', (select count(*) from visible v where (v.accepted_at at time zone 'Europe/Warsaw')::date = d.day),
               'revenue', case when v_revenue then (
                   select coalesce(sum(private.order_net_revenue(o)), 0) from public.orders o
                    where o.payment_status in ('verified', 'refunded')
                      and (o.payment_verified_at at time zone 'Europe/Warsaw')::date = d.day) end)
             order by d.day)
      from (select generate_series(v_today - (v_days - 1), v_today, interval '1 day')::date as day) d
    )
  ) into v_result;
  return v_result;
end;
$function$;
CREATE OR REPLACE FUNCTION public.admin_data_export(p_area text, p_offset integer DEFAULT 0, p_limit integer DEFAULT 1000)
 RETURNS SETOF jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_limit integer := greatest(1, least(coalesce(p_limit, 1000), 1000));
  v_offset integer := greatest(0, coalesce(p_offset, 0));
begin
  perform private.require_permission('data.manage');
  case p_area
    when 'orders' then return query select to_jsonb(t) - array['access_token_hash', 'tracking_code_hash', 'idempotency_key'] from public.orders t order by t.created_at, t.id offset v_offset limit v_limit;
    when 'order_items' then return query select to_jsonb(t) from public.order_items t order by t.order_id, t.id offset v_offset limit v_limit;
    when 'payments' then return query select to_jsonb(t) from public.payment_submissions t order by t.submitted_at, t.id offset v_offset limit v_limit;
    when 'order_history' then return query select to_jsonb(t) from public.order_status_history t order by t.id offset v_offset limit v_limit;
    when 'order_notes' then return query select to_jsonb(t) from public.order_notes t order by t.created_at, t.id offset v_offset limit v_limit;
    when 'customer_accounts' then return query
      select to_jsonb(a) || jsonb_build_object('email', u.email, 'email_confirmed_at', u.email_confirmed_at, 'last_sign_in_at', u.last_sign_in_at, 'banned_until', u.banned_until)
        from public.customer_accounts a left join auth.users u on u.id = a.id order by a.created_at, a.id offset v_offset limit v_limit;
    when 'customers' then return query select to_jsonb(t) from public.customers t order by t.created_at, t.id offset v_offset limit v_limit;
    when 'addresses' then return query select to_jsonb(t) from public.addresses t order by t.created_at, t.id offset v_offset limit v_limit;
    when 'wallet_topups' then return query select to_jsonb(t) from public.wallet_topups t order by t.created_at, t.id offset v_offset limit v_limit;
    when 'wallet_ledger' then return query select to_jsonb(t) from public.wallet_ledger t order by t.id offset v_offset limit v_limit;
    when 'reviews' then return query select to_jsonb(t) from public.product_reviews t order by t.created_at, t.id offset v_offset limit v_limit;
    when 'stock_requests' then return query select to_jsonb(t) from public.stock_alerts t order by t.created_at, t.id offset v_offset limit v_limit;
    when 'products' then return query select to_jsonb(t) - array['search_vector'] from public.products t order by t.created_at, t.id offset v_offset limit v_limit;
    when 'product_images' then return query select to_jsonb(t) from public.product_images t order by t.product_id, t.sort_order, t.id offset v_offset limit v_limit;
    when 'categories' then return query select to_jsonb(t) from public.categories t order by t.department, t.sort_order, t.id offset v_offset limit v_limit;
    when 'inventory' then return query select to_jsonb(t) from public.inventory_movements t order by t.id offset v_offset limit v_limit;
    when 'promotions' then return query select to_jsonb(t) from public.promotions t order by t.created_at, t.id offset v_offset limit v_limit;
    when 'promotion_customers' then return query select to_jsonb(t) from public.promotion_customers t order by t.created_at offset v_offset limit v_limit;
    when 'delivery_zones' then return query select to_jsonb(t) from public.delivery_zones t order by t.id offset v_offset limit v_limit;
    when 'bank_accounts' then return query select to_jsonb(t) from public.bank_accounts t order by t.id offset v_offset limit v_limit;
    when 'banners' then return query select to_jsonb(t) from public.homepage_banners t order by t.id offset v_offset limit v_limit;
    when 'settings' then return query select to_jsonb(t) from public.website_settings t order by t.key offset v_offset limit v_limit;
    when 'staff' then return query
      select to_jsonb(p) || jsonb_build_object('email', u.email, 'role', r.key)
        from public.profiles p left join auth.users u on u.id = p.id left join public.admin_roles r on r.id = p.role_id
       order by p.created_at, p.id offset v_offset limit v_limit;
    when 'activity_log' then return query select to_jsonb(t) from public.audit_logs t order by t.id offset v_offset limit v_limit;
    when 'security_events' then return query select to_jsonb(t) from public.security_events t order by t.id offset v_offset limit v_limit;
    when 'blocked_emails' then return query select to_jsonb(t) from public.blocked_emails t order by t.created_at offset v_offset limit v_limit;
    else perform private.app_error('invalid_request', 'area');
  end case;
end;
$function$;
CREATE OR REPLACE FUNCTION public.admin_data_export_areas()
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select array[
    'orders', 'order_items', 'payments', 'order_history', 'order_notes',
    'customer_accounts', 'customers', 'addresses', 'wallet_topups', 'wallet_ledger', 'reviews', 'stock_requests',
    'products', 'product_images', 'categories', 'inventory', 'promotions', 'promotion_customers',
    'delivery_zones', 'bank_accounts', 'banners', 'settings', 'staff', 'activity_log',
    'security_events', 'blocked_emails']
$function$;
CREATE OR REPLACE FUNCTION public.admin_log_export(p_kind text, p_metadata jsonb DEFAULT '{}'::jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  -- Excel downloads are for the Super Admin only.
  if coalesce(private.current_role_key(), '') <> 'super_admin' or not private.mfa_verified() then perform private.app_error('forbidden'); end if;
  if p_kind = 'orders' then perform private.require_permission('orders.view_all');
  elsif p_kind = 'activity' then perform private.require_permission('audit.view');
  elsif p_kind = 'payments' then perform private.require_permission('payments.view');
  elsif p_kind = 'sales' then perform private.require_permission('analytics.view');
  elsif p_kind = 'all' then perform private.require_permission('data.manage');
  elsif p_kind = 'notifications' then perform private.require_permission('settings.manage');
  elsif p_kind = 'users' then perform private.require_permission('security.manage');
  elsif p_kind = 'support' then perform private.require_permission('support.view');
  elsif p_kind = 'customers' then perform private.require_permission('customers.view');
  elsif p_kind = 'products' then perform private.require_permission('products.view');
  elsif p_kind = 'wallet' then perform private.require_permission('wallet.manage');
  elsif p_kind = 'kpi' then perform private.require_permission('kpi.view');
  elsif p_kind = 'promotions' then perform private.require_permission('promotions.manage');
  elsif p_kind = 'courier_orders' then perform private.require_permission('couriers.manage');
  elsif p_kind = 'partner_orders' then perform private.require_permission('partners.manage');
  elsif p_kind = 'refunds' then perform private.require_permission('refunds.manage');
  elsif p_kind = 'finance_payouts' then perform private.require_permission('finance.payouts');
  else perform private.app_error('invalid_request');
  end if;
  if p_metadata is null or jsonb_typeof(p_metadata) <> 'object' or length(p_metadata::text) > 2000 then
    perform private.app_error('invalid_request');
  end if;
  perform private.audit('export_' || p_kind, 'export', null, null, null, p_metadata);
end;
$function$;
CREATE OR REPLACE FUNCTION public.admin_prepare_customer_delete(p_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v jsonb;
begin
  perform private.require_user_permission($1, 'customers.manage');
  perform private.assert_manageable_customer(p_user_id);
  if exists (select 1 from public.orders where user_id = p_user_id) then
    perform private.app_error('has_orders');
  end if;
  select jsonb_build_object('email', u.email, 'full_name', c.full_name, 'phone', c.phone,
                            'created_at', u.created_at, 'email_confirmed_at', u.email_confirmed_at)
    into v
    from auth.users u left join public.customer_accounts c on c.id = u.id
   where u.id = p_user_id;
  return v;
end;
$function$;
CREATE OR REPLACE FUNCTION public.admin_queue_group_test(p_group text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.require_permission('settings.manage');
  if p_group not in ('receipts', 'support', 'delivery') then perform private.app_error('invalid_request'); end if;
  perform private.enqueue_notification(p_group || '_test', p_group || '_test:' || gen_random_uuid(),
    jsonb_build_object('requested_by', private.actor_name(auth.uid()), 'requested_at', now()));
end;
$function$;
CREATE OR REPLACE FUNCTION public.admin_remove_staff(p_user_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_super smallint;
  v_p public.profiles;
begin
  perform private.require_user_permission($1, 'staff.manage');
  if p_user_id = (select auth.uid()) then perform private.app_error('cannot_modify_self'); end if;
  select id into v_super from public.admin_roles where key = 'super_admin';
  perform pg_advisory_xact_lock(hashtext('staff_roles'));
  select * into v_p from public.profiles where id = p_user_id and removed_at is null for update;
  if not found then perform private.app_error('not_found'); end if;
  -- Recorded by the profiles audit trigger (activity log + Telegram admin feed).
  update public.profiles set is_active = false, removed_at = now(), removed_by = (select auth.uid()) where id = p_user_id;
  if not exists (select 1 from public.profiles where role_id = v_super and is_active) then
    perform private.app_error('last_super_admin');
  end if;
  -- Unassign their open work so nothing is stuck with someone who has left.
  update public.orders set assigned_to = null where assigned_to = p_user_id
     and status not in ('completed', 'cancelled', 'expired');
  return v_p.full_name;
end;
$function$;
CREATE OR REPLACE FUNCTION public.admin_reset_test_data(p_confirm text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_counts jsonb;
  n_orders int; n_customers int; n_accounts int; n_topups int; n_reviews int; n_audit int;
begin
  perform private.require_permission('data.manage');
  if p_confirm is distinct from public.admin_reset_phrase() then
    perform private.app_error('invalid_request', 'confirmation');
  end if;
  if not exists (select 1 from public.audit_logs where action = 'export_all' and actor_id = v_uid and created_at > now() - interval '30 minutes') then
    perform private.app_error('invalid_request', 'export_first');
  end if;
  -- One reset at a time.
  perform pg_advisory_xact_lock(hashtext('admin_reset_test_data'));

  select count(*) into n_orders from public.orders;
  select count(*) into n_customers from public.customers;
  select count(*) into n_accounts from auth.users u where not exists (select 1 from public.profiles p where p.id = u.id);
  select count(*) into n_topups from public.wallet_topups;
  select count(*) into n_reviews from public.product_reviews;

  perform set_config('app.data_reset', 'on', true);
  perform set_config('app.audit_purge', 'on', true);

  -- ("where true": Supabase refuses DELETE without WHERE on API calls)
  delete from public.inventory_movements where order_id is not null;   -- stock levels stay as they are now
  delete from public.wallet_ledger where true;
  delete from public.wallet_topups where true;
  delete from public.product_reviews where true;
  delete from public.stock_alerts where true;
  delete from public.customer_carts where true;
  delete from public.push_subscriptions where true;
  delete from public.courier_notifications where true;  -- courier app (0070): before the orders they point to
  delete from public.courier_earnings where true;
  delete from public.courier_payouts where true;
  delete from public.partner_earnings where true;     -- partner shops (0073)
  delete from public.partner_payouts where true;
  delete from public.order_refunds where true;       -- refunds (0081): before the orders
  delete from public.orders where true;                -- items, payments, history, notes
  delete from public.customers where true;             -- addresses
  delete from public.notifications_outbox where true;
  delete from public.rate_limits where true;
  delete from public.security_events where true;
  -- Before the accounts: their activity entries would otherwise need an (forbidden) update.
  delete from public.audit_logs where action not in ('audit_cleared', 'data_reset');
  get diagnostics n_audit = row_count;
  -- Customer sign-in accounts (staff are kept).
  delete from auth.users u where not exists (select 1 from public.profiles p where p.id = u.id);

  -- New numbering for the real shop.
  alter sequence public.order_number_seq restart with 10001;
  alter sequence public.wallet_topup_number_seq restart with 1001;

  perform set_config('app.data_reset', 'off', true);
  perform set_config('app.audit_purge', 'off', true);

  v_counts := jsonb_build_object('orders', n_orders, 'customers', n_customers, 'customer_accounts', n_accounts,
                                 'wallet_topups', n_topups, 'reviews', n_reviews, 'activity_entries', n_audit, 'reset_at', now());
  perform private.audit('data_reset', 'data', null, null, null, v_counts);
  return v_counts;
end;
$function$;
CREATE OR REPLACE FUNCTION public.admin_review_payment(p_submission_id uuid, p_decision text, p_note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_sub   public.payment_submissions;
  v_order public.orders;
  v_note  text := nullif(btrim(coalesce(p_note, '')), '');
begin
  perform private.require_permission('payments.verify');

  select * into v_sub from public.payment_submissions where id = p_submission_id;
  if not found then perform private.app_error('not_found'); end if;
  -- Lock order first, then submission (same order everywhere)
  select * into v_order from public.orders where id = v_sub.order_id for update;
  select * into v_sub from public.payment_submissions where id = p_submission_id for update;

  if v_sub.status <> 'pending' or v_order.status <> 'pending_verification' then
    perform private.app_error('already_reviewed');
  end if;

  if p_decision = 'verified' then
    update public.payment_submissions
       set status = 'verified', reviewed_by = (select auth.uid()), reviewed_at = now(), review_note = v_note
     where id = v_sub.id;
    perform private.set_status_note(coalesce(v_note, 'Payment verified'));
    update public.orders
       set status = 'confirmed', payment_status = 'verified',
           payment_verified_at = now(), payment_verified_by = (select auth.uid())
     where id = v_order.id;
  elsif p_decision = 'rejected' then
    if v_note is null then perform private.app_error('note_required'); end if;
    update public.payment_submissions
       set status = 'rejected', reviewed_by = (select auth.uid()), reviewed_at = now(), review_note = v_note
     where id = v_sub.id;
    perform private.set_status_note(v_note);
    update public.orders
       set status = 'payment_rejected', payment_status = 'rejected',
           payment_due_at = greatest(payment_due_at, now() + make_interval(
             hours => coalesce((private.setting('delivery') ->> 'payment_window_hours')::integer, 24)))
     where id = v_order.id;
  else
    perform private.app_error('invalid_decision');
  end if;

  perform private.audit('payment_' || p_decision, 'payment_submission', v_sub.id::text,
    jsonb_build_object('status', v_sub.status), jsonb_build_object('status', p_decision, 'note', v_note),
    jsonb_build_object('order_id', v_order.id, 'order_number', v_order.order_number));

  perform private.enqueue_notification('payment_' || p_decision, 'payment_review:' || v_sub.id,
    jsonb_build_object('order_number', v_order.order_number, 'total_etb', v_order.total_etb,
                       'decision', p_decision, 'note', v_note, 'reviewer', private.current_role_key()));
end;
$function$;
CREATE OR REPLACE FUNCTION public.admin_sales_report(p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_from timestamptz;
  v_to   timestamptz;
  v jsonb;
begin
  perform private.require_permission('analytics.view');
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then
    perform private.app_error('invalid_request');
  end if;
  v_from := p_from::timestamp at time zone 'Europe/Warsaw';
  v_to   := (p_to + 1)::timestamp at time zone 'Europe/Warsaw';

  with
  placed as (select * from public.orders where created_at >= v_from and created_at < v_to),
  paid as (select * from public.orders where payment_verified_at >= v_from and payment_verified_at < v_to
             and payment_status in ('verified', 'refunded')),
  paid_items as (select i.* from public.order_items i join paid o on o.id = i.order_id),
  topups as (select * from public.wallet_topups where status = 'verified' and reviewed_at >= v_from and reviewed_at < v_to),
  cancelled_paid as (
    select o.*, h.created_at as cancelled_on from public.orders o
      join lateral (select created_at from public.order_status_history
                     where order_id = o.id and to_status = 'cancelled' order by id desc limit 1) h on true
     where o.status = 'cancelled' and o.payment_verified_at is not null
       and h.created_at >= v_from and h.created_at < v_to),
  wallet_refunds as (select * from public.wallet_ledger where kind = 'refund' and created_at >= v_from and created_at < v_to),
  days as (select generate_series(p_from::timestamp, p_to::timestamp, interval '1 day')::date as d),
  addis as (select o.*, (o.payment_verified_at at time zone 'Europe/Warsaw')::date as d from paid o)
  select jsonb_build_object(
    'from', p_from, 'to', p_to,
    'totals', jsonb_build_object(
      'orders_placed', (select count(*) from placed),
      'orders_paid', (select count(*) from paid),
      'sales', (select coalesce(sum(total_etb), 0) from paid),
      'products_sales', (select coalesce(sum(line_total_etb), 0) from paid_items where item_type = 'product'),
      'delivery_fees', (select coalesce(sum(delivery_fee_etb), 0) from paid),
      'discounts', (select coalesce(sum(discount_etb), 0) from paid),
      'average_order', (select coalesce(round(avg(total_etb), 2), 0) from paid),
      'paid_by_bank', (select coalesce(sum(total_etb), 0) from paid where payment_method = 'bank_transfer' and channel = 'online'),
      'in_store_sales', (select coalesce(sum(total_etb), 0) from paid where channel = 'in_store'),
      'in_store_count', (select count(*) from paid where channel = 'in_store'),
      'in_store_cash', (select coalesce(sum(total_etb), 0) from paid where channel = 'in_store' and payment_method = 'cash'),
      'in_store_mobile', (select coalesce(sum(total_etb), 0) from paid where channel = 'in_store' and payment_method = 'mobile_money'),
      'in_store_bank', (select coalesce(sum(total_etb), 0) from paid where channel = 'in_store' and payment_method = 'bank_transfer'),
      'paid_by_wallet', (select coalesce(sum(total_etb), 0) from paid where payment_method = 'wallet'),
      'topups_count', (select count(*) from topups),
      'topups_amount', (select coalesce(sum(amount_etb), 0) from topups),
      'cash_in', (select coalesce(sum(total_etb), 0) from paid where payment_method = 'bank_transfer' and channel = 'online')
                 + (select coalesce(sum(total_etb), 0) from paid where channel = 'in_store')
                 + (select coalesce(sum(amount_etb), 0) from topups),
      'cancelled_after_payment_count', (select count(*) from cancelled_paid),
      'cancelled_after_payment_bank', (select coalesce(sum(total_etb), 0) from cancelled_paid where payment_method = 'bank_transfer'),
      'wallet_refunds', (select coalesce(sum(amount_etb), 0) from wallet_refunds)),
    'by_bank', (
      select coalesce(jsonb_agg(x order by x ->> 'bank', x ->> 'account'), '[]'::jsonb) from (
        select jsonb_build_object('bank', bank, 'account', account,
                 'orders', sum(orders), 'orders_amount', sum(orders_amount), 'topups', sum(topups), 'topups_amount', sum(topups_amount),
                 'total', sum(orders_amount) + sum(topups_amount)) as x
          from (
            select coalesce(bank_snapshot ->> 'bank_name', '—') as bank, coalesce(bank_snapshot ->> 'account_number', '—') as account,
                   count(*) as orders, sum(total_etb) as orders_amount, 0 as topups, 0::numeric as topups_amount
              from paid where payment_method = 'bank_transfer' and channel = 'online' group by 1, 2
            union all
            select coalesce(bank_snapshot ->> 'bank_name', '—'), coalesce(bank_snapshot ->> 'account_number', '—'), 0, 0, count(*), sum(amount_etb)
              from topups group by 1, 2) u
         group by bank, account) t),
    'by_day', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'day', dd.d,
               'placed', (select count(*) from placed o where (o.created_at at time zone 'Europe/Warsaw')::date = dd.d),
               'paid', (select count(*) from addis a where a.d = dd.d),
               'sales', (select coalesce(sum(a.total_etb), 0) from addis a where a.d = dd.d),
               'bank', (select coalesce(sum(a.total_etb), 0) from addis a where a.d = dd.d and a.payment_method = 'bank_transfer'),
               'wallet', (select coalesce(sum(a.total_etb), 0) from addis a where a.d = dd.d and a.payment_method = 'wallet'),
               'topups', (select coalesce(sum(t.amount_etb), 0) from topups t where (t.reviewed_at at time zone 'Europe/Warsaw')::date = dd.d))
             order by dd.d), '[]'::jsonb) from days dd),
    'by_staff', (
      select coalesce(jsonb_agg(jsonb_build_object('name', name, 'payments', n, 'amount', amount) order by n desc), '[]'::jsonb) from (
        select private.actor_name(payment_verified_by) as name, count(*) as n, sum(total_etb) as amount
          from paid where payment_method = 'bank_transfer' group by payment_verified_by) s),
    'top_products', (
      select coalesce(jsonb_agg(jsonb_build_object('name', name_en, 'sku', sku, 'quantity', q, 'amount', amount) order by q desc, amount desc), '[]'::jsonb) from (
        select name_en, sku, sum(quantity) as q, sum(line_total_etb) as amount
          from paid_items where item_type = 'product' group by name_en, sku order by 3 desc, 4 desc limit 15) tp),
    'cancelled_after_payment', (
      select coalesce(jsonb_agg(jsonb_build_object('order_number', c.order_number, 'total', c.total_etb, 'method', c.payment_method,
               'cancelled_at', c.cancelled_on, 'customer', c.customer_name) order by c.cancelled_on), '[]'::jsonb)
        from cancelled_paid c)
  ) into v;
  return v;
end;
$function$;
CREATE OR REPLACE FUNCTION public.admin_stalled_checkouts(p_hours integer DEFAULT 2)
 RETURNS TABLE(kind text, since timestamp with time zone, user_id uuid, email text, full_name text, phone text, reference text, entity_id uuid, amount_etb numeric, item_count integer, status text, items jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_cutoff timestamptz := now() - make_interval(hours => greatest(1, least(coalesce(p_hours, 2), 720)));
begin
  perform private.require_permission('customers.view');
  return query
  select * from (
    select 'unpaid_order'::text, o.updated_at, o.user_id, u.email::text, coalesce(c.full_name, o.customer_name),
           coalesce(c.phone, o.customer_phone), o.order_number, o.id, o.total_etb,
           (select coalesce(sum(i.quantity), 0)::int from public.order_items i where i.order_id = o.id),
           o.status::text, null::jsonb
      from public.orders o
      left join auth.users u on u.id = o.user_id
      left join public.customer_accounts c on c.id = o.user_id
     where o.status in ('awaiting_payment', 'payment_rejected') and o.updated_at < v_cutoff
    union all
    select 'basket', k.updated_at, k.user_id, u.email::text, c.full_name, c.phone, null, null,
           (select sum(coalesce(p.sale_price_etb, p.price_etb) * (e ->> 'quantity')::int)
              from jsonb_array_elements(k.items) e join public.products p on p.id = (e ->> 'product_id')::uuid),
           k.item_count, null,
           (select jsonb_agg(jsonb_build_object('name', coalesce(p.name_en, '?'), 'quantity', (e ->> 'quantity')::int))
              from jsonb_array_elements(k.items) e left join public.products p on p.id = (e ->> 'product_id')::uuid)
      from public.customer_carts k
      join auth.users u on u.id = k.user_id
      left join public.customer_accounts c on c.id = k.user_id
     where k.item_count > 0 and k.updated_at < v_cutoff and k.updated_at > now() - interval '30 days'
       and private.is_active_user(k.user_id)
  ) t
  order by 2 desc
  limit 500;
end;
$function$;
CREATE OR REPLACE FUNCTION public.admin_telegram_feed()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.require_permission('settings.manage');
  return jsonb_build_object('security', private.feed_on('security'), 'admin', private.feed_on('admin'),
                            'notifications', private.feed_on('notifications'), 'order_progress', private.feed_on('order_progress'),
                            'pending_payments', private.feed_on('pending_payments'));
end;
$function$;
CREATE OR REPLACE FUNCTION public.admin_update_order_status(p_order_id uuid, p_status order_status, p_note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_order public.orders;
  v_note  text := nullif(btrim(coalesce(p_note, '')), '');
  v_ok    boolean;
  -- Delivery and partner-shop orders move forward only through "Ready" + the courier / Business apps.
  v_app   boolean;
begin
  if not private.can_view_order(p_order_id) then perform private.app_error('not_found'); end if;
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then perform private.app_error('not_found'); end if;
  v_app := v_order.fulfillment_method = 'delivery' or v_order.partner_shop_id is not null;

  v_ok := case
    when p_status = 'cancelled' then v_order.status in
      ('awaiting_payment', 'payment_rejected', 'pending_verification', 'confirmed', 'processing', 'out_for_delivery', 'ready_for_pickup')
    when v_order.status = 'confirmed' then p_status = 'processing' and v_order.assigned_to is not null
    when v_order.status = 'processing' then p_status = 'ready_for_pickup' and not v_app
    when v_order.status = 'ready_for_pickup' then p_status = 'completed' and not v_app
    else false
  end;
  if not v_ok then
    if v_order.status = 'confirmed' and p_status = 'processing' then perform private.app_error('staff_required'); end if;
    perform private.app_error('invalid_transition', v_order.status::text || '->' || p_status::text || case when v_app then ' (courier app)' else '' end);
  end if;

  if p_status = 'cancelled' then
    perform private.require_permission('orders.manage');
    if v_note is null then perform private.app_error('note_required'); end if;
    perform private.release_order_stock(v_order.id);
    perform private.enqueue_notification('order_cancelled', 'order_cancelled:' || v_order.id,
      jsonb_build_object('order_number', v_order.order_number, 'note', v_note,
                         'refund_required', v_order.payment_status = 'verified'));
    if v_order.courier_id is not null then
      perform private.notify_courier(v_order.courier_id, 'cancelled', 'Cancelled: ' || v_order.order_number,
        'Cancelled by the office: ' || left(v_note, 200) || case when v_order.status in ('out_for_delivery', 'ready_for_pickup') then ' — bring the parcel back to the office.' else '' end, v_order.id);
    end if;
    if v_order.courier_id is not null or v_order.partner_shop_id is not null then
      perform private.delivery_event(v_order, 'cancelled', jsonb_build_object('reason', v_note, 'shop', v_order.partner_snapshot ->> 'name', 'was', v_order.status));
    end if;
  elsif not (private.has_permission('orders.manage') or private.has_permission('orders.update_fulfillment')) then
    perform private.app_error('forbidden', 'orders.update_fulfillment');
  end if;

  perform private.set_status_note(v_note);
  update public.orders
     set status = p_status,
         ready_at = case when p_status = 'ready_for_pickup' then coalesce(ready_at, now()) else ready_at end,
         cancelled_at = case when p_status = 'cancelled' then now() else cancelled_at end
   where id = v_order.id;

  perform private.audit('order_status', 'order', v_order.id::text,
    jsonb_build_object('status', v_order.status), jsonb_build_object('status', p_status, 'note', v_note));
end;
$function$;
CREATE OR REPLACE FUNCTION public.customer_cancel_order(p_order_id uuid, p_reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_order public.orders;
  v_reason text := nullif(left(btrim(coalesce(p_reason, '')), 500), '');
  v_note text;
begin
  if not private.is_active_customer() then perform private.app_error('login_required'); end if;
  select * into v_order from public.orders where id = p_order_id and user_id = (select auth.uid()) for update;
  if not found then perform private.app_error('not_found'); end if;
  -- Until staff approve the payment (a verified / balance-paid order is handled by the shop).
  if v_order.status not in ('awaiting_payment', 'pending_verification', 'payment_rejected') or v_order.payment_status in ('verified', 'refunded') then
    perform private.app_error('invalid_transition', v_order.status::text || '->cancelled');
  end if;
  v_note := 'Cancelled by the customer' || coalesce(': ' || v_reason, '');
  perform private.release_order_stock(v_order.id);
  -- A receipt still waiting for approval is closed (kept for the records).
  update public.payment_submissions
     set status = 'rejected', reviewed_at = now(), review_note = 'Order cancelled by the customer'
   where order_id = v_order.id and status = 'pending';
  perform private.set_status_note(v_note);
  update public.orders set status = 'cancelled', cancelled_at = now() where id = v_order.id;
  perform private.audit('order_status', 'order', v_order.id::text,
    jsonb_build_object('status', v_order.status), jsonb_build_object('status', 'cancelled', 'note', v_note),
    jsonb_build_object('by', 'customer', 'order_number', v_order.order_number));
end;
$function$;
CREATE OR REPLACE FUNCTION public.customer_create_ticket(p_category text, p_order_number text, p_subject text, p_details text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := (select auth.uid());
  v_number text := nullif(upper(regexp_replace(coalesce(p_order_number, ''), '\s', '', 'g')), '');
  v_order public.orders;
  v_subject text := nullif(left(btrim(coalesce(p_subject, '')), 120), '');
  v_details text := btrim(coalesce(p_details, ''));
  v_ticket public.support_tickets;
begin
  if not private.is_active_customer() then perform private.app_error('login_required'); end if;
  if p_category not in ('order', 'payment', 'delivery', 'wallet', 'account', 'product', 'app', 'other') then
    perform private.app_error('invalid_request', 'category');
  end if;
  if char_length(v_details) < 10 or char_length(v_details) > 3000 then perform private.app_error('invalid_request', 'details'); end if;
  if p_category = 'other' and (v_subject is null or char_length(v_subject) < 3) then perform private.app_error('invalid_request', 'subject'); end if;
  if (select count(*) from public.support_tickets where user_id = v_uid and created_at > now() - interval '1 day') >= 10
     or (select count(*) from public.support_tickets where user_id = v_uid and status in ('open', 'in_progress', 'waiting_customer')) >= 5 then
    perform private.app_error('rate_limited');
  end if;
  if v_number is not null then
    v_number := regexp_replace(v_number, '^ET-?', 'ET-');
    select * into v_order from public.orders where order_number = v_number and user_id = v_uid;
    if not found then perform private.app_error('order_not_found'); end if;
  elsif p_category in ('order', 'payment', 'delivery') then
    perform private.app_error('order_not_found');
  end if;
  insert into public.support_tickets (user_id, category, order_id, order_number, subject, details)
  values (v_uid, p_category, v_order.id, v_order.order_number,
          coalesce(v_subject, case p_category
            when 'order' then 'Order problem' when 'payment' then 'Payment problem' when 'delivery' then 'Delivery or pickup'
            when 'wallet' then 'My balance' when 'account' then 'My account'
            when 'product' then 'Product question' when 'app' then 'Website or app problem' end),
          v_details)
  returning * into v_ticket;
  perform private.audit('ticket_created', 'support_ticket', v_ticket.id::text, null,
    jsonb_build_object('category', p_category, 'subject', v_ticket.subject), jsonb_build_object('ticket_number', v_ticket.ticket_number));
  perform private.enqueue_notification('support_ticket', 'support_ticket:' || v_ticket.id,
    jsonb_build_object('ticket_id', v_ticket.id, 'number', v_ticket.ticket_number, 'category', p_category, 'subject', v_ticket.subject,
      'details', left(v_details, 1500), 'order_number', v_ticket.order_number, 'user_id', private.member_of(v_uid),
      'customer', (select full_name from public.customer_accounts where id = v_uid),
      'email', (select email::text from auth.users where id = v_uid)));
  return jsonb_build_object('ticket_id', v_ticket.id, 'ticket_number', v_ticket.ticket_number);
end;
$function$;
CREATE OR REPLACE FUNCTION public.expire_unpaid_orders()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_id uuid;
  v_count integer := 0;
begin
  perform private.set_status_note('Payment window elapsed');
  for v_id in
    select id from public.orders
     where status in ('awaiting_payment', 'payment_rejected') and payment_due_at < now()
     order by payment_due_at
     limit 500
     for update skip locked
  loop
    perform private.release_order_stock(v_id);
    update public.orders set status = 'expired' where id = v_id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$function$;
CREATE OR REPLACE FUNCTION public.metrics_snapshot()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with t as (
    select date_trunc('day', now() at time zone 'Europe/Warsaw') at time zone 'Europe/Warsaw' as day,
           date_trunc('month', now() at time zone 'Europe/Warsaw') at time zone 'Europe/Warsaw' as month
  )
  select jsonb_build_object(
    'orders_by_status', (select coalesce(jsonb_object_agg(s, n), '{}'::jsonb) from (
        select status::text as s, count(*) as n from public.orders
         where status not in ('completed', 'cancelled', 'expired') or updated_at >= (select day from t) group by 1) x),
    'orders_paid_today', (select count(*) from public.orders where payment_verified_at >= (select day from t)),
    'orders_created_today', (select count(*) from public.orders where created_at >= (select day from t)),
    'orders_completed_today', (select count(*) from public.orders where status = 'completed' and updated_at >= (select day from t)),
    'orders_cancelled_today', (select count(*) from public.orders where status = 'cancelled' and cancelled_at >= (select day from t)),
    -- Revenue = orders paid in the period, minus refunds, without orders cancelled after payment (same rule as the dashboard).
    'revenue_today_etb', (select coalesce(sum(private.order_net_revenue(o)), 0) from public.orders o where o.payment_status in ('verified', 'refunded') and o.payment_verified_at >= (select day from t)),
    'revenue_month_etb', (select coalesce(sum(private.order_net_revenue(o)), 0) from public.orders o where o.payment_status in ('verified', 'refunded') and o.payment_verified_at >= (select month from t)),
    'revenue_gross_month_etb', (select coalesce(sum(total_etb), 0) from public.orders where payment_status in ('verified', 'refunded') and payment_verified_at >= (select month from t)),
    'orders_cancelled_after_payment_month', (select count(*) from public.orders where status = 'cancelled' and payment_verified_at is not null and cancelled_at >= (select month from t)),
    'refunds_due_etb', (select coalesce(sum(private.order_refund_due(o)), 0) from public.orders o where o.status = 'cancelled' and o.payment_verified_at is not null),
    'refunds_today_etb', (select coalesce(sum(amount_etb), 0) from public.order_refunds where created_at >= (select day from t)),
    'refunds_month_etb', (select coalesce(sum(amount_etb), 0) from public.order_refunds where created_at >= (select month from t)),
    'payments_pending', (select count(*) from public.payment_submissions where status = 'pending'),
    'payments_oldest_pending_minutes', (select coalesce(extract(epoch from now() - min(submitted_at)) / 60, 0)::int from public.payment_submissions where status = 'pending'),
    'topups_pending', (select count(*) from public.wallet_topups where status = 'pending'),
    'deliveries', (select jsonb_build_object(
        'waiting_courier', count(*) filter (where status in ('confirmed', 'processing') and courier_id is null),
        'to_pick_up', count(*) filter (where status in ('confirmed', 'processing') and courier_id is not null),
        'on_the_way', count(*) filter (where status = 'out_for_delivery'),
        'at_partner_shops', count(*) filter (where status = 'ready_for_pickup' and partner_shop_id is not null),
        'locked', count(*) filter (where status in ('out_for_delivery', 'ready_for_pickup') and (delivery_code_tries >= 5 or handoff_tries >= 5)))
        from public.orders where payment_status = 'verified' and (fulfillment_method = 'delivery' or partner_shop_id is not null)
          and status in ('confirmed', 'processing', 'out_for_delivery', 'ready_for_pickup')),
    'deliveries_late', (select coalesce(jsonb_object_agg(kind, n), '{}'::jsonb) from (select kind, count(*) as n from private.delivery_overdue() group by 1) x),
    'delivered_today', (select count(*) from public.orders where status = 'completed' and delivered_at >= (select day from t)),
    'couriers_online', (select count(*) from public.courier_profiles cp join public.profiles p on p.id = cp.profile_id and p.is_active where cp.on_duty),
    'couriers_active', (select count(*) from public.profiles p join public.admin_roles r on r.id = p.role_id and r.key = 'courier' where p.is_active and p.removed_at is null),
    'wrong_pins_today', (select count(*) from public.audit_logs where action = 'pin_wrong' and created_at >= (select day from t)),
    'support_open', (select count(*) from public.support_tickets where status in ('open', 'in_progress')),
    'accounts_pending_approval', (select count(*) from public.customer_accounts where approval_status = 'pending'),
    'signups_today', (select count(*) from public.customer_accounts where created_at >= (select day from t)),
    'customers_total', (select count(*) from public.customer_accounts),
    'products_active', (select count(*) from public.products where status = 'active'),
    'products_low_stock', (select count(*) from public.products where status = 'active' and track_inventory and shop_id = private.house_shop_id() and stock_quantity > 0 and stock_quantity <= low_stock_threshold),
    'products_out_of_stock', (select count(*) from public.products where status = 'active' and track_inventory and shop_id = private.house_shop_id() and stock_quantity <= 0),
    'notifications_24h', (select coalesce(jsonb_object_agg(s, n), '{}'::jsonb) from (
        select status::text as s, count(*) as n from public.notifications_outbox where created_at > now() - interval '24 hours' group by 1) x),
    'notifications_backlog', (select count(*) from public.notifications_outbox where status in ('pending', 'failed') and created_at < now() - interval '10 minutes'),
    'security_high_risk_emails', (select count(*) from (select distinct lower(s.email) as e from public.security_events s
        where s.created_at > now() - interval '24 hours' and s.email is not null and s.kind <> 'admin_login_success') x
        where not private.email_is_blocked(x.e) and private.email_risk_24h(x.e) >= 6),
    'staff_signins_today', (select count(*) from public.security_events where kind = 'admin_login_success' and created_at >= (select day from t)),
    'admin_changes_15m', (select count(*) from public.audit_logs a where a.created_at > now() - interval '15 minutes' and private.is_sensitive_admin_action(a.action, a.entity_type)),
    'admin_changes_today', (select count(*) from public.audit_logs a where a.created_at >= (select day from t) and private.is_sensitive_admin_action(a.action, a.entity_type)),
    -- 0085: last 15 minutes by kind (one Grafana alert per failed sign-in burst).
    'security_events_15m', (select coalesce(jsonb_object_agg(kind, n), '{}'::jsonb) from (
        select kind, count(*) as n from public.security_events where created_at > now() - interval '15 minutes' group by 1) x),
    'security_events_24h', (select coalesce(jsonb_object_agg(kind, n), '{}'::jsonb) from (
        select kind, count(*) as n from public.security_events where created_at > now() - interval '24 hours' group by 1) x),
    'upload_scans_24h', (select coalesce(jsonb_object_agg(result, n), '{}'::jsonb) from (
        select result, count(*) as n from public.upload_scans where created_at > now() - interval '24 hours' group by 1) x),
    'documents_expiring_30d', (select count(*) from private.expiring_items(30) where expires_on >= current_date),
    'documents_expired', (select count(*) from private.expiring_items(0) where expires_on < current_date),
    'cron_last_run_age_seconds', (select coalesce(jsonb_object_agg(name, extract(epoch from now() - last_run_at)::int), '{}'::jsonb) from public.cron_runs),
    'cron_last_ok', (select coalesce(jsonb_object_agg(name, case when last_ok then 1 else 0 end), '{}'::jsonb) from public.cron_runs),
    'monitor_last_scan_age_seconds', coalesce(extract(epoch from now() - nullif(private.setting('delivery_monitor') ->> 'last_scan_at', '')::timestamptz)::int, -1),
    -- 0086: what each Grafana alert is about — User IDs, order / ticket numbers, SKUs, plates (no names, no emails).
    'alert_ids', jsonb_build_object(
      -- "Waited too long" lists hold only items past the limit, so Grafana fires at once (no pending period to restart).
      'payments_waiting_1h', (select coalesce(jsonb_agg(o.order_number order by s.submitted_at), '[]'::jsonb)
          from public.payment_submissions s join public.orders o on o.id = s.order_id
         where s.status = 'pending' and s.submitted_at < now() - interval '60 minutes'),
      'topups_waiting_1h', (select coalesce(jsonb_agg(coalesce(t.topup_number::text, private.member_of(t.user_id)) order by t.created_at), '[]'::jsonb)
          from public.wallet_topups t where t.status = 'pending' and t.created_at < now() - interval '60 minutes'),
      'no_courier_30m', (select coalesce(jsonb_agg(order_number order by payment_verified_at), '[]'::jsonb) from public.orders
          where payment_status = 'verified' and (fulfillment_method = 'delivery' or partner_shop_id is not null)
            and status in ('confirmed', 'processing') and courier_id is null and payment_verified_at < now() - interval '30 minutes'),
      'waiting_courier', (select coalesce(jsonb_agg(order_number order by payment_verified_at), '[]'::jsonb) from public.orders
          where payment_status = 'verified' and (fulfillment_method = 'delivery' or partner_shop_id is not null)
            and status in ('confirmed', 'processing') and courier_id is null),
      'locked', (select coalesce(jsonb_agg(order_number), '[]'::jsonb) from public.orders
          where status in ('out_for_delivery', 'ready_for_pickup') and (delivery_code_tries >= 5 or handoff_tries >= 5)),
      'late', (select coalesce(jsonb_agg(distinct x.order_number), '[]'::jsonb) from private.delivery_overdue() x),
      'sold_out', (select coalesce(jsonb_agg(sku order by sku), '[]'::jsonb) from public.products
          where status = 'active' and track_inventory and shop_id = private.house_shop_id() and stock_quantity <= 0),
      'low_stock', (select coalesce(jsonb_agg(sku order by stock_quantity, sku), '[]'::jsonb) from public.products
          where status = 'active' and track_inventory and shop_id = private.house_shop_id() and stock_quantity > 0 and stock_quantity <= low_stock_threshold),
      'documents_expiring', (select coalesce(jsonb_agg(private.expiring_ref(e.item, e.ref_id, e.who) order by e.expires_on), '[]'::jsonb)
          from private.expiring_items(30) e where e.expires_on >= current_date),
      'documents_expired', (select coalesce(jsonb_agg(private.expiring_ref(e.item, e.ref_id, e.who) order by e.expires_on), '[]'::jsonb)
          from private.expiring_items(0) e where e.expires_on < current_date),
      'accounts_waiting_2h', (select coalesce(jsonb_agg(c.member_id::text order by c.created_at), '[]'::jsonb) from public.customer_accounts c
          where c.approval_status = 'pending' and not exists (select 1 from public.profiles p where p.id = c.id)
            and c.created_at < now() - interval '2 hours'),
      'support_open', (select coalesce(jsonb_agg(ticket_number order by created_at), '[]'::jsonb) from public.support_tickets
          where status in ('open', 'in_progress')),
      'refunds_due_1d', (select coalesce(jsonb_agg(o.order_number order by o.cancelled_at), '[]'::jsonb) from public.orders o
          where o.status = 'cancelled' and o.payment_verified_at is not null and private.order_refund_due(o) > 0
            and coalesce(o.cancelled_at, o.updated_at) < now() - interval '1 day'),
      'signin_customer', (select coalesce(jsonb_agg(distinct coalesce(private.member_of(s.user_id), private.member_of_email(s.email), 'no account')), '[]'::jsonb)
          from public.security_events s where s.kind = 'customer_login_failed' and s.created_at > now() - interval '15 minutes'),
      'signin_staff', (select coalesce(jsonb_agg(distinct coalesce(private.member_of(s.user_id), private.member_of_email(s.email), 'no account')), '[]'::jsonb)
          from public.security_events s where s.kind in ('admin_login_failed', 'admin_mfa_failed', 'admin_login_not_staff', 'staff_customer_login')
           and s.created_at > now() - interval '15 minutes'),
      'suspicious_emails', (select coalesce(jsonb_agg(coalesce(private.member_of_email(x.e), 'no account')), '[]'::jsonb) from (
          select distinct lower(s.email) as e from public.security_events s
           where s.created_at > now() - interval '24 hours' and s.email is not null and s.kind <> 'admin_login_success') x
          where not private.email_is_blocked(x.e) and private.email_risk_24h(x.e) >= 6),
      'admin_changes', (select coalesce(jsonb_agg(distinct coalesce(private.member_of(a.actor_id), 'system')), '[]'::jsonb)
          from public.audit_logs a where a.created_at > now() - interval '15 minutes' and private.is_sensitive_admin_action(a.action, a.entity_type))),
    'database_size_bytes', pg_database_size(current_database()),
    'at', now())
$function$;
CREATE OR REPLACE FUNCTION public.purge_stale_telegram_feed()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  n integer;
begin
  delete from public.notifications_outbox
   where channel = 'telegram' and status in ('pending', 'failed', 'dead')
     and event_type in ('security_event', 'security_alert', 'admin_action', 'notification_copy', 'receipt_record', 'stock_test', 'receipts_test',
                        'support_test')
     and created_at < now() - interval '2 days';
  get diagnostics n = row_count;
  return n;
end;
$function$;
CREATE OR REPLACE FUNCTION public.quote_promotion(p_code text, p_items jsonb, p_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_lines    jsonb := '[]'::jsonb;
  v_subtotal numeric(12,2) := 0;
  r          record;
begin
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 60 then
    perform private.app_error('invalid_cart');
  end if;
  for r in
    select p.id, coalesce(p.sale_price_etb, p.price_etb) as unit, sum((e ->> 'quantity')::integer)::integer as qty
      from jsonb_array_elements(p_items) e
      join public.products p on p.id = (e ->> 'product_id')::uuid and p.status = 'active'
     where e ->> 'type' = 'product' and coalesce(e ->> 'quantity', '') ~ '^[0-9]{1,3}$'
       and coalesce(e ->> 'product_id', '') ~ '^[0-9a-f-]{36}$'
     group by p.id
  loop
    v_subtotal := v_subtotal + r.unit * r.qty;
    v_lines := v_lines || jsonb_build_object('item_type', 'product', 'product_id', r.id, 'unit', r.unit, 'qty', r.qty);
  end loop;
  return (select to_jsonb(q) from private.apply_promotion(p_code, v_lines, v_subtotal, 0, p_user_id, false) q);
end;
$function$;
CREATE OR REPLACE FUNCTION public.reset_storage_leftovers(p_before timestamp with time zone, p_limit integer DEFAULT 1000)
 RETURNS TABLE(bucket text, name text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select o.bucket_id, o.name
    from storage.objects o
   where o.created_at < p_before
     and o.bucket_id = 'payment-receipts'
     and not exists (select 1 from public.payment_submissions s where s.receipt_path = o.name)
     and not exists (select 1 from public.wallet_topups t where t.receipt_path = o.name)
   order by o.created_at
   limit greatest(1, least(coalesce(p_limit, 1000), 1000))
$function$;
CREATE OR REPLACE FUNCTION public.storage_orphans(p_min_age interval DEFAULT '1 day'::interval, p_limit integer DEFAULT 500)
 RETURNS TABLE(bucket text, name text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select o.bucket_id, o.name
    from storage.objects o
   where o.created_at < now() - greatest(p_min_age, interval '6 hours')
     and o.bucket_id = 'payment-receipts'
     and not exists (select 1 from public.payment_submissions s where s.receipt_path = o.name)
     and not exists (select 1 from public.wallet_topups t where t.receipt_path = o.name)
   order by o.created_at
   limit greatest(1, least(coalesce(p_limit, 500), 1000))
$function$;
CREATE OR REPLACE FUNCTION public.submit_payment(p_input jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_order   public.orders;
  v_sub_id  uuid;
  v_resub   boolean;
  v_ref     text := nullif(btrim(coalesce(p_input ->> 'transaction_reference', '')), '');
  v_payload jsonb;
begin
  select * into v_order from public.orders
   where id = (p_input ->> 'order_id')::uuid
   for update;
  if not found or v_order.access_token_hash is distinct from p_input ->> 'access_token_hash' then
    perform private.app_error('order_not_found');
  end if;

  if v_order.status = 'pending_verification' then
    -- Idempotent retry of the same upload
    select id into v_sub_id from public.payment_submissions
     where order_id = v_order.id and status = 'pending' and receipt_sha256 = p_input #>> '{receipt,sha256}';
    if found then
      return jsonb_build_object('submission_id', v_sub_id, 'replayed', true);
    end if;
    perform private.app_error('payment_already_pending');
  end if;
  if v_order.status not in ('awaiting_payment', 'payment_rejected') then
    perform private.app_error('payment_not_allowed', v_order.status::text);
  end if;
  if v_order.payment_due_at < now() then
    perform private.app_error('order_expired');
  end if;

  v_resub := exists (select 1 from public.payment_submissions where order_id = v_order.id and status = 'rejected');

  insert into public.payment_submissions (order_id, transaction_reference, receipt_path, receipt_mime,
    receipt_size_bytes, receipt_original_name, receipt_sha256, amount_expected_etb)
  values (v_order.id, v_ref, p_input #>> '{receipt,path}', p_input #>> '{receipt,mime}',
    (p_input #>> '{receipt,size}')::integer, left(p_input #>> '{receipt,original_name}', 255),
    p_input #>> '{receipt,sha256}', v_order.total_etb)
  returning id into v_sub_id;

  perform private.set_status_note(case when v_resub then 'Payment resubmitted' else 'Payment submitted' end);
  update public.orders set status = 'pending_verification', payment_status = 'pending_verification'
   where id = v_order.id;

  select jsonb_build_object(
    'order_id', v_order.id, 'order_number', v_order.order_number, 'submission_id', v_sub_id,
    'customer_name', v_order.customer_name, 'customer_phone', v_order.customer_phone,
    'items', (select jsonb_agg(jsonb_build_object('name', oi.name_en, 'quantity', oi.quantity) order by oi.created_at, oi.name_en)
                from public.order_items oi where oi.order_id = v_order.id),
    'total_etb', v_order.total_etb, 'transaction_reference', v_ref,
    'fulfillment_method', v_order.fulfillment_method, 'city', v_order.city,
    'address_line', v_order.address_line, 'resubmission', v_resub,
    'reference_seen_before', (v_ref is not null and exists (
        select 1 from public.payment_submissions s
         where lower(s.transaction_reference) = lower(v_ref) and s.id <> v_sub_id)))
  into v_payload;

  perform private.enqueue_notification(
    case when v_resub then 'payment_resubmitted' else 'new_order' end,
    'payment_submission:' || v_sub_id, v_payload, 'payment-receipts', p_input #>> '{receipt,path}');

  return jsonb_build_object('submission_id', v_sub_id, 'replayed', false);
end;
$function$;
CREATE OR REPLACE FUNCTION public.create_order(p_input jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_key         uuid := (p_input ->> 'idempotency_key')::uuid;
  v_phone       text := p_input #>> '{customer,phone}';
  v_name        text := btrim(coalesce(p_input #>> '{customer,full_name}', ''));
  v_method      public.fulfillment_method := (p_input #>> '{fulfillment,method}')::public.fulfillment_method;
  v_address     text := nullif(btrim(coalesce(p_input #>> '{fulfillment,address_line}', '')), '');
  v_instr       text := nullif(btrim(coalesce(p_input #>> '{fulfillment,instructions}', '')), '');
  v_items       jsonb := p_input -> 'items';
  v_delivery    jsonb := private.setting('delivery');
  v_existing    public.orders;
  v_zone        public.delivery_zones;
  v_bank        public.bank_accounts;
  v_product     public.products;
  v_customer_id uuid;
  v_order_id    uuid;
  v_order_no    text;
  v_subtotal    numeric(12,2) := 0;
  v_fee         numeric(12,2) := 0;
  v_unit        numeric(12,2);
  v_after       integer;
  v_threshold   numeric;
  r             record;
  v_lines       jsonb := '[]'::jsonb;
  v_fee_full    numeric(12,2);
  v_promo_code  text := nullif(btrim(coalesce(p_input ->> 'promotion_code', '')), '');
  v_promo       record;
  v_promo_id    uuid;
  v_discount    numeric(12,2) := 0;
  v_shop        public.partner_shops;
  v_partner_id  uuid;
  v_shops       uuid[] := '{}';
  v_own         boolean := false;
  v_stops       integer;
  v_xpct        numeric := coalesce((private.setting('marketplace') ->> 'extra_stop_pct')::numeric, 100);
begin
  if v_key is null then perform private.app_error('invalid_request', 'idempotency_key'); end if;

  -- Serialize concurrent retries of the same checkout.
  perform pg_advisory_xact_lock(hashtext(v_key::text));

  select * into v_existing from public.orders where idempotency_key = v_key;
  if found then
    -- Possession of the (random, client-held) idempotency key proves this is
    -- the same checkout; rotate access tokens so the client gets fresh ones.
    if v_existing.customer_phone <> v_phone or v_existing.status <> 'awaiting_payment' then
      perform private.app_error('idempotency_conflict');
    end if;
    update public.orders
       set access_token_hash = p_input ->> 'access_token_hash',
           tracking_code_hash = p_input ->> 'tracking_code_hash'
     where id = v_existing.id;
    return jsonb_build_object('order_id', v_existing.id, 'order_number', v_existing.order_number,
                              'total_etb', v_existing.total_etb, 'replayed', true);
  end if;

  -- ---- Basic validation (the app validates too; this is defence in depth)
  if char_length(v_name) not between 2 and 120 then perform private.app_error('invalid_name'); end if;
  if v_phone is null or v_phone !~ '^\+251[79][0-9]{8}$' then perform private.app_error('invalid_phone'); end if;
  if v_method is null then perform private.app_error('invalid_fulfillment'); end if;
  if jsonb_typeof(v_items) <> 'array' or jsonb_array_length(v_items) not between 1 and 50 then
    perform private.app_error('invalid_cart');
  end if;
  if exists (
    select 1 from jsonb_array_elements(v_items) e
    where coalesce(e ->> 'type', '') <> 'product'
       or (e ->> 'type' = 'product' and (
             coalesce(e ->> 'quantity', '') !~ '^[0-9]{1,3}$'
             or (e ->> 'quantity')::integer not between 1 and 100
             or coalesce(e ->> 'product_id', '') !~ '^[0-9a-f-]{36}$'))
  ) then
    perform private.app_error('invalid_cart');
  end if;

  -- ---- Products: lock rows in a stable order (prevents deadlocks), verify stock
  for r in
    select (e ->> 'product_id')::uuid as product_id, sum((e ->> 'quantity')::integer)::integer as qty
    from jsonb_array_elements(v_items) e
    where e ->> 'type' = 'product'
    group by 1
    order by 1
  loop
    if r.qty > 100 then perform private.app_error('invalid_quantity', r.product_id::text); end if;
    select * into v_product from public.products where id = r.product_id for update;
    if not found or v_product.status <> 'active' then
      perform private.app_error('product_unavailable', r.product_id::text);
    end if;
    -- Marketplace: a shop's product only while selling is on and the shop is open and selling.
    if v_product.shop_id is distinct from private.house_shop_id() then
      if not private.marketplace_selling()
         or not exists (select 1 from public.partner_shops s where s.id = v_product.shop_id and s.is_active and s.sells) then
        perform private.app_error('product_unavailable', r.product_id::text);
      end if;
      if not v_product.shop_id = any(v_shops) then v_shops := v_shops || v_product.shop_id; end if;
    else
      v_own := true;
    end if;
    if v_product.track_inventory and v_product.stock_quantity < r.qty then
      perform private.app_error('out_of_stock', r.product_id::text);
    end if;
    v_unit := coalesce(v_product.sale_price_etb, v_product.price_etb);
    v_subtotal := v_subtotal + v_unit * r.qty;
    v_lines := v_lines || jsonb_build_object(
      'item_type', 'product', 'product_id', v_product.id, 'name_en', v_product.name_en,
      'name_am', v_product.name_am, 'sku', v_product.sku, 'unit', v_unit, 'qty', r.qty,
      'track', v_product.track_inventory);
  end loop;

  if jsonb_array_length(v_lines) = 0 then perform private.app_error('invalid_cart'); end if;

  -- ---- Fulfillment & delivery fee (server-side only)
  if v_method = 'pickup' and nullif(p_input #>> '{fulfillment,partner_shop_id}', '') is not null then
    -- Pickup at a partner shop in another city: the courier brings it there; the customer pays that city's delivery price.
    select * into v_shop from public.partner_shops
     where id = (p_input #>> '{fulfillment,partner_shop_id}')::uuid and is_active;
    if not found then perform private.app_error('invalid_pickup_point'); end if;
    select * into v_zone from public.delivery_zones where id = v_shop.zone_id and is_active;
    if not found then perform private.app_error('invalid_pickup_point'); end if;
    v_partner_id := v_shop.id;
    v_address := v_shop.name || ' — ' || v_shop.address_line;
    v_fee_full := v_zone.fee_etb;
    v_fee := round(v_zone.fee_etb * (100 - private.delivery_discount_pct_for_amount(v_subtotal)) / 100, 2);
    v_threshold := nullif(v_delivery ->> 'free_delivery_threshold_etb', '')::numeric;
    if v_threshold is not null and v_subtotal >= v_threshold then
      v_fee := 0;
    end if;
  elsif v_method = 'pickup' then
    -- Items from marketplace shops travel with a courier: home delivery or a partner-shop pickup point only.
    if cardinality(v_shops) > 0 then perform private.app_error('marketplace_delivery_only'); end if;
    if not coalesce((v_delivery ->> 'pickup_enabled')::boolean, true) then
      perform private.app_error('pickup_unavailable');
    end if;
    v_address := null;
  else
    if not coalesce((v_delivery ->> 'delivery_enabled')::boolean, true) then
      perform private.app_error('delivery_unavailable');
    end if;
    select * into v_zone from public.delivery_zones
     where id = nullif(p_input #>> '{fulfillment,delivery_zone_id}', '')::uuid and is_active;
    if not found then perform private.app_error('invalid_delivery_zone'); end if;
    if v_address is null or char_length(v_address) not between 3 and 300 then
      perform private.app_error('invalid_address');
    end if;
    -- Full city price (what the courier earns), then the Super Admin's discount for bigger purchases.
    v_fee_full := v_zone.fee_etb;
    v_fee := round(v_zone.fee_etb * (100 - private.delivery_discount_pct_for_amount(v_subtotal)) / 100, 2);
    v_threshold := nullif(v_delivery ->> 'free_delivery_threshold_etb', '')::numeric;
    if v_threshold is not null and v_subtotal >= v_threshold then
      v_fee := 0;
    end if;
  end if;
  -- Marketplace: the courier collects from every shop (and our office): each extra stop adds extra_stop_pct % of
  -- the delivery price (same discount; free delivery stays free). The courier earns the full price of every stop.
  v_stops := (case when v_own then 1 else 0 end) + cardinality(v_shops);
  if v_stops > 1 and v_fee_full is not null then
    v_fee_full := v_fee_full + round(v_fee_full * (v_stops - 1) * v_xpct / 100, 2);
    v_fee := v_fee + round(v_fee * (v_stops - 1) * v_xpct / 100, 2);
  end if;
  if v_instr is not null and char_length(v_instr) > 500 then perform private.app_error('invalid_instructions'); end if;

  -- ---- Promotion code (validated and priced here only; the browser value is never trusted)
  if v_promo_code is not null then
    select * into v_promo from private.apply_promotion(
      v_promo_code, v_lines, v_subtotal, v_fee, nullif(current_setting('app.ordering_user_id', true), '')::uuid, true);
    v_promo_id := v_promo.promotion_id;
    v_discount := v_promo.discount_etb;
  end if;

  -- ---- Bank account shown to the customer (snapshotted)
  select * into v_bank from public.bank_accounts
   where is_active
     and (p_input ->> 'bank_account_id' is null or id = (p_input ->> 'bank_account_id')::uuid)
   order by sort_order, created_at
   limit 1;
  if not found then perform private.app_error('no_bank_account'); end if;

  -- ---- Customer (guest, keyed by phone)
  insert into public.customers as c (full_name, phone, order_count, last_order_at)
  values (v_name, v_phone, 1, now())
  on conflict (phone) do update
     set full_name = excluded.full_name, order_count = c.order_count + 1, last_order_at = now()
  returning id into v_customer_id;

  if v_method = 'delivery' then
    insert into public.addresses as a (customer_id, city, address_line, instructions)
    values (v_customer_id, v_zone.name_en, v_address, v_instr)
    on conflict (customer_id, city, address_line) do update
       set last_used_at = now(), instructions = excluded.instructions;
  end if;

  -- ---- Order
  perform private.set_status_note('Order created');
  insert into public.orders (
    access_token_hash, tracking_code_hash, idempotency_key, customer_id, customer_name, customer_phone,
    fulfillment_method, delivery_zone_id, city, address_line, delivery_instructions,
    subtotal_etb, delivery_fee_etb, delivery_fee_full_etb, discount_etb, total_etb,
    promotion_id, bank_account_id, bank_snapshot, locale, payment_due_at, partner_shop_id, partner_snapshot)
  values (
    p_input ->> 'access_token_hash', p_input ->> 'tracking_code_hash', v_key, v_customer_id, v_name, v_phone,
    v_method, v_zone.id, case when v_method = 'delivery' or v_partner_id is not null then v_zone.name_en end, v_address, v_instr,
    v_subtotal, v_fee, v_fee_full, v_discount, v_subtotal + v_fee - v_discount,
    v_promo_id, v_bank.id,
    jsonb_build_object('bank_name', v_bank.bank_name, 'account_holder', v_bank.account_holder,
                       'account_number', v_bank.account_number, 'branch', v_bank.branch,
                       'instructions_en', v_bank.instructions_en, 'instructions_am', v_bank.instructions_am),
    case when p_input ->> 'locale' = 'am' then 'am' else 'en' end,
    now() + make_interval(hours => coalesce((v_delivery ->> 'payment_window_hours')::integer, 24)),
    v_partner_id,
    case when v_partner_id is not null then jsonb_strip_nulls(jsonb_build_object('name', v_shop.name, 'city', v_zone.name_en, 'city_am', v_zone.name_am,
      'address_line', v_shop.address_line, 'landmark', v_shop.landmark, 'phone', v_shop.phone, 'opening_hours', v_shop.opening_hours, 'map_url', v_shop.map_url)) end)
  returning id, order_number into v_order_id, v_order_no;

  -- ---- Lines + stock reservation
  for r in select * from jsonb_array_elements(v_lines) l(line) loop
    insert into public.order_items (order_id, item_type, product_id, name_en, name_am, sku,
                                    unit_price_etb, quantity, line_total_etb)
    values (v_order_id, (r.line ->> 'item_type')::public.order_item_type,
            (r.line ->> 'product_id')::uuid,
            r.line ->> 'name_en', r.line ->> 'name_am', r.line ->> 'sku',
            (r.line ->> 'unit')::numeric, (r.line ->> 'qty')::integer,
            (r.line ->> 'unit')::numeric * (r.line ->> 'qty')::integer);

    if (r.line ->> 'track')::boolean then
      update public.products set stock_quantity = stock_quantity - (r.line ->> 'qty')::integer
       where id = (r.line ->> 'product_id')::uuid
      returning stock_quantity into v_after;
      insert into public.inventory_movements (product_id, change, quantity_after, reason, order_id)
      values ((r.line ->> 'product_id')::uuid, -(r.line ->> 'qty')::integer, v_after, 'order_reserved', v_order_id);
    end if;
  end loop;

  -- ---- Marketplace: one part per shop (its products, Abiye's commission and the shop's share, fixed now)
  insert into public.order_shop_parts (order_id, shop_id, subtotal_etb, commission_pct, commission_etb, payout_etb)
  select v_order_id, x.shop_id, x.sub, x.pct, round(x.sub * x.pct / 100, 2), x.sub - round(x.sub * x.pct / 100, 2)
    from (select p.shop_id, sum(i.line_total_etb) as sub,
                 coalesce(max(s.commission_pct), (private.setting('marketplace') ->> 'commission_pct')::numeric, 0) as pct
            from public.order_items i join public.products p on p.id = i.product_id join public.partner_shops s on s.id = p.shop_id
           where i.order_id = v_order_id and p.shop_id is distinct from private.house_shop_id()
           group by p.shop_id) x;

  return jsonb_build_object('order_id', v_order_id, 'order_number', v_order_no,
                            'total_etb', v_subtotal + v_fee - v_discount, 'discount_etb', v_discount, 'replayed', false);
end;
$function$;
drop function if exists public.admin_staff_kpis(timestamptz, timestamptz);
CREATE FUNCTION public.admin_staff_kpis(p_from timestamp with time zone, p_to timestamp with time zone)
 RETURNS TABLE(user_id uuid, member_id text, full_name text, role_name text, is_active boolean, tickets_resolved bigint, ticket_resolution_hours numeric, ticket_first_reply_hours numeric, ticket_replies bigint, ticket_rating numeric, orders_completed bigint, order_steps bigint, payments_approved bigint, payments_rejected bigint, payment_review_minutes numeric, topups_approved bigint, topups_rejected bigint, instore_sales bigint, instore_sales_etb numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.require_permission('kpi.view');
  if p_from is null or p_to is null or p_to <= p_from then perform private.app_error('invalid_request', 'dates'); end if;
  return query
  with staff as (
    select p.id, p.full_name, p.is_active, r.name as role_name from public.profiles p
      left join public.admin_roles r on r.id = p.role_id
     where p.removed_at is null
  ),
  resolved as (   -- status changed to resolved / closed by this person
    select a.actor_id, a.entity_id, a.created_at from public.audit_logs a
     where a.action = 'ticket_updated' and a.created_at >= p_from and a.created_at < p_to
       and a.after_data ->> 'status' in ('resolved', 'closed') and coalesce(a.before_data ->> 'status', '') not in ('resolved', 'closed')
  ),
  first_reply as (
    select distinct on (m.ticket_id) m.ticket_id, m.author_id, m.created_at
      from public.support_ticket_messages m
     where m.from_staff and not m.internal and m.author_id is not null
     order by m.ticket_id, m.id
  )
  select s.id, private.member_of(s.id), s.full_name, s.role_name, s.is_active,
    (select count(*) from resolved x where x.actor_id = s.id),
    (select round(avg(extract(epoch from (x.created_at - t.created_at)) / 3600)::numeric, 1)
       from resolved x join public.support_tickets t on t.id::text = x.entity_id where x.actor_id = s.id),
    (select round(avg(extract(epoch from (f.created_at - t.created_at)) / 3600)::numeric, 1)
       from first_reply f join public.support_tickets t on t.id = f.ticket_id
      where f.author_id = s.id and f.created_at >= p_from and f.created_at < p_to),
    (select count(*) from public.support_ticket_messages m where m.author_id = s.id and m.from_staff and not m.internal and m.created_at >= p_from and m.created_at < p_to),
    (select round(avg(t.rating)::numeric, 1) from public.support_tickets t
      where t.assigned_to = s.id and t.rating is not null and t.rated_at >= p_from and t.rated_at < p_to),
    (select count(*) from public.order_status_history h where h.changed_by = s.id and h.to_status = 'completed' and h.created_at >= p_from and h.created_at < p_to),
    (select count(*) from public.order_status_history h where h.changed_by = s.id and h.from_status is not null
        and h.to_status in ('processing', 'ready_for_pickup', 'out_for_delivery', 'completed') and h.created_at >= p_from and h.created_at < p_to),
    (select count(*) from public.payment_submissions ps where ps.reviewed_by = s.id and ps.status = 'verified' and ps.reviewed_at >= p_from and ps.reviewed_at < p_to),
    (select count(*) from public.payment_submissions ps where ps.reviewed_by = s.id and ps.status = 'rejected' and ps.reviewed_at >= p_from and ps.reviewed_at < p_to),
    (select round(avg(extract(epoch from (ps.reviewed_at - ps.submitted_at)) / 60)::numeric, 0) from public.payment_submissions ps
      where ps.reviewed_by = s.id and ps.status in ('verified', 'rejected') and ps.reviewed_at >= p_from and ps.reviewed_at < p_to),
    (select count(*) from public.wallet_topups w where w.reviewed_by = s.id and w.status = 'verified' and w.reviewed_at >= p_from and w.reviewed_at < p_to),
    (select count(*) from public.wallet_topups w where w.reviewed_by = s.id and w.status = 'rejected' and w.reviewed_at >= p_from and w.reviewed_at < p_to),
    (select count(*) from public.order_status_history h join public.orders o on o.id = h.order_id
      where h.changed_by = s.id and h.from_status is null and o.channel = 'in_store' and o.status <> 'cancelled' and h.created_at >= p_from and h.created_at < p_to),
    (select coalesce(sum(o.total_etb), 0) from public.order_status_history h join public.orders o on o.id = h.order_id
      where h.changed_by = s.id and h.from_status is null and o.channel = 'in_store' and o.status <> 'cancelled' and h.created_at >= p_from and h.created_at < p_to)
  from staff s
  order by s.full_name;
end;
$function$;
revoke all on function public.admin_staff_kpis(timestamptz, timestamptz) from public, anon;
grant execute on function public.admin_staff_kpis(timestamptz, timestamptz) to authenticated, service_role;

drop function if exists public.admin_set_telegram_feed(boolean, boolean, boolean, boolean, boolean);
drop function if exists public.admin_set_telegram_feed(boolean, boolean, boolean, boolean);
CREATE FUNCTION public.admin_set_telegram_feed(p_security boolean, p_admin boolean, p_notifications boolean, p_order_progress boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v jsonb := jsonb_build_object('security', coalesce(p_security, true), 'admin', coalesce(p_admin, true),
                                'notifications', coalesce(p_notifications, false), 'order_progress', coalesce(p_order_progress, false));
begin
  perform private.require_permission('settings.manage');
  insert into public.website_settings (key, value, is_public, updated_by) values ('telegram_feed', v, false, auth.uid())
  on conflict (key) do update set value = public.website_settings.value || excluded.value, is_public = false, updated_by = excluded.updated_by;
end;
$function$;
revoke all on function public.admin_set_telegram_feed(boolean, boolean, boolean, boolean) from public, anon;
grant execute on function public.admin_set_telegram_feed(boolean, boolean, boolean, boolean) to authenticated, service_role;

-- ---- Printing data and tables
-- Queued printing messages (email, Telegram, in-app) are no longer sent.
delete from public.notifications_outbox where event_type like '%printing%';

-- Past orders lose their printing lines; order_items becomes products only.
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'order_items' and column_name = 'printing_job_id') then
    delete from public.order_items where item_type::text = 'printing';
    alter table public.order_items drop constraint if exists order_items_check1;
    alter table public.order_items drop column printing_job_id;
  end if;
  if exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid
              where t.typname = 'order_item_type' and t.typnamespace = 'public'::regnamespace and e.enumlabel = 'printing') then
    alter type public.order_item_type rename to order_item_type_old;
    create type public.order_item_type as enum ('product');
    alter table public.order_items alter column item_type type public.order_item_type using item_type::text::public.order_item_type;
    drop type public.order_item_type_old;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'order_items_product_check') then
    alter table public.order_items add constraint order_items_product_check check (product_id is not null);
  end if;
end;
$$;

drop table if exists public.printing_files cascade;
drop table if exists public.printing_job_history cascade;
drop table if exists public.printing_jobs cascade;
drop table if exists public.printing_price_rules cascade;
drop sequence if exists public.print_job_number_seq;

drop function if exists public.create_printing_job(jsonb);
drop function if exists public.create_printing_job_for_user(uuid, jsonb);
drop function if exists public.quote_printing(public.print_color_mode, text, public.print_sides, integer, integer);
drop function if exists public.admin_quote_printing_job(uuid, integer, numeric, text);
drop function if exists public.admin_update_printing_status(uuid, public.print_job_status, text);
drop function if exists public.admin_mark_printing_files_deleted(uuid);
drop function if exists public.mark_printing_files_deleted(uuid[]);
drop function if exists public.printing_files_due_for_deletion(integer);
drop function if exists private.email_printing_event();
drop function if exists private.log_printing_status();
drop function if exists private.printing_documents_on_paid();
drop function if exists private.printing_files_due_on_cancel();
drop function if exists private.printing_files_due_on_pickup();
drop function if exists private.printing_service_check();
drop function if exists private.telegram_printing_status();
drop type if exists public.print_job_status;
drop type if exists public.print_color_mode;
drop type if exists public.print_sides;

-- ---- Uploaded print files: policies; the bucket itself (the owner deletes it in Supabase → Storage when it holds files)
drop policy if exists "printing files: printing staff read" on storage.objects;
drop policy if exists "printing files: printing managers delete" on storage.objects;
do $$
begin
  if exists (select 1 from storage.buckets where id = 'printing-files')
     and not exists (select 1 from storage.objects where bucket_id = 'printing-files') then
    delete from storage.buckets where id = 'printing-files';
  end if;
exception when others then
  raise notice 'printing-files bucket: delete it in Supabase → Storage (%)', sqlerrm;
end;
$$;

-- ---- Permissions (role and per-person grants go with them)
drop policy if exists upload_scans_staff_read on public.upload_scans;
create policy upload_scans_staff_read on public.upload_scans for select to authenticated
  using ((select private.has_permission('audit.view')) or (select private.has_permission('payments.view'))
         or (select private.has_permission('wallet.manage')));
delete from public.admin_permissions where key in ('printing.view', 'printing.manage', 'printing.pricing');

-- ---- Lists that named printing
delete from public.upload_scans where source = 'printing_file';
alter table public.upload_scans drop constraint if exists upload_scans_source_check;
alter table public.upload_scans add constraint upload_scans_source_check
  check (source in ('payment_receipt', 'topup_receipt', 'staff_document'));

update public.support_tickets set category = 'other' where category = 'printing';
alter table public.support_tickets drop constraint if exists support_tickets_category_check;
alter table public.support_tickets add constraint support_tickets_category_check
  check (category in ('order', 'payment', 'delivery', 'wallet', 'account', 'product', 'app', 'other', 'bank', 'team', 'earnings', 'documents'));

delete from private.ticket_priority_rules where category = 'printing';
-- Default descriptions that named printing (left alone if the owner already changed them).
update public.admin_roles set description = 'Assigned orders and fulfillment updates'
 where key = 'staff' and description = 'Assigned orders, fulfillment updates and printing jobs';
update public.staff_teams set description = 'Orders, payments, stock, customers and the shop.'
 where description = 'Orders, payments, printing, stock, customers and the shop.';

delete from public.kpi_targets where metric = 'printing_completed';
alter table public.kpi_targets drop constraint if exists kpi_targets_metric_check;
alter table public.kpi_targets add constraint kpi_targets_metric_check
  check (metric in ('tickets_resolved', 'ticket_resolution_hours', 'ticket_first_reply_hours', 'orders_completed', 'payments_approved',
                    'payment_review_minutes', 'topups_approved', 'instore_sales'));

-- The Printing department (the printing tile on the home page) goes; "printing" is an ordinary free address now.
-- Its categories go first (sub-categories before their parents; they never held products).
delete from public.categories where department = 'printing' and parent_id is not null;
delete from public.categories where department = 'printing';
delete from public.departments where key = 'printing';
alter table public.departments drop constraint if exists departments_key_free;
alter table public.departments add constraint departments_key_free check (key in ('cosmetics', 'electronics') or key not in (
    'about', 'account', 'admin', 'api', 'app-icon', 'auth', 'business', 'cart', 'categories', 'checkout', 'contact',
    'courier', 'departments', 'favicon', 'help', 'icon', 'kb', 'login', 'manifest', 'offline', 'order-success', 'privacy',
    'products', 'robots', 'search', 'sellers', 'shop', 'sitemap', 'support', 'sw', 'terms', 'track-order'));

-- ---- Website settings
delete from public.website_settings where key = 'printing';
update public.website_settings set value = value - 'printing' where key = 'services' and value ? 'printing';
update public.website_settings set value = value - 'printing_requests' where key = 'telegram_feed' and value ? 'printing_requests';
-- Standard texts that named printing (texts the owner changed are left as they are).
update public.website_settings set value = jsonb_set(jsonb_set(value,
    '{tagline,en}', '"Beauty & electronics in one place"'), '{tagline,am}', '"ውበት እና ኤሌክትሮኒክስ በአንድ ቦታ"')
 where key = 'business' and value #>> '{tagline,en}' = 'Beauty, electronics & printing in one place';
update public.website_settings set value = jsonb_set(jsonb_set(value,
    '{hero_subtitle,en}', '"Genuine cosmetics and reliable electronics, delivered to your door."'),
    '{hero_subtitle,am}', '"እውነተኛ የውበት ምርቶች እና አስተማማኝ ኤሌክትሮኒክስ፣ እስከ ደጃፍዎ።"')
 where key = 'homepage' and value #>> '{hero_subtitle,en}' = 'Genuine cosmetics, reliable electronics and fast printing services.';
-- Terms and privacy: the printing paragraphs and sentences.
update public.website_settings set value = jsonb_build_object(
    'terms', jsonb_build_object(
      'en', regexp_replace(value #>> '{terms,en}', '\n*## Printing services\n\n[^\n]*', ''),
      'am', regexp_replace(value #>> '{terms,am}', '\n*## የህትመት አገልግሎቶች\n\n[^\n]*', '')),
    'privacy', jsonb_build_object(
      'en', regexp_replace(regexp_replace(replace(value #>> '{privacy,en}',
              'Receipts and printing documents are', 'Receipts are'),
              ' ?For printing services[^.]*\.', '', 'g'),
              ' ?Printing documents[^.]*\.', '', 'g'),
      'am', regexp_replace(regexp_replace(replace(value #>> '{privacy,am}',
              'ደረሰኞች እና የህትመት ሰነዶች', 'ደረሰኞች'),
              ' ?ለህትመት አገልግሎት[^።]*።', '', 'g'),
              ' ?የህትመት ሰነዶች[^።]*።', '', 'g')),
    'approved', coalesce((value ->> 'approved')::boolean, false))
 where key = 'legal' and value ? 'terms' and value ? 'privacy';

-- ---- Knowledge base and Fikir
delete from public.kb_articles where slug = 'printing';
update public.kb_articles
   set body_en = replace(body_en, E'- Printing — upload your documents online, see the price, pay, and collect your prints.\n', ''),
       body_am = replace(body_am, E'- ህትመት — ሰነዶችዎን በመስመር ላይ ይጫኑ፣ ዋጋውን ይመልከቱ፣ ይክፈሉ እና ህትመትዎን ይውሰዱ።\n', ''),
       tags = array_remove(tags, 'printing')
 where app = 'customer' and slug = 'what-we-offer';
update public.fikir_settings
   set suggestions = jsonb_set(suggestions, '{customer}', coalesce((
         select jsonb_agg(e) from jsonb_array_elements(suggestions -> 'customer') e where e ->> 'en' !~* 'print'), '[]'::jsonb))
 where jsonb_typeof(suggestions -> 'customer') = 'array';
delete from public.fikir_synonyms where term ~* 'print' or array_to_string(synonyms, ' ') ~* 'print';
delete from public.fikir_intents where array_to_string(phrases, ' ') ~* 'print';
