-- 0195: Directory in the team chat portal — every office staff member's work contact card.
--   Shown to all office staff (the same people who can use the chat): name, photo, job title, level, team, role,
--   manager, people reporting to them, work email, phone, location, "about", start date, status (working / on leave
--   until … — never the kind of leave), and their work status (available, break, meeting, lunch).
--   Never shown: personal email, emergency contact, birth date, sex, leave kind / reason, termination details, salary.
--   People who left (terminated) or whose account is switched off are not listed. Couriers and shop partners are not
--   listed. Re-runnable.

create or replace function public.chat_directory(p_search text default null, p_team bigint default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.chat_user();   -- office staff only (raises "forbidden" for anyone else)
  v_q text := nullif(lower(btrim(replace(replace(coalesce(p_search, ''), '%', ''), '_', ''))), '');
begin
  return jsonb_build_object(
    'me', v_me,
    'teams', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name) order by t.sort_order, t.name), '[]'::jsonb)
                from public.staff_teams t
               where exists (select 1 from public.profiles p join public.admin_roles r on r.id = p.role_id
                              where p.team_id = t.id and p.is_active and p.removed_at is null and r.key not in ('courier', 'partner'))),
    'people', (select coalesce(jsonb_agg(x.j order by x.sort_name), '[]'::jsonb) from (
      select lower(coalesce(e.full_name, p.full_name, '')) as sort_name,
             jsonb_build_object(
               'id', p.id,
               'name', coalesce(nullif(btrim(e.full_name), ''), p.full_name),
               'job_title', e.job_title,
               'level', e.level,
               'role', r.name,
               'team', t.name,
               'team_id', p.team_id,
               'manager_id', coalesce(mp.id, p.manager_id),
               'manager', coalesce(nullif(btrim(m.full_name), ''), mp.full_name),
               'reports', (select count(*) from public.profiles d join public.admin_roles dr on dr.id = d.role_id
                            where d.manager_id = p.id and d.is_active and d.removed_at is null and dr.key not in ('courier', 'partner')),
               'email', coalesce(u.email, nullif(btrim(e.work_email), '')),   -- 0184: the work email is the sign-in email
               'phone', coalesce(nullif(btrim(e.phone), ''), p.phone),
               'location', e.location,
               'about', e.about,
               'start_date', e.start_date,
               'photo_path', e.photo_path,
               'status', coalesce(e.status, 'active'),
               'away_until', case when e.status = 'on_leave' then e.leave_until end,
               'work_status', p.work_status,
               'on_duty', p.on_duty) as j
        from public.profiles p
        join public.admin_roles r on r.id = p.role_id and r.key not in ('courier', 'partner')
        left join public.employees e on e.profile_id = p.id
        left join public.staff_teams t on t.id = p.team_id
        left join public.employees m on m.id = e.manager_id
        left join public.profiles mp on mp.id = coalesce(m.profile_id, p.manager_id)
        left join auth.users u on u.id = p.id
       where p.is_active and p.removed_at is null
         and coalesce(e.status, 'active') <> 'terminated'
         and (p_team is null or p.team_id = p_team)
         and (v_q is null
              or lower(coalesce(e.full_name, p.full_name, '')) like '%' || v_q || '%'
              or lower(coalesce(e.job_title, '')) like '%' || v_q || '%'
              or lower(coalesce(t.name, '')) like '%' || v_q || '%'
              or lower(r.name) like '%' || v_q || '%'
              or lower(coalesce(e.location, '')) like '%' || v_q || '%'
              or lower(coalesce(e.work_email, u.email, '')) like '%' || v_q || '%'
              or regexp_replace(coalesce(e.phone, p.phone, ''), '[^0-9]', '', 'g') like '%' || nullif(regexp_replace(v_q, '[^0-9]', '', 'g'), '') || '%')
       limit 1000) x));
end;
$$;
revoke all on function public.chat_directory(text, bigint) from public, anon;
grant execute on function public.chat_directory(text, bigint) to authenticated;

-- CHECK: should return true
-- select exists (select 1 from pg_proc where proname = 'chat_directory');
