-- 0123: couriers and shop users (external) get their own, limited permission list, separate from staff permissions.
--   * admin_permissions.audience / admin_roles.audience: 'staff' | 'courier' | 'shop'.
--     deliveries.own = courier, partner.own = shop; the built-in sets Courier = courier, Partner shop = shop.
--     Only those two sets are external (new permission sets are always staff sets).
--   * A permission can only be in a set, or given personally to a person, of the same audience
--     (Super Admin keeps every permission). Enforced by a trigger on role_permissions and profile_permissions.
--   * A person cannot be moved between a staff set and a courier / shop set (admin_set_staff_role).
--   * Existing mixed grants are removed.
-- Re-runnable.

alter table public.admin_permissions add column if not exists audience text not null default 'staff';
alter table public.admin_roles add column if not exists audience text not null default 'staff';
alter table public.admin_permissions drop constraint if exists admin_permissions_audience_check;
alter table public.admin_permissions add constraint admin_permissions_audience_check check (audience in ('staff', 'courier', 'shop'));
alter table public.admin_roles drop constraint if exists admin_roles_audience_check;
alter table public.admin_roles add constraint admin_roles_audience_check check (audience in ('staff', 'courier', 'shop'));

update public.admin_permissions set audience = 'courier' where key = 'deliveries.own' and audience <> 'courier';
update public.admin_permissions set audience = 'shop' where key = 'partner.own' and audience <> 'shop';
update public.admin_roles set audience = 'courier' where key = 'courier' and audience <> 'courier';
update public.admin_roles set audience = 'shop' where key = 'partner' and audience <> 'shop';

-- Only the built-in Courier and Partner shop sets are external.
alter table public.admin_roles drop constraint if exists admin_roles_external_builtin;
alter table public.admin_roles add constraint admin_roles_external_builtin
  check ((key = 'courier') = (audience = 'courier') and (key = 'partner') = (audience = 'shop'));

-- Remove mixed grants (staff permissions on courier / shop sets or people, and the other way round).
delete from public.role_permissions rp
 using public.admin_roles r, public.admin_permissions ap
 where r.id = rp.role_id and ap.key = rp.permission_key and r.key <> 'super_admin' and ap.audience <> r.audience;
delete from public.profile_permissions pp
 using public.admin_permissions ap
 where ap.key = pp.permission_key
   and not exists (select 1 from public.profiles p join public.admin_roles r on r.id = p.role_id
                    where p.id = pp.profile_id and (r.key = 'super_admin' or r.audience = ap.audience))
   and not (ap.audience = 'staff' and exists (select 1 from public.profiles p where p.id = pp.profile_id and p.role_id is null));

create or replace function private.permission_audience_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_perm text;
  v_role text;
  v_key text;
begin
  select audience into v_perm from public.admin_permissions where key = new.permission_key;
  if tg_table_name = 'role_permissions' then
    select key, audience into v_key, v_role from public.admin_roles where id = new.role_id;
  else
    select r.key, r.audience into v_key, v_role
      from public.profiles p left join public.admin_roles r on r.id = p.role_id where p.id = new.profile_id;
  end if;
  if v_key is distinct from 'super_admin' and coalesce(v_perm, 'staff') <> coalesce(v_role, 'staff') then
    perform private.app_error('permission_audience', new.permission_key);
  end if;
  return new;
end;
$$;
revoke all on function private.permission_audience_check() from public, anon, authenticated;

drop trigger if exists role_permissions_audience on public.role_permissions;
create trigger role_permissions_audience before insert or update on public.role_permissions
  for each row execute function private.permission_audience_check();
drop trigger if exists profile_permissions_audience on public.profile_permissions;
create trigger profile_permissions_audience before insert or update on public.profile_permissions
  for each row execute function private.permission_audience_check();

-- Staff stay in staff sets; couriers / shop users stay in their own set.
create or replace function public.admin_set_staff_role(p_user_id uuid, p_role_key text, p_is_active boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role smallint;
  v_audience text;
  v_super smallint;
begin
  perform private.require_permission('staff.manage');
  if p_user_id = (select auth.uid()) then perform private.app_error('cannot_modify_self'); end if;
  select id, audience into v_role, v_audience from public.admin_roles where key = p_role_key;
  if not found then perform private.app_error('invalid_role'); end if;
  if v_audience is distinct from (select coalesce(r.audience, 'staff') from public.profiles p left join public.admin_roles r on r.id = p.role_id
                                   where p.id = p_user_id and p.removed_at is null) then
    if exists (select 1 from public.profiles where id = p_user_id and removed_at is null) then
      perform private.app_error('permission_audience', p_role_key);
    end if;
  end if;
  select id into v_super from public.admin_roles where key = 'super_admin';

  perform pg_advisory_xact_lock(hashtext('staff_roles'));
  -- (The profiles audit trigger records every change, incl. the Telegram copy.)
  update public.profiles set role_id = v_role, is_active = p_is_active where id = p_user_id and removed_at is null;
  if not found then perform private.app_error('not_found'); end if;
  if not exists (select 1 from public.profiles where role_id = v_super and is_active) then
    perform private.app_error('last_super_admin');
  end if;
end;
$$;
