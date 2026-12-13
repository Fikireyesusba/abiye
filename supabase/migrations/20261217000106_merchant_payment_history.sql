-- =============================================================================
-- 0106 Business app: the shop OWNER sees the shop's payment history — each payment with the period it covered,
-- reference, the bank account it went to (last 4 digits) and every order, refund take-back and deduction it settled;
-- plus the bank account Abiye has on file (last 4 digits). Agents do not see it. Needs 0104.
-- =============================================================================

create or replace function private.mask_bank(p jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case when p is null then null else jsonb_build_object('bank_name', p ->> 'bank_name', 'account_holder', p ->> 'account_holder',
    'account_ending', right(regexp_replace(coalesce(p ->> 'account_number', ''), '\D', '', 'g'), 4)) end;
$$;

create or replace function public.merchant_payouts()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_shop uuid := private.shop_owner_required();
begin
  return jsonb_build_object(
    'bank_on_file', (select private.mask_bank(jsonb_build_object('bank_name', b.bank_name, 'account_holder', b.account_holder, 'account_number', b.account_number))
                       from public.payee_banks b where b.party = 'shop' and b.ref_id = v_shop),
    'current_period_end', private.period_end_for((now() at time zone 'Europe/Warsaw')::date),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'paid_at', p.paid_at, 'period_end', p.period_end, 'amount_etb', p.amount_etb, 'orders', p.orders,
               'reference', p.reference, 'note', p.note, 'bank', private.mask_bank(p.bank_snapshot),
               'lines', (select coalesce(jsonb_agg(jsonb_build_object('order_number', e.order_number, 'kind', e.kind, 'reason', e.reason,
                                  'amount_etb', e.amount_etb, 'earned_at', e.earned_at) order by e.earned_at), '[]'::jsonb)
                           from public.partner_earnings e where e.payout_id = p.id))
             order by p.paid_at desc)
        from (select * from public.partner_payouts where shop_id = v_shop order by paid_at desc limit 48) p), '[]'::jsonb));
end;
$$;

revoke all on function private.mask_bank(jsonb) from public;
revoke all on function public.merchant_payouts() from public, anon;
grant execute on function public.merchant_payouts() to authenticated;
