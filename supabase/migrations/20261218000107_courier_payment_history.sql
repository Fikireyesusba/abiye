-- =============================================================================
-- 0107 Courier app: the courier sees their payment history — each payment with the period it covered, reference,
-- the bank account it went to (last 4 digits) and every delivery, bonus and deduction it settled; plus the bank
-- account Abiye has on file (last 4 digits). Needs 0106 (private.mask_bank).
-- =============================================================================

create or replace function public.courier_payouts_history()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  perform private.require_permission('deliveries.own');
  return jsonb_build_object(
    'bank_on_file', (select private.mask_bank(jsonb_build_object('bank_name', b.bank_name, 'account_holder', b.account_holder, 'account_number', b.account_number))
                       from public.payee_banks b where b.party = 'courier' and b.ref_id = v_uid),
    'current_period_end', private.period_end_for((now() at time zone 'Europe/Warsaw')::date),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'paid_at', p.paid_at, 'period_end', p.period_end, 'amount_etb', p.amount_etb, 'deliveries', p.deliveries,
               'reference', p.reference, 'note', p.note, 'bank', private.mask_bank(p.bank_snapshot),
               'lines', (select coalesce(jsonb_agg(jsonb_build_object('order_number', e.order_number, 'kind', e.kind, 'reason', e.reason,
                                  'amount_etb', e.amount_etb, 'earned_at', e.earned_at) order by e.earned_at), '[]'::jsonb)
                           from public.courier_earnings e where e.payout_id = p.id))
             order by p.paid_at desc)
        from (select * from public.courier_payouts where courier_id = v_uid order by paid_at desc limit 48) p), '[]'::jsonb));
end;
$$;

revoke all on function public.courier_payouts_history() from public, anon;
grant execute on function public.courier_payouts_history() to authenticated;
