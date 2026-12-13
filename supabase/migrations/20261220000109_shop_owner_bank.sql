-- =============================================================================
-- 0109 Business app: the shop OWNER enters / changes the shop's bank account (Payment history page).
--   * merchant_set_bank(bank, holder, number): owner only; audited (last 4 digits); every owner of the shop gets
--     an email "Bank account changed" (so a change made by someone else is noticed).
--   * Finance already flags accounts changed by the shop's own staff until the office marks them checked (0108).
-- Needs 0104, 0106 and 0108.
-- =============================================================================

create or replace function public.merchant_set_bank(p_bank_name text, p_account_holder text, p_account_number text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_shop uuid := private.shop_owner_required();
  v_number text := regexp_replace(btrim(coalesce(p_account_number, '')), '\s+', ' ', 'g');
  v_end text;
  v_name text;
  v_by text;
begin
  if char_length(btrim(coalesce(p_bank_name, ''))) not between 2 and 80 or char_length(btrim(coalesce(p_account_holder, ''))) not between 2 and 120
     or v_number !~ '^[0-9][0-9 -]{4,32}[0-9]$' then
    perform private.app_error('invalid_request', 'bank');
  end if;
  insert into public.payee_banks (party, ref_id, bank_name, account_holder, account_number, updated_by)
  values ('shop', v_shop, btrim(p_bank_name), btrim(p_account_holder), v_number, v_uid)
  on conflict (party, ref_id) do update set bank_name = excluded.bank_name, account_holder = excluded.account_holder,
    account_number = excluded.account_number, updated_by = v_uid, updated_at = now();
  v_end := right(regexp_replace(v_number, '\D', '', 'g'), 4);
  select name into v_name from public.partner_shops where id = v_shop;
  select full_name into v_by from public.profiles where id = v_uid;
  perform private.audit('payee_bank_set', 'partner_shop', v_shop::text, null, null,
    jsonb_build_object('party', 'shop', 'by', 'shop_owner', 'by_user_id', private.member_of(v_uid), 'bank', btrim(p_bank_name), 'account_ending', v_end, 'name', v_name));
  -- Email every active owner of the shop.
  perform private.enqueue_customer_email('shop_bank_changed', 'shop_bank:' || v_shop || ':' || ps.profile_id || ':' || extract(epoch from clock_timestamp())::text,
            ps.profile_id, jsonb_build_object('shop', v_name, 'bank', btrim(p_bank_name), 'account_ending', v_end, 'changed_by', coalesce(v_by, 'an owner')))
    from public.partner_staff ps join public.profiles p on p.id = ps.profile_id
   where ps.shop_id = v_shop and ps.is_owner and p.is_active and p.removed_at is null;
  return private.mask_bank(jsonb_build_object('bank_name', btrim(p_bank_name), 'account_holder', btrim(p_account_holder), 'account_number', v_number));
end;
$$;
revoke all on function public.merchant_set_bank(text, text, text) from public, anon;
grant execute on function public.merchant_set_bank(text, text, text) to authenticated;
