-- 0082: internal tickets — engineering queue, access (granted on approval), approval requests; who sees what.
\ir _helpers.sql
select pg_temp.ok((select count(*) from public.role_permissions rp join public.admin_roles r on r.id = rp.role_id
                   where rp.permission_key = 'internal_tickets.create' and r.key in ('staff', 'manager', 'super_admin', 'engineering')) = 4
                  and not exists (select 1 from public.role_permissions rp join public.admin_roles r on r.id = rp.role_id
                   where rp.permission_key = 'internal_tickets.create' and r.key in ('courier', 'partner')),
  'every admin-portal permission set can open tickets (not couriers / partner shops)');
insert into public.admin_roles (key, name) values ('cashier_test', 'Cashier test');
select pg_temp.ok(exists (select 1 from public.role_permissions rp join public.admin_roles r on r.id = rp.role_id where r.key = 'cashier_test' and rp.permission_key = 'internal_tickets.create'),
  'a new permission set can open tickets too');
update public.profiles set role_id = (select id from public.admin_roles where key = 'engineering') where id = :staff2;

-- staff: engineering ticket + access request
select pg_temp.login(:staff);
select public.staff_create_ticket('{"kind":"engineering","category":"bug","title":"Receipt upload fails","body":"Upload button spins forever on Safari","priority":"high"}') as eng \gset
select pg_temp.throws($$select public.staff_create_ticket('{"kind":"access","title":"Need payments","body":"I verify receipts on Saturdays","permission":"payments.view"}')$$,
  'not_their_manager', '0092: staff cannot ask for their own access');
reset role;
update public.profiles set manager_id = :manager where id = :staff;
select pg_temp.login(:manager);
select public.staff_create_ticket(jsonb_build_object('kind','access','title','Need payments','body','Verifies receipts on Saturdays','permission','payments.view','for',:staff)) as acc \gset
reset role;
select pg_temp.login(:staff);
select public.staff_create_ticket('{"kind":"approval","category":"purchase","title":"New printer toner","body":"2 cartridges, 4,000 ETB"}') as apr \gset
select pg_temp.throws($$select public.staff_create_ticket('{"kind":"access","title":"x","body":"y"}')$$, 'invalid_request', 'access request needs a valid title and permission');
select pg_temp.ok((select count(*) from public.internal_tickets) = 3, 'staff see their own three tickets');
reset role;
select pg_temp.ok((select count(*) from public.notifications_outbox where event_type = 'internal_ticket' and payload ->> 'step' = 'created') = 3
                  and private.telegram_group('internal_ticket') = 'security', 'each new ticket announced (security & admin group)');

-- engineering: sees the engineering queue only, works the ticket
select pg_temp.login(:staff2);
select pg_temp.ok((select count(*) from public.internal_tickets) = 1, 'engineering sees the engineering ticket, not access / approval requests');
select pg_temp.ok((select count(*) from public.internal_ticket_people() where id = :staff) = 1
                  and (select engineer from public.internal_ticket_people() where id = :staff2),
  'engineering sees the requester''s name and the engineers to assign to');
select public.admin_ticket_update(:'eng'::uuid, 'in_progress');
select public.staff_ticket_reply(:'eng'::uuid, 'Can you send the order number?');
select public.admin_ticket_update(:'eng'::uuid, 'waiting');
select pg_temp.throws(format($$select public.admin_decide_ticket(%L, true)$$, :'acc'), 'forbidden', 'engineering cannot approve access');
reset role;
select pg_temp.ok((select assignee_id = :staff2 and status = 'waiting' from public.internal_tickets where id = :'eng'::uuid), 'taken by engineering, waiting for the requester');
select pg_temp.login(:staff);
select pg_temp.ok((public.internal_ticket_counts() ->> 'my_new_replies')::int = 1, 'requester: 1 ticket with a new answer');
select public.staff_ticket_reply(:'eng'::uuid, 'ET-10055');
select pg_temp.ok((select status = 'open' from public.internal_tickets where id = :'eng'::uuid), 'the requester answered: back to the queue');
select pg_temp.throws($$select public.admin_ticket_update((select id from public.internal_tickets limit 1), 'closed')$$, 'forbidden', 'staff cannot change ticket status');
reset role;

-- Super Admin: approve access (granted at once), reject approval (reason required)
select pg_temp.login(:manager);
select pg_temp.throws(format($$select public.admin_decide_ticket(%L, true)$$, :'acc'), 'forbidden', 'managers cannot approve');
reset role;
select pg_temp.login(:super);
select pg_temp.ok((public.internal_ticket_counts() ->> 'approvals_pending')::int = 2, 'Super Admin: 2 approvals waiting');
select public.admin_decide_ticket(:'acc'::uuid, true, 'OK for Saturdays');
select pg_temp.throws(format($$select public.admin_decide_ticket(%L, false)$$, :'apr'), 'note_required', 'a rejection needs a reason');
select public.admin_decide_ticket(:'apr'::uuid, false, 'Buy next month');
select pg_temp.throws(format($$select public.admin_decide_ticket(%L, true)$$, :'acc'), 'invalid_transition', 'cannot decide twice');
reset role;
select pg_temp.ok(exists (select 1 from public.profile_permissions where profile_id = :staff and permission_key = 'payments.view'),
  'access approved: the permission is given to the person');
select pg_temp.ok((select status from public.internal_tickets where id = :'apr'::uuid) = 'rejected'
                  and (select count(*) from public.audit_logs where action in ('internal_ticket_approved', 'internal_ticket_rejected')) = 2,
  'approval rejected with a reason; both decisions in the Activity log');
select pg_temp.login(:staff);
select pg_temp.throws(format($$select public.staff_ticket_reply(%L, 'please')$$, :'apr'), 'invalid_transition', 'no replies after a decision');
reset role;
select pg_temp.login(:staff);
select pg_temp.ok((select count(*) from public.internal_ticket_people() where id = :staff2) = 1, 'requester sees the engineer who answered');
select pg_temp.ok((select count(*) from public.internal_ticket_people() where id = :outsider) = 0, 'requester does not get unrelated names');
reset role;
select pg_temp.login(:outsider);
select pg_temp.throws($$select public.staff_create_ticket('{"kind":"engineering","category":"bug","title":"abc","body":"defg"}')$$, 'forbidden', 'non-staff cannot open tickets');
reset role;
rollback;
