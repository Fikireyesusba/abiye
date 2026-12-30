-- 0193: people delete their own account (shop, Courier and Business apps; needed for Google Play / the App Store).
--   * private.account_delete_blockers(): what must be finished first — open orders, money in the wallet, a delivery on
--     the way, courier earnings not paid out yet, shop owner (close the shop with us first), staff accounts.
--   * my_account_delete_check(): the signed-in person's blockers (the app shows them before the button).
--   * account_self_delete(): service role only, after the website re-checked the password. Removes the personal details
--     everywhere; orders, wallet and earnings records stay for the accounts, without name, phone or address.
--     Returns the files to remove from storage. The website then deletes the sign-in (or, with records kept,
--     replaces its email with a dead address and blocks it).
-- Re-runnable.

create or replace function private.account_delete_blockers(p_user_id uuid)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(b order by b), '{}') from (
    select 'staff' as b where exists (select 1 from public.profiles where id = p_user_id)
                         and coalesce(private.app_user_kind(p_user_id), '') not in ('courier', 'shop')
    union all
    select 'open_orders' where exists (select 1 from public.orders where user_id = p_user_id
      and status in ('awaiting_payment', 'pending_verification', 'payment_rejected', 'confirmed', 'processing', 'ready_for_pickup', 'out_for_delivery'))
    union all
    select 'wallet_balance' where exists (select 1 from public.customer_accounts where id = p_user_id and wallet_balance_etb > 0)
    union all
    select 'active_delivery' where exists (select 1 from public.orders where courier_id = p_user_id
      and status in ('confirmed', 'processing', 'ready_for_pickup', 'out_for_delivery'))
    union all
    select 'unpaid_earnings' where (select coalesce(sum(amount_etb), 0) from public.courier_earnings
                                     where courier_id = p_user_id and payout_id is null) > 0
    union all
    select 'shop_owner' where exists (select 1 from public.partner_staff where profile_id = p_user_id and is_owner)
  ) x
$$;
revoke all on function private.account_delete_blockers(uuid) from public;

create or replace function public.my_account_delete_check()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when (select auth.uid()) is null then null
    else jsonb_build_object('blockers', to_jsonb(private.account_delete_blockers((select auth.uid())))) end
$$;
revoke all on function public.my_account_delete_check() from public, anon;
grant execute on function public.my_account_delete_check() to authenticated;

create or replace function public.account_self_delete(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_blockers text[] := private.account_delete_blockers(p_user_id);
  v_files jsonb;
  v_photo text;
  v_history boolean;
  v_kind text := private.app_user_kind(p_user_id);
begin
  if v_kind is null then perform private.app_error('not_found'); end if;
  if cardinality(v_blockers) > 0 then perform private.app_error('account_delete_blocked', array_to_string(v_blockers, ',')); end if;

  -- Files to remove from storage: identity photos (private bucket) and the profile photo.
  select coalesce(jsonb_agg(p), '[]') into v_files from (
    select unnest(array[selfie_path, doc_front_path, doc_back_path]) p from public.identity_checks where user_id = p_user_id
  ) f where p is not null;
  select photo_path into v_photo from public.customer_accounts where id = p_user_id;

  v_history := exists (select 1 from public.orders where user_id = p_user_id or courier_id = p_user_id)
            or exists (select 1 from public.wallet_ledger where user_id = p_user_id)
            or exists (select 1 from public.wallet_topups where user_id = p_user_id)
            or exists (select 1 from public.courier_earnings where courier_id = p_user_id)
            or exists (select 1 from public.courier_payouts where courier_id = p_user_id)
            or exists (select 1 from public.order_notes where author_id = p_user_id);

  -- Orders stay for the accounts, without the person's details.
  update public.orders set customer_name = 'Deleted customer', customer_phone = '+251900000000',
         address_line = case when address_line is null then null else 'Removed' end, delivery_instructions = null
   where user_id = p_user_id;
  delete from public.addresses where customer_id = p_user_id;
  delete from public.identity_checks where user_id = p_user_id;
  delete from private.customer_identity where user_id = p_user_id;
  delete from public.email_verifications where user_id = p_user_id;
  delete from public.push_subscriptions where user_id = p_user_id;
  delete from public.customer_carts where user_id = p_user_id;
  delete from public.stock_alerts where user_id = p_user_id;
  delete from public.customer_trusted_devices where user_id = p_user_id;
  delete from public.sms_codes where user_id = p_user_id;
  delete from public.fikir_conversations where user_id = p_user_id;
  update public.support_tickets set visitor_contact = null where user_id = p_user_id;
  update public.customer_accounts
     set full_name = 'Deleted customer', phone = null, date_of_birth = null, sex = null, default_address = null,
         default_zone_id = null, photo_path = null, deactivated_at = coalesce(deactivated_at, now()),
         deactivation_reason = 'Deleted by the account holder'
   where id = p_user_id;
  -- Couriers and shop users: off duty, off every shop, access removed, details cleared (history keeps "Deleted user").
  if v_kind in ('courier', 'shop') then
    delete from public.partner_staff where profile_id = p_user_id;
    update public.courier_profiles set on_duty = false, on_duty_since = null, phone = null where profile_id = p_user_id;
    update public.profiles set full_name = 'Deleted user', phone = null, date_of_birth = null, sex = null,
                               is_active = false, removed_at = coalesce(removed_at, now())
     where id = p_user_id;
  end if;

  perform private.audit('account_self_deleted', 'app_user', p_user_id::text, null, null,
    jsonb_build_object('user_id', private.member_of(p_user_id), 'kind', v_kind, 'records_kept', v_history));
  return jsonb_build_object('files', v_files, 'photo', v_photo, 'records_kept', v_history, 'kind', v_kind);
end;
$$;
revoke all on function public.account_self_delete(uuid) from public, anon, authenticated;
grant execute on function public.account_self_delete(uuid) to service_role;

-- CHECK: should return true
-- select exists (select 1 from pg_proc where proname = 'account_self_delete') and exists (select 1 from pg_proc where proname = 'my_account_delete_check');
