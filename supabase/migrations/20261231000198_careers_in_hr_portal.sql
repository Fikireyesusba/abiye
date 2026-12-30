-- 0198: Careers moves from the admin portal to the HR portal (hr.abiye.site → Careers).
--   An HR portal session (0176) carries only hr.manage; now it also carries careers.manage, so people with that
--   permission (the Super Admin, and anyone it is given to) manage job openings and the Careers page there.
--   Nobody gains a permission: careers.manage still comes only from their permission set or personal permissions.
-- Re-runnable.

create or replace function private.has_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.mfa_verified() and (p_permission in ('hr.manage', 'careers.manage') or not private.session_is_hr()) and exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.is_active
      and (exists (select 1 from public.role_permissions rp where rp.role_id = p.role_id and rp.permission_key = p_permission and rp.access = 'edit')
        or exists (select 1 from public.profile_permissions pp where pp.profile_id = p.id and pp.permission_key = p_permission and pp.access = 'edit'))
  )
$$;

create or replace function private.can_view(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.mfa_verified() and (p_permission in ('hr.manage', 'careers.manage') or not private.session_is_hr()) and exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.is_active
      and (exists (select 1 from public.role_permissions rp where rp.role_id = p.role_id and rp.permission_key = p_permission)
        or exists (select 1 from public.profile_permissions pp where pp.profile_id = p.id and pp.permission_key = p_permission))
  )
$$;

create or replace function public.my_admin_context()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when p.id is null then null else jsonb_build_object(
    'user_id', p.id,
    'full_name', p.full_name,
    'role', r.key,
    'role_name', r.name,
    'permissions', coalesce((
      select jsonb_agg(k order by k) from (
        select rp.permission_key as k from public.role_permissions rp where rp.role_id = p.role_id
        union
        select pp.permission_key from public.profile_permissions pp where pp.profile_id = p.id) x
      where not s.hr or x.k in ('hr.manage', 'careers.manage')
    ), '[]'::jsonb),
    'edit_permissions', coalesce((
      select jsonb_agg(k order by k) from (
        select rp.permission_key as k from public.role_permissions rp where rp.role_id = p.role_id and rp.access = 'edit'
        union
        select pp.permission_key from public.profile_permissions pp where pp.profile_id = p.id and pp.access = 'edit') x
      where not s.hr or x.k in ('hr.manage', 'careers.manage')
    ), '[]'::jsonb),
    'locked', private.screen_locked(),
    'has_lock_pin', exists (select 1 from private.staff_lock_pins l where l.profile_id = p.id),
    'hr_session', s.hr,
    'service_session', private.session_is_service()
  ) end
  from (select private.session_is_hr() as hr) s
  left join public.profiles p on p.id = (select auth.uid()) and p.is_active and private.mfa_verified()
  left join public.admin_roles r on r.id = p.role_id
$$;

-- CHECK: should return true
-- select pg_get_functiondef('private.has_permission(text)'::regprocedure) like '%careers.manage%';
