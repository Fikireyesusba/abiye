-- Staff page speed: which staff accounts have finished their two-step login setup, in one query
-- (it used to ask the sign-in service once per staff member). Server only.

create or replace function public.staff_two_step_users()
returns table (id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select distinct f.user_id
    from auth.mfa_factors f join public.profiles p on p.id = f.user_id
   where f.status::text = 'verified'
$$;
revoke all on function public.staff_two_step_users() from public, anon, authenticated;
grant execute on function public.staff_two_step_users() to service_role;
