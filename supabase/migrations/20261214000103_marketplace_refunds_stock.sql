-- =============================================================================
-- 0103 Marketplace: refunds can be taken back from the selling shop; shop products leave Abiye's stock alerts.
--   * admin_refund_order(..., p_shop_part, p_shop_amount): optional. The shop must have handed the items to the
--     courier (part "collected"); at most its payout minus what was already taken back. A deduction
--     (partner_earnings adjustment, negative) is settled with the shop's next payout; order_shop_parts.refunded_etb.
--   * Low / out of stock counts and lists (dashboard, analytics, Grafana metrics + alert details) count Abiye's own
--     products only — shops manage their stock in the Business app.
-- Needs 0102.
-- =============================================================================

alter table public.order_shop_parts add column if not exists refunded_etb numeric(12,2) not null default 0;
alter table public.order_shop_parts drop constraint if exists order_shop_parts_refunded_check;
alter table public.order_shop_parts add constraint order_shop_parts_refunded_check check (refunded_etb >= 0 and refunded_etb <= payout_etb);

drop function if exists public.admin_refund_order(uuid, numeric, text, text, text, text);
create function public.admin_refund_order(p_order_id uuid, p_amount numeric, p_method text, p_reason_kind text, p_reason text, p_reference text default null,
                                              p_shop_part uuid default null, p_shop_amount numeric default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.orders;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_left numeric;
  v_id uuid;
  v_bal numeric;
  v_part public.order_shop_parts;
  v_shop text;
begin
  perform private.require_permission('refunds.manage');
  if coalesce(private.current_role_key(), '') <> 'super_admin' or not private.mfa_verified() then perform private.app_error('forbidden'); end if;
  select * into v from public.orders where id = p_order_id for update;
  if not found then perform private.app_error('not_found'); end if;
  if v.payment_status <> 'verified' then perform private.app_error('invalid_request', 'not paid'); end if;
  v_left := v.total_etb - v.refunded_etb;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) or p_amount > v_left then perform private.app_error('invalid_amount'); end if;
  if p_method not in ('bank_transfer', 'cash', 'wallet', 'other')
     or p_reason_kind not in ('wrong_item', 'damaged', 'missing_item', 'not_delivered', 'late', 'cancelled', 'other') then
    perform private.app_error('invalid_request');
  end if;
  if char_length(v_reason) not between 3 and 500 then perform private.app_error('invalid_reason'); end if;
  -- Marketplace: the refund can be taken back from the shop that sold the item (deducted from its next payout).
  if p_shop_part is not null then
    select * into v_part from public.order_shop_parts where id = p_shop_part and order_id = v.id for update;
    if v_part.id is null or v_part.status <> 'collected' then perform private.app_error('invalid_request', 'shop part'); end if;
    if p_shop_amount is null or p_shop_amount <= 0 or p_shop_amount <> round(p_shop_amount, 2) or p_shop_amount > p_amount
       or p_shop_amount > v_part.payout_etb - v_part.refunded_etb then
      perform private.app_error('invalid_request', 'shop amount');
    end if;
    v_shop := (select name from public.partner_shops where id = v_part.shop_id);
  elsif p_shop_amount is not null then
    perform private.app_error('invalid_request', 'shop part');
  end if;
  if p_method = 'wallet' then
    if v.user_id is null then perform private.app_error('invalid_request', 'no account'); end if;
    perform 1 from public.customer_accounts where id = v.user_id for update;
    if (select coalesce(wallet_balance_etb, 0) from public.customer_accounts where id = v.user_id) + p_amount > private.wallet_max() then
      perform private.app_error('wallet_limit');
    end if;
    v_bal := private.wallet_post(v.user_id, p_amount, 'refund', null, v.id, left('Refund for ' || v.order_number || ': ' || v_reason, 500));
  end if;
  insert into public.order_refunds (order_id, amount_etb, method, reason_kind, reason, reference)
  values (v.id, p_amount, p_method, p_reason_kind, v_reason, nullif(btrim(coalesce(p_reference, '')), ''))
  returning id into v_id;
  if v_part.id is not null then
    update public.order_shop_parts set refunded_etb = refunded_etb + p_shop_amount where id = v_part.id;
    insert into public.partner_earnings (shop_id, order_number, amount_etb, kind, reason, created_by)
    values (v_part.shop_id, v.order_number, -p_shop_amount, 'adjustment', left('Refund on ' || v.order_number || ': ' || v_reason, 300), (select auth.uid()));
  end if;
  -- The order stays "paid" (revenue = paid orders − refunds everywhere, so nothing is counted twice).
  update public.orders set refunded_etb = refunded_etb + p_amount where id = v.id returning * into v;
  perform private.audit('order_refunded', 'order', v.id::text, null, null,
    jsonb_build_object('order_number', v.order_number, 'amount_etb', p_amount, 'method', p_method, 'reason_kind', p_reason_kind, 'reason', v_reason,
                       'refunded_total_etb', v.refunded_etb, 'customer_user_id', private.member_of(v.user_id),
                       'shop', v_shop, 'shop_deduction_etb', case when v_part.id is not null then p_shop_amount end));
  perform private.enqueue_notification('order_refunded', 'refund:' || v_id,
    jsonb_build_object('order_id', v.id, 'order_number', v.order_number, 'amount_etb', p_amount, 'method', p_method, 'reason_kind', p_reason_kind,
      'reason', v_reason, 'refunded_total_etb', v.refunded_etb, 'total_etb', v.total_etb, 'user_id', private.member_of(v.user_id),
      'by_user_id', private.member_of((select auth.uid())), 'at', now()));
  if v.user_id is not null then
    perform private.enqueue_customer_email('customer_order_refunded', 'email:refund:' || v_id, v.user_id,
      jsonb_build_object('order_id', v.id, 'order_number', v.order_number, 'amount_etb', p_amount, 'method', p_method, 'locale', v.locale));
  end if;
  return jsonb_build_object('refund_id', v_id, 'refunded_total_etb', v.refunded_etb, 'fully_refunded', v.refunded_etb >= v.total_etb, 'balance_etb', v_bal,
                            'shop_deduction_etb', case when v_part.id is not null then p_shop_amount end);
end;
$$;
revoke all on function public.admin_refund_order(uuid, numeric, text, text, text, text, uuid, numeric) from public, anon;
grant execute on function public.admin_refund_order(uuid, numeric, text, text, text, text, uuid, numeric) to authenticated;

-- Order page / Business app: how much of the shop's share was taken back.
create or replace function public.admin_order_parts(p_order uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.can_view_order(p_order) then perform private.app_error('not_found'); end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', sp.id, 'shop', s.name, 'shop_id', s.id, 'phone', s.phone, 'address_line', s.address_line,
             'status', sp.status, 'subtotal_etb', sp.subtotal_etb, 'commission_pct', sp.commission_pct, 'commission_etb', sp.commission_etb,
             'payout_etb', sp.payout_etb, 'refunded_etb', sp.refunded_etb, 'ready_at', sp.ready_at, 'collected_at', sp.collected_at, 'locked', sp.handoff_tries >= 5,
             'items', (select jsonb_agg(jsonb_build_object('name', i.name_en, 'quantity', i.quantity) order by i.name_en)
                         from public.order_items i join public.products p on p.id = i.product_id where i.order_id = sp.order_id and p.shop_id = sp.shop_id))
             order by s.name)
      from public.order_shop_parts sp join public.partner_shops s on s.id = sp.shop_id
     where sp.order_id = p_order), '[]'::jsonb);
end;
$function$;

create or replace function public.merchant_parts()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_shop uuid := private.partner_shop_required();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', sp.id, 'order_number', o.order_number, 'status', sp.status, 'paid_at', o.payment_verified_at,
      'subtotal_etb', sp.subtotal_etb, 'commission_pct', sp.commission_pct, 'commission_etb', sp.commission_etb, 'payout_etb', sp.payout_etb, 'refunded_etb', sp.refunded_etb,
      'ready_at', sp.ready_at, 'collected_at', sp.collected_at, 'locked', sp.handoff_tries >= 5,
      'courier_name', case when sp.status in ('preparing', 'ready') then cpr.full_name end,
      'courier_phone', case when sp.status in ('preparing', 'ready') then cp.phone end,
      'cancel_note', case when sp.status = 'cancelled' then (select h.note from public.order_status_history h where h.order_id = o.id and h.to_status = 'cancelled' order by h.created_at desc limit 1) end,
      'items', (select jsonb_agg(jsonb_build_object('name', i.name_en, 'sku', i.sku, 'quantity', i.quantity) order by i.name_en)
                  from public.order_items i join public.products p on p.id = i.product_id where i.order_id = o.id and p.shop_id = v_shop))
      order by case sp.status when 'preparing' then 0 when 'ready' then 1 when 'cancelled' then 2 else 3 end, o.payment_verified_at)
    from public.order_shop_parts sp join public.orders o on o.id = sp.order_id
    left join public.profiles cpr on cpr.id = o.courier_id
    left join public.courier_profiles cp on cp.profile_id = o.courier_id
    where sp.shop_id = v_shop and sp.status <> 'waiting'
      and (sp.status in ('preparing', 'ready') or sp.updated_at > now() - interval '7 days')), '[]'::jsonb);
end;
$function$;

-- ------------------------------------------------------------ stock alerts: Abiye's own products only
create or replace function public.admin_dashboard_stats(p_days integer DEFAULT 14)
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
        then (select count(*) from public.products where status = 'active' and track_inventory and shop_id is null
              and stock_quantity > 0 and stock_quantity <= low_stock_threshold) end,
    'out_of_stock', case when private.has_permission('products.view') or private.has_permission('inventory.manage')
        then (select count(*) from public.products where status = 'active' and track_inventory and shop_id is null and stock_quantity = 0) end,
    'printing_open', case when private.has_permission('printing.view')
        then (select count(*) from public.printing_jobs where status in ('awaiting_quote', 'printing', 'ready')) end,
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

create or replace function public.admin_analytics(p_from date, p_to date, p_bucket text DEFAULT 'day'::text)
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
      'printing_revenue', case when v_money then (select coalesce(sum(line_total_etb), 0) from paid_items where item_type = 'printing') end,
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
        select coalesce(c.name_en, case when pi.item_type = 'printing' then 'Printing services' else 'Other' end) as name,
               coalesce(c.department::text, case when pi.item_type = 'printing' then 'printing' end) as department,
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
      'tracked', (select count(*) from public.products where status = 'active' and track_inventory and shop_id is null),
      'out_of_stock', (select count(*) from public.products where status = 'active' and track_inventory and shop_id is null and stock_quantity <= 0),
      'low_stock', (select count(*) from public.products where status = 'active' and track_inventory and shop_id is null
                      and stock_quantity > 0 and stock_quantity <= low_stock_threshold),
      'units_in_stock', (select coalesce(sum(stock_quantity), 0) from public.products where status = 'active' and track_inventory and shop_id is null),
      'stock_value', case when v_money then (select coalesce(sum(stock_quantity * coalesce(sale_price_etb, price_etb)), 0)
                       from public.products where status = 'active' and track_inventory and shop_id is null) end)
  ) into v_result;
  return v_result;
end;
$function$;

create or replace function public.metrics_snapshot()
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
    'printing_jobs', (select coalesce(jsonb_object_agg(s, n), '{}'::jsonb) from (
        select status::text as s, count(*) as n from public.printing_jobs where status not in ('completed', 'cancelled') group by 1) x),
    'support_open', (select count(*) from public.support_tickets where status in ('open', 'in_progress')),
    'accounts_pending_approval', (select count(*) from public.customer_accounts where approval_status = 'pending'),
    'signups_today', (select count(*) from public.customer_accounts where created_at >= (select day from t)),
    'customers_total', (select count(*) from public.customer_accounts),
    'products_active', (select count(*) from public.products where status = 'active'),
    'products_low_stock', (select count(*) from public.products where status = 'active' and track_inventory and shop_id is null and stock_quantity > 0 and stock_quantity <= low_stock_threshold),
    'products_out_of_stock', (select count(*) from public.products where status = 'active' and track_inventory and shop_id is null and stock_quantity <= 0),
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
          where status = 'active' and track_inventory and shop_id is null and stock_quantity <= 0),
      'low_stock', (select coalesce(jsonb_agg(sku order by stock_quantity, sku), '[]'::jsonb) from public.products
          where status = 'active' and track_inventory and shop_id is null and stock_quantity > 0 and stock_quantity <= low_stock_threshold),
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

create or replace function private.alert_details()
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
          from public.products p where p.status = 'active' and p.track_inventory and p.shop_id is null and p.stock_quantity <= 0
         order by p.updated_at desc limit 5) x),
    'low_stock', (select coalesce(jsonb_agg(x.j order by x.at desc), '[]'::jsonb) from (
        select p.updated_at as at, private.alert_item(p.updated_at, 'low stock', p.sku, null, private.member_of(p.updated_by),
                 private.person_role(p.updated_by), 'stock ' || p.stock_quantity || ' (limit ' || p.low_stock_threshold || ')') as j
          from public.products p where p.status = 'active' and p.track_inventory and p.shop_id is null and p.stock_quantity > 0 and p.stock_quantity <= p.low_stock_threshold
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
$function$;
