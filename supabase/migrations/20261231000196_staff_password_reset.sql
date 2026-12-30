-- 0196: office staff (and the Super Admin) reset a forgotten password themselves: email → 6-digit code by email →
-- the code + their authenticator app code (when they have one) + a new password. Until now the reset codes went only
-- to Courier / Business app accounts and staff got nothing.
--   staff_reset_account(): the server's lookup (service role only) — an active office staff account for this email,
--   its role (to keep the Super Admin on its own address) and whether it has an authenticator set up.
-- Re-runnable.

create or replace function public.staff_reset_account(p_email text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
           'user_id', u.id,
           'email', lower(u.email),
           'role', r.key,
           'has_totp', exists (select 1 from auth.mfa_factors f where f.user_id = u.id and f.factor_type = 'totp' and f.status = 'verified'))
    from auth.users u
    join public.profiles p on p.id = u.id and p.is_active and p.removed_at is null
    join public.admin_roles r on r.id = p.role_id and r.key not in ('courier', 'partner')
   where p_email is not null and lower(u.email) = lower(btrim(p_email))
     and u.email not like '%.invalid'
     and (u.banned_until is null or u.banned_until < now())
   limit 1
$$;
revoke all on function public.staff_reset_account(text) from public, anon, authenticated;
grant execute on function public.staff_reset_account(text) to service_role;

-- CHECK: should return true
-- select exists (select 1 from pg_proc where proname = 'staff_reset_account');
