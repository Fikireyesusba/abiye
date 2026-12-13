-- =============================================================================
-- 0108 Courier app: the courier enters / changes their own bank account (Profile → Bank account for payments).
--   * courier_set_bank(bank, holder, number): courier only; audited (last 4 digits); the courier is notified
--     (so a change made by someone else on their phone is noticed).
--   * Finance shows when the account was last changed by the courier / shop itself, so the office can confirm it
--     with them before sending money.
-- Needs 0104 and 0106.
-- =============================================================================

create or replace function public.courier_set_bank(p_bank_name text, p_account_holder text, p_account_number text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_number text := regexp_replace(btrim(coalesce(p_account_number, '')), '\s+', ' ', 'g');
  v_end text;
begin
  perform private.require_permission('deliveries.own');
  if not exists (select 1 from public.profiles p join public.admin_roles r on r.id = p.role_id
                  where p.id = v_uid and r.key = 'courier' and p.is_active and p.removed_at is null) then
    perform private.app_error('forbidden');
  end if;
  if char_length(btrim(coalesce(p_bank_name, ''))) not between 2 and 80 or char_length(btrim(coalesce(p_account_holder, ''))) not between 2 and 120
     or v_number !~ '^[0-9][0-9 -]{4,32}[0-9]$' then
    perform private.app_error('invalid_request', 'bank');
  end if;
  insert into public.payee_banks (party, ref_id, bank_name, account_holder, account_number, updated_by)
  values ('courier', v_uid, btrim(p_bank_name), btrim(p_account_holder), v_number, v_uid)
  on conflict (party, ref_id) do update set bank_name = excluded.bank_name, account_holder = excluded.account_holder,
    account_number = excluded.account_number, updated_by = v_uid, updated_at = now();
  v_end := right(regexp_replace(v_number, '\D', '', 'g'), 4);
  perform private.audit('payee_bank_set', 'profiles', v_uid::text, null, null,
    jsonb_build_object('party', 'courier', 'by', 'courier', 'courier_user_id', private.member_of(v_uid), 'bank', btrim(p_bank_name), 'account_ending', v_end,
      'name', (select full_name from public.profiles where id = v_uid)));
  perform private.notify_courier(v_uid, 'payout', 'Bank account changed',
    'Payments will go to ' || btrim(p_bank_name) || ' ending ' || v_end || '. If you did not make this change, tell the office now.', null);
  return private.mask_bank(jsonb_build_object('bank_name', btrim(p_bank_name), 'account_holder', btrim(p_account_holder), 'account_number', v_number));
end;
$$;
revoke all on function public.courier_set_bank(text, text, text) from public, anon;
grant execute on function public.courier_set_bank(text, text, text) to authenticated;

-- Finance: when the bank account was changed and whether by the shop / courier itself.
CREATE OR REPLACE FUNCTION public.admin_finance_overview(p_period_end date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_end date;
  v_cut timestamptz;
begin
  perform private.require_permission('finance.payouts');
  v_end := private.check_period(p_period_end);
  v_cut := private.period_cutoff(v_end);
  return jsonb_build_object(
    'period_end', v_end, 'period_start', case when extract(day from v_end) = 15 then date_trunc('month', v_end)::date else (date_trunc('month', v_end) + interval '15 days')::date end,
    'current_period_end', private.period_end_for((now() at time zone 'Europe/Warsaw')::date),
    'shops', coalesce((
      select jsonb_agg(x.j order by (x.j ->> 'due_etb')::numeric desc, x.j ->> 'name') from (
        select jsonb_build_object('id', s.id, 'name', s.name, 'is_active', s.is_active, 'sells', s.sells,
          'bank', (select jsonb_build_object('bank_name', b.bank_name, 'account_holder', b.account_holder, 'account_number', b.account_number,
                            'updated_at', b.updated_at, 'by_payee', exists (select 1 from public.partner_staff ps where ps.shop_id = s.id and ps.profile_id = b.updated_by))
                     from public.payee_banks b where b.party = 'shop' and b.ref_id = s.id),
          'due_etb', (select coalesce(sum(r.amount_etb), 0) from private.finance_shop_rows(s.id, v_cut) r),
          'deductions_etb', (select coalesce(sum(r.amount_etb), 0) from private.finance_shop_rows(s.id, v_cut) r where r.amount_etb < 0),
          'lines', (select coalesce(jsonb_agg(jsonb_build_object('order_number', r.order_number, 'kind', r.kind, 'amount_etb', r.amount_etb,
                      'earned_at', r.earned_at, 'reason', r.reason) order by r.earned_at), '[]'::jsonb)
                      from (select * from private.finance_shop_rows(s.id, v_cut) order by earned_at limit 200) r),
          'later_etb', (select coalesce(sum(e.amount_etb), 0) from public.partner_earnings e
                         where e.shop_id = s.id and e.payout_id is null and e.amount_etb > 0 and e.earned_at >= v_cut),
          'held', (select coalesce(jsonb_agg(e.order_number order by e.order_number), '[]'::jsonb) from public.partner_earnings e join public.orders o on o.id = e.order_id
                    where e.shop_id = s.id and e.payout_id is null and e.amount_etb > 0 and o.status <> 'completed'),
          'refund_warnings', (select coalesce(jsonb_agg(distinct o.order_number), '[]'::jsonb)
                               from public.order_shop_parts sp join public.orders o on o.id = sp.order_id
                              where sp.shop_id = s.id and sp.status = 'collected' and o.refunded_etb > 0 and sp.refunded_etb = 0
                                and exists (select 1 from public.partner_earnings e where e.order_id = o.id and e.shop_id = s.id and e.payout_id is null)),
          'last_payout', (select jsonb_build_object('amount_etb', p.amount_etb, 'paid_at', p.paid_at, 'period_end', p.period_end, 'reference', p.reference)
                            from public.partner_payouts p where p.shop_id = s.id order by p.paid_at desc limit 1)) as j
          from public.partner_shops s
         where s.is_active or exists (select 1 from public.partner_earnings e where e.shop_id = s.id and e.payout_id is null)) x), '[]'::jsonb),
    'couriers', coalesce((
      select jsonb_agg(x.j order by (x.j ->> 'due_etb')::numeric desc, x.j ->> 'name') from (
        select jsonb_build_object('id', p.id, 'name', p.full_name, 'member_id', private.member_of(p.id), 'is_active', p.is_active,
          'bank', (select jsonb_build_object('bank_name', b.bank_name, 'account_holder', b.account_holder, 'account_number', b.account_number,
                            'updated_at', b.updated_at, 'by_payee', b.updated_by = p.id)
                     from public.payee_banks b where b.party = 'courier' and b.ref_id = p.id),
          'due_etb', (select coalesce(sum(r.amount_etb), 0) from private.finance_courier_rows(p.id, v_cut) r),
          'deductions_etb', (select coalesce(sum(r.amount_etb), 0) from private.finance_courier_rows(p.id, v_cut) r where r.amount_etb < 0),
          'lines', (select coalesce(jsonb_agg(jsonb_build_object('order_number', r.order_number, 'kind', r.kind, 'amount_etb', r.amount_etb,
                      'earned_at', r.earned_at, 'reason', r.reason) order by r.earned_at), '[]'::jsonb)
                      from (select * from private.finance_courier_rows(p.id, v_cut) order by earned_at limit 200) r),
          'later_etb', (select coalesce(sum(e.amount_etb), 0) from public.courier_earnings e
                         where e.courier_id = p.id and e.payout_id is null and e.amount_etb > 0 and e.earned_at >= v_cut),
          'held', (select coalesce(jsonb_agg(e.order_number order by e.order_number), '[]'::jsonb) from public.courier_earnings e join public.orders o on o.id = e.order_id
                    where e.courier_id = p.id and e.payout_id is null and e.amount_etb > 0 and o.status <> 'completed'),
          'last_payout', (select jsonb_build_object('amount_etb', cp.amount_etb, 'paid_at', cp.paid_at, 'period_end', cp.period_end, 'reference', cp.reference)
                            from public.courier_payouts cp where cp.courier_id = p.id order by cp.paid_at desc limit 1)) as j
          from public.profiles p join public.admin_roles r on r.id = p.role_id and r.key = 'courier'
         where p.removed_at is null
           and (p.is_active or exists (select 1 from public.courier_earnings e where e.courier_id = p.id and e.payout_id is null))) x), '[]'::jsonb));
end;
$function$;
