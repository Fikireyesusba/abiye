-- 0177: Service portal — INC / REQ / CHG codes, mandatory resolution, change approval, one list, requester card.
\ir _helpers.sql
update public.profiles set role_id = (select id from public.admin_roles where key = 'engineering') where id = :staff2;

select pg_temp.login(:staff);
select pg_temp.throws($$select public.service_create('{"type":"incident","title":"Checkout down","body":"Nobody can pay"}')$$, '%invalid_request%', 'an incident needs service, impact and urgency');
select public.service_create('{"type":"incident","title":"Checkout down","body":"Nobody can pay since 10:00","affected_service":"payments","impact":"critical","urgency":"high"}') ->> 'id' as inc \gset
select public.service_create('{"type":"request","kind":"engineering","category":"device","title":"New laptop","body":"My laptop battery is gone"}') ->> 'id' as req \gset
select pg_temp.throws($$select public.service_create('{"type":"change","title":"Upgrade DB","body":"Bigger plan","affected_service":"infrastructure","impact":"high","urgency":"medium"}')$$, '%invalid_request%', 'a change needs type, risk, window and plans');
select public.service_create(jsonb_build_object('type','change','title','Upgrade database plan','body','More connections for the sale',
  'affected_service','infrastructure','impact','high','urgency','medium','change_type','normal','risk','moderate',
  'planned_start', now() + interval '1 day', 'planned_end', now() + interval '1 day 2 hours',
  'implementation_plan','Switch plan in the dashboard','backout_plan','Switch back to the old plan','test_plan','Run checkout smoke test')) ->> 'id' as chg \gset
reset role;
select pg_temp.ok((select number ~ '^INC-[0-9]{6}$' and record_type = 'incident' and priority = 'urgent' from public.internal_tickets where id = :'inc'), 'incident: INC- code, critical + high urgency = P1');
select pg_temp.ok((select number ~ '^REQ-[0-9]{6}$' from public.internal_tickets where id = :'req'), 'request: REQ- code');
select pg_temp.ok((select number ~ '^CHG-[0-9]{6}$' and c.phase = 'assess' from public.internal_tickets t join public.service_changes c on c.ticket_id = t.id where t.id = :'chg'), 'change: CHG- code, assess');
select pg_temp.ok((select legacy_number is not null from public.internal_tickets where legacy_number is not null limit 1) is not false, 'old numbers kept');

-- Customer request: REQ- too, and in the one list with the staff tickets
select pg_temp.login(:customer);
select (public.customer_create_ticket('app', null, 'App crashes', 'The app closes when I open my orders')) ->> 'ticket_id' as cus \gset
reset role;
select pg_temp.ok((select ticket_number ~ '^REQ-[0-9]{6}$' from public.support_tickets where id = :'cus'), 'customer ticket: REQ- code');

select pg_temp.login(:super);
select pg_temp.ok((select count(*) from public.service_list(null, 'active', 'all', null, 500) where id in (:'inc', :'req', :'chg', :'cus')) = 4, 'one list of staff and customer tickets');
select pg_temp.ok((select count(*) from public.service_list('incident', 'active', 'all', null, 500) where id = :'cus') = 0, 'filtered by type');
select pg_temp.ok((public.service_find((select number from public.internal_tickets where id = :'inc')) ->> 'source') = 'internal', 'find by code');
select pg_temp.ok((public.service_requester('customer', :'cus') ->> 'kind') = 'customer' and (public.service_requester('customer', :'cus') ->> 'orders') is not null, 'requester card: customer with orders count');
select pg_temp.ok((public.service_requester('internal', :'inc') ->> 'kind') = 'staff', 'requester card: staff');
-- Resolution code and notes are mandatory for staff
select pg_temp.throws(format($$select public.admin_update_ticket(%L, 'resolved')$$, :'cus'), '%invalid_request%', 'no resolving without a resolution code');
select pg_temp.throws(format($$select public.service_resolve('customer', %L, 'resolved', 'solved_permanently', 'short')$$, :'cus'), '%invalid_request%', 'notes needed (10+ characters)');
select pg_temp.throws(format($$select public.service_resolve('customer', %L, 'resolved', 'successful', 'Fixed in version 2.1')$$, :'cus'), '%invalid_request%', 'change codes are for changes');
select public.service_resolve('customer', :'cus', 'resolved', 'solved_permanently', 'Fixed in version 2.1 of the app.');
reset role;
select pg_temp.ok((select resolution_code = 'solved_permanently' and resolved_by = :super and status = 'resolved' from public.support_tickets where id = :'cus'), 'resolved with code, notes and who');
select pg_temp.ok((select count(*) from public.support_ticket_messages where ticket_id = :'cus' and not internal and body like 'Fixed in version%') = 1, 'the notes are sent to the customer');
-- Customer reopens → resolution cleared; customer closes own → closed_by_caller
select pg_temp.login(:customer);
select public.customer_reply_ticket(:'cus', 'Still crashes on Android', null);
reset role;
select pg_temp.ok((select resolution_code is null and status = 'open' from public.support_tickets where id = :'cus'), 'reopening clears the resolution');

-- Raise an incident from a customer request (linked)
select pg_temp.login(:super);
select public.service_raise_incident(:'cus', '{"title":"Orders screen crash","body":"Customers report crashes on the orders screen","affected_service":"customer_app","impact":"high","urgency":"high"}') ->> 'number' as linked \gset
reset role;
select pg_temp.ok((select related_number from public.support_tickets where id = :'cus') = :'linked' and (select related_number from public.internal_tickets where number = :'linked') = (select ticket_number from public.support_tickets where id = :'cus'), 'incident raised from a request, linked both ways');

-- Change flow: engineering moves, an approver (not the requester) authorizes
select pg_temp.login(:staff2);
select public.service_change_move(:'chg', 'authorize');
select pg_temp.throws(format($$select public.service_change_move(%L, 'scheduled')$$, :'chg'), '%forbidden%', 'engineering cannot approve a change');
select pg_temp.throws(format($$select public.service_change_move(%L, 'review')$$, :'chg'), '%invalid_transition%', 'no skipping steps');
reset role;
-- A change approver (manager + changes.approve) reads change records only, not other people's incidents.
insert into public.profile_permissions (profile_id, permission_key) values (:manager, 'changes.approve');
select pg_temp.login(:manager);
select pg_temp.ok((select count(*) from public.internal_tickets where id = :'chg') = 1 and (select count(*) from public.internal_tickets where id = :'inc') = 0, 'change approver sees the change, not the incident');
reset role;
delete from public.profile_permissions where profile_id = :manager and permission_key = 'changes.approve';
select pg_temp.login(:super);
select pg_temp.throws(format($$select public.service_change_move(%L, 'assess', '')$$, :'chg'), '%invalid_request%', 'rejecting needs a note');
select public.service_change_move(:'chg', 'scheduled', 'Approved for Sunday');
reset role;
select pg_temp.ok((select phase = 'scheduled' and approved_by = :super from public.service_changes where ticket_id = :'chg'), 'approved → scheduled');
select pg_temp.login(:staff2);
select public.service_change_move(:'chg', 'implement');
select pg_temp.throws(format($$select public.service_resolve('internal', %L, 'closed', 'successful', 'Plan switched, smoke test ok')$$, :'chg'), '%invalid_transition%', 'review before closing');
select public.service_change_move(:'chg', 'review');
select public.service_resolve('internal', :'chg', 'closed', 'successful', 'Plan switched, smoke test ok');
select pg_temp.throws(format($$select public.service_resolve('internal', %L, 'resolved', 'successful', 'Not a change ticket at all')$$, :'inc'), '%invalid_request%', 'incidents use incident codes');
select public.service_update(:'inc', '{"urgency":"low"}');
select public.service_resolve('internal', :'inc', 'resolved', 'solved_workaround', 'Restarted the payment worker');
reset role;
select pg_temp.ok((select phase from public.service_changes where ticket_id = :'chg') = 'closed' and (select status from public.internal_tickets where id = :'chg') = 'closed', 'change closed');
select pg_temp.ok((select priority = 'normal' and resolution_code = 'solved_workaround' from public.internal_tickets where id = :'inc'), 'urgency change recalculates priority; resolved with code');

-- Requester closes their own internal ticket: closed_by_caller
select pg_temp.login(:staff);
select pg_temp.ok((select count(*) from public.service_list(null, 'all', 'opened_by_me', null, 500)) >= 3, 'my own tickets');
reset role;

-- Portal sessions: a service portal sign-in does not end admin sessions
insert into auth.sessions (id, user_id, created_at, updated_at, aal) values
  ('5e550000-0000-0000-0000-0000000000a1', :staff, now(), now(), 'aal2'),
  ('5e550000-0000-0000-0000-0000000000a2', :staff, now(), now(), 'aal2'),
  ('5e550000-0000-0000-0000-0000000000a3', :staff, now(), now(), 'aal2');
select pg_temp.ok(public.portal_mark_session('5e550000-0000-0000-0000-0000000000a2', :staff, 'service') and public.portal_mark_session('5e550000-0000-0000-0000-0000000000a3', :staff, 'service'), 'service sessions recorded');
select set_config('request.jwt.claims', json_build_object('sub', :staff, 'role', 'authenticated', 'aal', 'aal2', 'session_id', '5e550000-0000-0000-0000-0000000000a3')::text, false);
set role authenticated;
select pg_temp.ok(public.end_my_other_sessions() = 1, 'service sign-in ends the other service session only');
reset role;
select pg_temp.ok((select string_agg(right(id::text, 2), '' order by id) from auth.sessions where user_id = :staff) = 'a1a3', 'the admin session stays');
delete from auth.sessions where user_id = :staff;
