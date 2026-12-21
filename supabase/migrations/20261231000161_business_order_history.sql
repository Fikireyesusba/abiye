-- 0161: Business app → Orders = order history (Home shows only the orders in progress).
-- Finished orders of my shop for the last p_days days (7–365): sold parts (collected / cancelled, with the shop's share)
-- and pick-up orders handled at the shop (collected / cancelled). No customer names or phones in the history.

create or replace function public.business_order_history(p_days integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_shop uuid := private.partner_shop_required();
  v_since timestamptz := now() - make_interval(days => greatest(7, least(coalesce(p_days, 30), 365)));
begin
  return coalesce((
    select jsonb_agg(h order by h ->> 'at' desc) from (select h from (
      select jsonb_build_object('kind', 'sold', 'order_number', o.order_number, 'status', sp.status,
               'payout_etb', sp.payout_etb, 'refunded_etb', sp.refunded_etb,
               'items', (select coalesce(sum(i.quantity), 0) from public.order_items i join public.products p on p.id = i.product_id
                          where i.order_id = o.id and p.shop_id = v_shop),
               'cancel_note', case when sp.status = 'cancelled' then sp.cancel_reason end,
               'at', coalesce(sp.collected_at, sp.updated_at)) as h
        from public.order_shop_parts sp join public.orders o on o.id = sp.order_id
       where sp.shop_id = v_shop and sp.status in ('collected', 'cancelled') and coalesce(sp.collected_at, sp.updated_at) >= v_since
      union all
      select jsonb_build_object('kind', 'pickup', 'order_number', o.order_number,
               'status', case when o.status = 'completed' then 'collected' else 'cancelled' end,
               'at', coalesce(case when o.status = 'completed' then o.delivered_at else o.cancelled_at end, o.updated_at))
        from public.orders o
       where o.partner_shop_id = v_shop and o.payment_status in ('verified', 'refunded') and o.status in ('completed', 'cancelled')
         and coalesce(case when o.status = 'completed' then o.delivered_at else o.cancelled_at end, o.updated_at) >= v_since
    ) u order by h ->> 'at' desc limit 1000) x), '[]'::jsonb);
end;
$$;

revoke all on function public.business_order_history(integer) from public, anon;
grant execute on function public.business_order_history(integer) to authenticated;
