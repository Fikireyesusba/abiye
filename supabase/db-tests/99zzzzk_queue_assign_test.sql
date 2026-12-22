-- 0116: queue members, availability (0166: automatic while on duty), longest-idle assignment, waiting tickets, moves between levels.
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
select pg_temp.ok(pg_temp.owner(:'t1') is null and pg_temp.owner(:'t2') is null, 'nobody available: tickets wait unassigned in L1');

-- an agent becomes available: waiting tickets are given out (oldest first); also puts them on duty
select pg_temp.login(:a2);
select (public.staff_set_ticket_available(true) ->> 'assigned')::int as got \gset
select pg_temp.ok((public.my_ticket_queue() ->> 'available')::boolean and (public.my_ticket_queue() ->> 'on_duty')::boolean
                  and (public.my_ticket_queue() ->> 'my_open')::int = 2, 'available: on duty and has the waiting tickets');
reset role;
select pg_temp.ok(:got = 2 and pg_temp.owner(:'t1') = :a2 and pg_temp.owner(:'t2') = :a2, 'becoming available picks up the waiting tickets');

-- two agents available: each new ticket goes to the one idle the longest
select pg_temp.login(:a3);
select public.staff_set_ticket_available(true);
reset role;
select pg_temp.ticket('Third question') as t3 \gset
select pg_temp.ok(pg_temp.owner(:'t3') = :a3, 'new ticket → the agent idle longest (Agent Three had none yet)');
select pg_temp.ticket('Fourth question') as t4 \gset
select pg_temp.ok(pg_temp.owner(:'t4') = :a2, 'next ticket → Agent Two (idle since their last ticket, longer than Agent Three)');
select pg_temp.ticket('Fifth question') as t5 \gset
select pg_temp.ok(pg_temp.owner(:'t5') = :a3, 'rotation continues by idle time');
-- Agent One is on duty but not available → never picked
select pg_temp.ok((select count(*) from public.support_tickets where assigned_to = :a1) = 0, 'on duty but not available: no tickets');

-- courier and shop tickets go the same way
update public.profiles set role_id = (select id from public.admin_roles where key = 'courier') where id = :staff2;
select pg_temp.login(:staff2);
select public.partner_ticket_create('earnings', 'Next payment', 'When is my next payment please?', null, null);
reset role;
select pg_temp.ok((select assigned_to from public.support_tickets where source = 'courier' and user_id = :staff2) = :a2, 'courier ticket → longest idle L1 agent');

-- moved to L2: waits until an L2 member is available, then given to them
select pg_temp.login(:a3);
select public.admin_ticket_move(:'t3', 2, 'Needs an engineering fix');
reset role;
select pg_temp.ok(pg_temp.owner(:'t3') is null and (select level from public.support_tickets where id = :'t3') = 2, 'moved to L2: no L2 member available, waits in L2');
select pg_temp.login(:super);
select public.admin_queue_member_set(:eng, 2, true);
reset role;
select pg_temp.ok(pg_temp.owner(:'t3') is null, 'member but not available: still waits');
select pg_temp.login(:eng);
select public.staff_set_ticket_available(true);
reset role;
select pg_temp.ok(pg_temp.owner(:'t3') = :eng, 'L2 engineer becomes available → gets the L2 ticket');
select pg_temp.ticket('Sixth question') as t6 \gset
select pg_temp.ok(pg_temp.owner(:'t6') in (:a2, :a3), 'L1 tickets never go to L2 members');

-- sent back to the queue (unassigned) → another agent, never the one who let it go
select pg_temp.login(:a2);
select public.admin_update_ticket(:'t4', null, null, true);
reset role;
select pg_temp.ok(pg_temp.owner(:'t4') = :a3, 'unassigned ticket goes to the next available agent, not back to the same person');

-- off duty → not available; their next tickets go to others
select pg_temp.login(:a3);
select public.staff_set_duty(false);
select pg_temp.ok(not (public.my_ticket_queue() ->> 'available')::boolean, 'off duty → not available for tickets');
reset role;
select pg_temp.ticket('Seventh question') as t7 \gset
select pg_temp.ok(pg_temp.owner(:'t7') = :a2, 'only available agents get tickets');

-- 3 hours without activity → off duty → not available
update public.profiles set last_active_at = now() - interval '4 hours', on_duty_since = now() - interval '4 hours' where id = :a2;
select private.expire_idle_duty();
select pg_temp.ok(not (select available from private.ticket_agents where profile_id = :a2), 'idle 3 hours: off duty and not available');
select pg_temp.ticket('Eighth question') as t8 \gset
select pg_temp.ok(pg_temp.owner(:'t8') is null, 'nobody available in L1 again: ticket waits');

-- available again but the L1 permission is taken away → not picked
select pg_temp.login(:a3);
select public.staff_set_ticket_available(true);
reset role;
select pg_temp.ok(pg_temp.owner(:'t8') = :a3, 'waiting ticket given out when an agent is available again');
delete from public.profile_permissions where profile_id = :a3 and permission_key = 'queue.level_one';
select pg_temp.ticket('Ninth question') as t9 \gset
select pg_temp.ok(pg_temp.owner(:'t9') is null, 'an agent who lost the queue permission gets no tickets');

-- removed from the last queue → not available
select pg_temp.login(:super);
select public.admin_queue_member_set(:a3, 1, false);
reset role;
select pg_temp.ok(not (select available from private.ticket_agents where profile_id = :a3), 'removed from every queue: not available');

-- 0117: sound alert data — the newest ticket given to me (not ones I took myself)
select pg_temp.login(:super);
select public.admin_queue_member_set(:a1, 1, true);
reset role;
select pg_temp.login(:a1);
select public.staff_set_ticket_available(true);
select pg_temp.ok(public.my_ticket_queue() -> 'latest' = 'null'::jsonb, 'tickets you pick up yourself (going available) do not ring');
reset role;
select pg_temp.ticket('Tenth question') as t10 \gset
select pg_temp.ok((select assigned_at is not null and assigned_by is distinct from assigned_to from public.support_tickets where id = :'t10'), 'automatic assignment records when and by whom');
select pg_temp.login(:a1);
select pg_temp.ok(public.my_ticket_queue() -> 'latest' ->> 'id' = :'t10', 'my_ticket_queue: latest = the ticket just given to me');
reset role;
select pg_temp.login(:super);
select public.admin_update_ticket(:'t10', null, :a2, false);
reset role;
select pg_temp.ok((select assigned_to = :a2 and assigned_by = :super from public.support_tickets where id = :'t10'), 'manual assignment by a colleague is recorded (rings for the new owner)');
select pg_temp.ok((select count(*) from public.audit_logs where action in ('queue_member_added', 'queue_member_removed', 'ticket_available_on', 'ticket_available_off', 'ticket_auto_assigned')) >= 10,
  'membership, availability and assignments in the Activity log');
select pg_temp.login(:super);
select pg_temp.ok((select count(*) from public.admin_ticket_queue(1, 'mine')) = 0 and (select count(*) from public.admin_ticket_queue(1, 'waiting')) = 0,
  'queue views: mine / waiting');
reset role;
set role anon;
select pg_temp.throws($$select public.staff_set_ticket_available(true)$$, '%permission denied%', 'visitors cannot');
reset role;
select pg_temp.ok(not has_table_privilege('authenticated', 'private.ticket_queue_members', 'select')
                  and not has_table_privilege('authenticated', 'private.ticket_agents', 'select'), 'queue tables are private');
rollback;
