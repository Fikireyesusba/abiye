-- =============================================================================
-- 0105 Finance Excel: every payment made to shops and couriers in the chosen dates (who, period, amount,
-- reference, bank used, by whom) and the orders / deductions each payment settled. Excel is Super Admin only.
-- Needs 0104.
-- =============================================================================

create or replace function public.admin_finance_payouts(p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_permission('finance.payouts');
  if p_from is null or p_to is null or p_to <= p_from then perform private.app_error('invalid_request'); end if;
  return jsonb_build_object(
    'payments', coalesce((
      select jsonb_agg(x order by x.paid_at) from (
        select 'Shop' as party, s.name, null::text as member_id, p.id, p.paid_at, p.period_end, p.amount_etb, p.orders as lines, p.reference, p.note,
               p.bank_snapshot, private.member_of(p.paid_by) as paid_by
          from public.partner_payouts p join public.partner_shops s on s.id = p.shop_id
         where p.paid_at >= p_from and p.paid_at < p_to
        union all
        select 'Courier', pr.full_name, private.member_of(c.courier_id), c.id, c.paid_at, c.period_end, c.amount_etb, c.deliveries, c.reference, c.note,
               c.bank_snapshot, private.member_of(c.paid_by)
          from public.courier_payouts c join public.profiles pr on pr.id = c.courier_id
         where c.paid_at >= p_from and c.paid_at < p_to
        limit 5000) x), '[]'::jsonb),
    'lines', coalesce((
      select jsonb_agg(y order by y.paid_at, y.earned_at) from (
        select 'Shop' as party, s.name, p.reference, p.paid_at, e.order_number, e.kind, e.reason, e.amount_etb, e.earned_at
          from public.partner_earnings e join public.partner_payouts p on p.id = e.payout_id join public.partner_shops s on s.id = e.shop_id
         where p.paid_at >= p_from and p.paid_at < p_to
        union all
        select 'Courier', pr.full_name, c.reference, c.paid_at, coalesce(e.order_number, ''), e.kind, e.reason, e.amount_etb, e.earned_at
          from public.courier_earnings e join public.courier_payouts c on c.id = e.payout_id join public.profiles pr on pr.id = e.courier_id
         where c.paid_at >= p_from and c.paid_at < p_to
        limit 20000) y), '[]'::jsonb));
end;
$$;
revoke all on function public.admin_finance_payouts(timestamptz, timestamptz) from public, anon;
grant execute on function public.admin_finance_payouts(timestamptz, timestamptz) to authenticated;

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
  elsif p_kind = 'printing' then perform private.require_permission('printing.view');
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
