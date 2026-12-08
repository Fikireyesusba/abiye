-- =============================================================================
-- 0091 SUPER ADMINS BELONG TO ENGINEERING
--   New Super Admins join the Engineering team; existing Super Admins still in Operations (the old default) move to
--   Engineering. Anyone placed in another team by hand stays there.
-- =============================================================================

create or replace function private.default_team_for_role(p_role_id bigint)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select t.id from public.staff_teams t
   where t.key = case (select r.key from public.admin_roles r where r.id = p_role_id)
                   when 'courier' then 'courier' when 'partner' then 'shops'
                   when 'engineering' then 'engineering' when 'super_admin' then 'engineering'
                   else 'operations' end
$$;

update public.profiles p
   set team_id = (select id from public.staff_teams where key = 'engineering')
 where p.role_id = (select id from public.admin_roles where key = 'super_admin')
   and (p.team_id is null or p.team_id = (select id from public.staff_teams where key = 'operations'));
