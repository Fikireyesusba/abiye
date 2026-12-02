-- =============================================================================
-- 0084 STAFF ACCOUNTS ARE NEVER "WAITING FOR APPROVAL"
--   A staff / courier / partner-shop login can also have a customer-account row (made at sign-up, or before the
--   person became staff). Account approvals leaves staff out, but the row stayed "pending", so Grafana's
--   "accounts waiting for approval" counted it while the admin page showed nothing.
--   * Existing staff rows still pending → approved (nothing is sent; staff cannot shop with their login anyway).
--   * A customer who becomes staff → approved at that moment; a row made for an existing staff member → approved.
-- =============================================================================

update public.customer_accounts c
   set approval_status = 'approved', approved_at = coalesce(c.approved_at, now())
 where c.approval_status = 'pending'
   and exists (select 1 from public.profiles p where p.id = c.id);

create or replace function private.staff_account_approved()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_table_name = 'profiles' then
    update public.customer_accounts set approval_status = 'approved', approved_at = coalesce(approved_at, now())
     where id = new.id and approval_status = 'pending';
    return null;
  end if;
  -- customer_accounts (before insert)
  if new.approval_status = 'pending' and exists (select 1 from public.profiles p where p.id = new.id) then
    new.approval_status := 'approved';
    new.approved_at := coalesce(new.approved_at, now());
  end if;
  return new;
end;
$$;
revoke all on function private.staff_account_approved() from public;

drop trigger if exists profiles_customer_approved on public.profiles;
create trigger profiles_customer_approved after insert on public.profiles
  for each row execute function private.staff_account_approved();
drop trigger if exists customer_accounts_staff_approved on public.customer_accounts;
create trigger customer_accounts_staff_approved before insert on public.customer_accounts
  for each row execute function private.staff_account_approved();
