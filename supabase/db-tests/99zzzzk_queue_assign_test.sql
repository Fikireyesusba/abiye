-- 0116: queue members, availability (0166: automatic while on duty); 0182: no automatic assignment, every queue readable, only members change tickets.
\ir _helpers.sql
update public.profiles set on_duty = false;
-- three L1 agents (support.manage), one engineer (L2), and a staff member without ticket access
insert into auth.users (id, email) values
  ('77777777-0000-0000-0000-0000000000a1', 'agent1@test.local'), ('77777777-0000-0000-0000-0000000000a2', 'agent2@test.local'),
  ('77777777-0000-0000-0000-0000000000a3', 'agent3@test.local'), ('77777777-0000-0000-0000-0000000000e1', 'eng@test.local'),
  ('77777777-0000-0000-0000-0000000000f1', 'noaccess@test.local');
insert into public.profiles (id, full_name, role_id) select x.id, x.n, (select id from public.admin_roles where key = x.r)
  from (values ('77777777-0000-0000-0000-0000000000a1'::uuid, 'Agent One', 'staff'), ('77777777-0000-0000-0000-0000000000a2'::uuid, 'Agent Two', 'staff'),
               ('77777777-0000-0000-0000-0000000000a3'::uuid, 'Agent Three', 'staff'), ('77777777-0000-0000-0000-0000000000e1'::uuid, 'Eng One', 'engineering'),
               ('77777777-0000-0000-0000-0000000000f1'::uuid, 'No Access', 'staff')) x(id, n, r);
insert into public.profile_permissions (profile_id, permission_key) values
  ('77777777-0000-0000-0000-0000000000a1', 'support.manage'), ('77777777-0000-0000-0000-0000000000a2', 'support.manage'),
  ('77777777-0000-0000-0000-0000000000a3', 'queue.level_one');
delete from public.profile_permissions where profile_id = '77777777-0000-0000-0000-0000000000f1';
delete from public.role_permissions where role_id = (select id from public.admin_roles where key = 'staff') and permission_key in ('support.manage', 'queue.level_one');
\set a1 '''77777777-0000-0000-0000-0000000000a1'''
\set a2 '''77777777-0000-0000-0000-0000000000a2'''
\set a3 '''77777777-0000-0000-0000-0000000000a3'''
\set eng '''77777777-0000-0000-0000-0000000000e1'''
\set noaccess '''77777777-0000-0000-0000-0000000000f1'''

create or replace function pg_temp.ticket(p_subject text) returns uuid language plpgsql as $f$
declare v uuid;
begin
  -- customers may have 5 open tickets: earlier test tickets are handed to the second test customer
  update public.support_tickets set user_id = 'cccccccc-0000-0000-0000-000000000002', created_at = now() - interval '2 days'
   where user_id = 'cccccccc-0000-0000-0000-000000000001';
  perform pg_temp.login('cccccccc-0000-0000-0000-000000000001');
  v := (public.customer_create_ticket('other', null, p_subject, 'Please help me with this question') ->> 'ticket_id')::uuid;
  reset role;
  return v;
end $f$;
create or replace function pg_temp.owner(p uuid) returns uuid language sql as $f$ select assigned_to from public.support_tickets where id = p $f$;

-- not in a queue: cannot become available
select pg_temp.login(:a1);
select pg_temp.throws($$select public.staff_set_ticket_available(true)$$, 'queue_not_member', 'not in a queue: cannot set available for tickets');
select pg_temp.ok((public.my_ticket_queue() -> 'levels') = '[]'::jsonb, 'my_ticket_queue: no levels yet');
select pg_temp.throws($$select public.admin_queue_member_set('77777777-0000-0000-0000-0000000000a2', 1, true)$$, 'forbidden', 'agents cannot manage queue members');
reset role;

-- Super Admin adds members (only to levels they can work)
select pg_temp.login(:super);
select public.admin_queue_member_set(:a1, 1, true);
select public.admin_queue_member_set(:a2, 1, true);
select public.admin_queue_member_set(:a3, 1, true);
select pg_temp.throws($$select public.admin_queue_member_set('77777777-0000-0000-0000-0000000000f1', 1, true)$$, 'queue_no_access', 'cannot add someone without ticket access');
select pg_temp.throws($$select public.admin_queue_member_set('77777777-0000-0000-0000-0000000000a1', 2, true)$$, 'queue_no_access', 'L1 agent cannot be added to L2 without the L2 permission');
select pg_temp.throws($$select public.admin_queue_member_set(:customer, 1, true)$$, '%', 'customers cannot be queue members');
select pg_temp.ok((select levels from public.admin_queue_members() where profile_id = :a1) = '{1}'::smallint[]
                  and (select allowed from public.admin_queue_members() where profile_id = :eng) = '{2}'::smallint[], 'members list shows levels and allowed levels');
reset role;

-- 0166: on duty (status Available) = available for tickets automatically; Break / off duty = not
select pg_temp.login(:a1);
select public.staff_set_duty(true);
select pg_temp.ok((public.my_ticket_queue() ->> 'available')::boolean, 'on duty: available for tickets without a switch');
select public.staff_set_work_status('break');
select pg_temp.ok(not (public.my_ticket_queue() ->> 'available')::boolean, 'on a break: not available for tickets');
select public.staff_set_work_status('available');
select pg_temp.ok((public.my_ticket_queue() ->> 'available')::boolean, 'back from the break: available again');
select public.staff_set_duty(false);
select pg_temp.ok(not (public.my_ticket_queue() ->> 'available')::boolean, 'off duty: not available');
reset role;
-- added to a queue while already working: available at once
insert into auth.users (id, email) values ('77777777-0000-0000-0000-0000000000a9', 'agent9@test.local');
insert into public.profiles (id, full_name, role_id, on_duty, on_duty_since) values ('77777777-0000-0000-0000-0000000000a9', 'Agent Nine', (select id from public.admin_roles where key = 'staff'), true, now());
insert into public.profile_permissions (profile_id, permission_key) values ('77777777-0000-0000-0000-0000000000a9', 'support.manage');
select pg_temp.login(:super);
select public.admin_queue_member_set('77777777-0000-0000-0000-0000000000a9', 1, true);
reset role;
select pg_temp.ok((select available from private.ticket_agents where profile_id = '77777777-0000-0000-0000-0000000000a9'), 'added to a queue while on duty: available at once');
update public.profiles set on_duty = false where id = '77777777-0000-0000-0000-0000000000a9';
select pg_temp.ok(not (select available from private.ticket_agents where profile_id = '77777777-0000-0000-0000-0000000000a9'), 'their shift ends: not available');
select pg_temp.ticket('First question') as t1 \gset
select pg_temp.ticket('Second question') as t2 \gset
select pg_temp.ok(pg_temp.owner(:'t1') is null and pg_temp.owner(:'t2') is null, 'new tickets wait unassigned in L1');

-- 0182: nothing is handed out automatically, not even to an available agent
select pg_temp.login(:a2);
select public.staff_set_ticket_available(true);
reset role;
select pg_temp.ticket('Third question') as t3 \gset
select pg_temp.ok(pg_temp.owner(:'t1') is null and pg_temp.owner(:'t3') is null, 'an available agent gets nothing automatically: tickets stay in the queue');
update public.support_tickets set assigned_to = null where id = :'t3';
update public.support_tickets set level = 2 where id = :'t3';
update public.support_tickets set level = 1 where id = :'t3';
select pg_temp.ok(pg_temp.owner(:'t3') is null, 'moving between queues assigns nobody');

-- a member takes a ticket; only members of the queue can be given one
select pg_temp.login(:a2);
select public.admin_update_ticket(:'t1', null, :a2, false);
reset role;
select pg_temp.ok(pg_temp.owner(:'t1') = :a2, 'a queue member takes a ticket');
select pg_temp.login(:a2);
select pg_temp.throws(format($$select public.admin_update_ticket(%L, null, %L, false)$$, :'t2', :eng), '%invalid_assignee%', 'an L1 ticket cannot go to someone outside L1');
select pg_temp.ok(not exists (select 1 from jsonb_array_elements(public.admin_ticket(:'t2') -> 'staff') x where x ->> 'id' = :eng), 'Assigned to offers only members of the queue');
reset role;

-- escalated: the old queue still reads the ticket but no longer changes it
select pg_temp.login(:a2);
select public.admin_ticket_move(:'t1', 2, 'Needs an engineering fix');
select pg_temp.ok((select count(*) from public.admin_ticket_queue(2)) >= 1, 'moved to L2: L1 can still see the L2 queue');
select pg_temp.ok(not (public.admin_ticket(:'t1') ->> 'can_write')::boolean, 'after the move L1 reads it only');
select pg_temp.throws(format($$select public.admin_update_ticket(%L, null, null, false, 'still mine?')$$, :'t1'), 'forbidden', 'L1 cannot answer it any more');
reset role;

-- the queue's permission without membership: read only; after joining: can work it
select pg_temp.login(:eng);
select pg_temp.ok(not (public.admin_ticket(:'t1') ->> 'can_write')::boolean and (select count(*) from public.admin_ticket_queue(1)) >= 1,
  'L2 permission but not a member: reads every queue, changes nothing');
select pg_temp.throws(format($$select public.admin_ticket_move(%L, 1, 'back')$$, :'t1'), 'forbidden', 'not a member: cannot move it');
reset role;
select pg_temp.login(:super);
select public.admin_queue_member_set(:eng, 2, true);
reset role;
select pg_temp.login(:eng);
select public.admin_update_ticket(:'t1', 'in_progress', :eng, false);
select pg_temp.ok((public.admin_ticket(:'t1') ->> 'can_write')::boolean, 'L2 member works the ticket');
reset role;
select pg_temp.ok(pg_temp.owner(:'t1') = :eng, 'L2 member takes it');

-- staff without any ticket permission see no queue
select pg_temp.login(:noaccess);
select pg_temp.throws($$select public.admin_ticket_queue(1)$$, 'forbidden', 'no ticket permission: no queue');
reset role;
select pg_temp.ok((select count(*) from public.audit_logs where action in ('queue_member_added', 'queue_member_removed')) >= 4, 'membership changes in the Activity log');
set role anon;
select pg_temp.throws($$select public.staff_set_ticket_available(true)$$, '%permission denied%', 'visitors cannot');
reset role;
select pg_temp.ok(not has_table_privilege('authenticated', 'private.ticket_queue_members', 'select')
                  and not has_table_privilege('authenticated', 'private.ticket_agents', 'select'), 'queue tables are private');
rollback;
