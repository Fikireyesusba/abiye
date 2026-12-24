-- 0185: the emergency contact is part of the employee's details in the HR portal (the separate "HR details" form is
-- no longer shown there; documents stay). Copied once from the old HR details (staff_hr).

alter table public.employees add column if not exists emergency_name text check (char_length(emergency_name) <= 120);
alter table public.employees add column if not exists emergency_phone text check (emergency_phone is null or emergency_phone ~ '^\+[0-9]{8,15}$');

-- Saved together with the employee's details (hr.manage).
create or replace function public.hr_set_emergency(p_employee uuid, p_name text, p_phone text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_name text := nullif(btrim(coalesce(p_name, '')), '');
  v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
begin
  perform private.require_permission('hr.manage');
  if char_length(coalesce(v_name, '')) > 120 then perform private.app_error('invalid_request', 'emergency contact'); end if;
  if v_phone is not null and v_phone !~ '^\+[0-9]{8,15}$' then perform private.app_error('invalid_request', 'emergency contact'); end if;
  update public.employees set emergency_name = v_name, emergency_phone = v_phone
   where id = p_employee and (emergency_name is distinct from v_name or emergency_phone is distinct from v_phone);
  if not found and not exists (select 1 from public.employees where id = p_employee) then perform private.app_error('not_found'); end if;
end;
$$;
revoke all on function public.hr_set_emergency(uuid, text, text) from public, anon;
grant execute on function public.hr_set_emergency(uuid, text, text) to authenticated;

-- Once: from the old HR details.
update public.employees e set emergency_name = coalesce(e.emergency_name, nullif(btrim(h.emergency_name), '')),
                              emergency_phone = coalesce(e.emergency_phone, h.emergency_phone)
  from public.staff_hr h
 where h.profile_id = e.profile_id and (h.emergency_name is not null or h.emergency_phone is not null)
   and e.emergency_name is null and e.emergency_phone is null;

-- CHECK: should return true
-- select to_regprocedure('public.hr_set_emergency(uuid,text,text)') is not null
--    and exists (select 1 from information_schema.columns where table_name = 'employees' and column_name = 'emergency_phone');
