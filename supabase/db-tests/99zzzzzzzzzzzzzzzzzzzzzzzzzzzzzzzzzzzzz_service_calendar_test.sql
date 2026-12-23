-- 0179: shared calendar — events by anyone on staff, change windows, who is away.
\ir _helpers.sql

select pg_temp.ok((select relrowsecurity from pg_class where oid = 'public.calendar_events'::regclass), 'calendar_events has RLS');

select pg_temp.login(:staff);
select public.calendar_event_save(jsonb_build_object('title', 'Team meeting', 'kind', 'meeting', 'starts_at', now() + interval '1 day', 'ends_at', now() + interval '1 day 1 hour')) as ev \gset
select pg_temp.throws($$select public.calendar_event_save(jsonb_build_object('title', 'Bad', 'starts_at', now(), 'ends_at', now() - interval '1 hour'))$$, '%invalid_request%', 'end after start');
reset role;

-- Someone else sees it but cannot change it; a Super Admin can.
select pg_temp.login(:staff2);
select pg_temp.ok((select count(*) from public.calendar_events where id = :'ev') = 1, 'everyone on staff sees events');
select pg_temp.ok((select count(*) from jsonb_array_elements(public.calendar_items(now(), now() + interval '7 days')) x where x ->> 'id' = :'ev' and (x ->> 'mine')::boolean = false) = 1, 'listed, not mine');
select pg_temp.throws(format($$select public.calendar_event_delete(%L)$$, :'ev'), '%not_found%', 'cannot delete someone else''s event');
reset role;
select pg_temp.login(:super);
select public.calendar_event_save(jsonb_build_object('id', :'ev', 'title', 'Team meeting (moved)', 'starts_at', now() + interval '2 days', 'ends_at', now() + interval '2 days 1 hour'));
reset role;
select pg_temp.ok((select title from public.calendar_events where id = :'ev') = 'Team meeting (moved)', 'Super Admin edits any event');

-- Approved leave shows as "Away" with the name only.
insert into public.hr_leave_requests (profile_id, full_name, kind, start_date, end_date, days, reason, status)
values (:staff, 'Staff One', 'sick', current_date + 3, current_date + 4, 2, 'private reason', 'approved');
select pg_temp.login(:staff2);
select pg_temp.ok((select count(*) from jsonb_array_elements(public.calendar_items(now(), now() + interval '10 days')) x
  where x ->> 'type' = 'away' and x ->> 'title' = 'Staff One' and x::text not like '%private%' and x::text not like '%sick%') = 1, 'away shown without the reason');
select pg_temp.throws($$select public.calendar_items(now(), now() + interval '90 days')$$, '%invalid_request%', 'at most 62 days');
reset role;

-- Customers cannot see the calendar.
select pg_temp.login(:customer);
select pg_temp.throws($$select public.calendar_items(now(), now() + interval '7 days')$$, '%forbidden%', 'customers: no calendar');
select pg_temp.ok((select count(*) from public.calendar_events) = 0, 'customers see no events');
reset role;
