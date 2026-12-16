-- 0119: priority P1–P4 (impact + topic rules, staff override, internal tickets), red icon for customers,
-- couriers delete notifications, escalation template.
\ir _helpers.sql
update public.profiles set role_id = (select id from public.admin_roles where key = 'courier') where id = :staff2;

-- defaults from the rules
select pg_temp.ok(private.ticket_priority('support', 'app', 'critical') = 1 and private.ticket_priority('support', 'app', 'high') = 2
                  and private.ticket_priority('support', 'app', 'other') = 3 and private.ticket_priority('support', 'app', 'info') = 4,
  'critical P1, high P2, something else P3, a question P4');
select pg_temp.ok(private.ticket_priority('support', 'payment', 'other') = 2 and private.ticket_priority('support', 'earnings', 'other') = 2
                  and private.ticket_priority('support', 'payment', 'info') = 4, 'money topics: "something else" is P2');
select pg_temp.ok(private.ticket_priority('support', 'unknown_topic', 'critical') = 1, 'a topic without a rule falls back to the impact');

-- customer ticket: P3 by default, the customer says it is critical → P1
select pg_temp.login(:customer);
select (public.customer_create_ticket('app', '', '', 'I cannot sign in to the app at all') ->> 'ticket_id') as t1 \gset
select pg_temp.ok((select priority = 3 and impact = 'other' from public.support_tickets where id = :'t1'), 'new ticket starts as P3');
select pg_temp.ok(public.ticket_set_impact(:'t1', 'critical') = 1, 'cannot access → P1');
select pg_temp.throws(format($$select public.ticket_set_impact(%L, 'worst')$$, :'t1'), 'invalid_request', 'impact must be one of the four');
reset role;
select pg_temp.login(:customer2);
select pg_temp.throws(format($$select public.ticket_set_impact(%L, 'info')$$, :'t1'), 'not_found', 'only the requester sets the impact');
reset role;

-- staff change it; the requester cannot change it back afterwards
select pg_temp.login(:customer);
select pg_temp.throws(format($$select public.admin_ticket_set_priority(%L, 4)$$, :'t1'), 'forbidden', 'customers cannot set the priority');
reset role;
select pg_temp.login(:super);
select pg_temp.throws(format($$select public.admin_ticket_set_priority(%L, 5)$$, :'t1'), 'invalid_request', 'priority is 1–4');
select public.admin_ticket_set_priority(:'t1', 2);
reset role;
select pg_temp.ok((select priority = 2 and priority_set_by = :super from public.support_tickets where id = :'t1')
                  and exists (select 1 from public.audit_logs where action = 'ticket_priority_changed' and entity_id = :'t1')
                  and exists (select 1 from public.support_ticket_messages where ticket_id = :'t1' and internal and body = 'Priority changed: P1 → P2'),
  'staff changed it to P2: audited, internal note in the ticket');
select pg_temp.login(:customer);
select pg_temp.ok(public.ticket_set_impact(:'t1', 'info') = 2, 'after staff set it, the requester cannot change it');
reset role;

-- partner ticket: bank change is high (P2)
select pg_temp.login(:staff2);
select (public.partner_ticket_create('bank', 'New bank account', 'Please change my account', 'bank_change',
        '{"bank_name":"Dashen Bank","account_holder":"Test Courier","account_number":"1234 5678 9012"}') ->> 'ticket_id') as t2 \gset
reset role;
select pg_temp.ok((select impact = 'high' and priority = 2 from public.support_tickets where id = :'t2'), 'bank change request → high → P2');

-- queue order: priority first
select pg_temp.login(:super);
select pg_temp.ok((select array_agg(priority order by ord) from (select priority, row_number() over () as ord from public.admin_ticket_queue(1, 'active')) q)
                    = (select array_agg(priority order by priority) from public.admin_ticket_queue(1, 'active')),
  'the queue lists P1 / P2 before P3 / P4');

-- rules: list and change (queue.manage)
select pg_temp.ok((select count(*) from public.admin_priority_rules() where scope = 'support') = 44, 'rules: 11 support topics × 4 (printing removed in 0130)');
select public.admin_set_priority_rule('support', 'delivery', 'other', 2);
select pg_temp.throws($$select public.admin_set_priority_rule('support', 'nope', 'other', 2)$$, 'not_found', 'unknown rule');
reset role;
select pg_temp.ok(private.ticket_priority('support', 'delivery', 'other') = 2
                  and exists (select 1 from public.audit_logs where action = 'priority_rule_changed'), 'rule changed and audited');
select pg_temp.login(:staff);
select pg_temp.throws($$select * from public.admin_priority_rules()$$, 'forbidden', 'rules need queue.manage');
reset role;
select pg_temp.ok(not has_table_privilege('authenticated', 'private.ticket_priority_rules', 'select'), 'rules table is private');

-- internal tickets: the chosen urgency goes through the rules, shown as P1–P4
select pg_temp.login(:super);
select public.staff_create_ticket('{"kind":"engineering","category":"bug","title":"Checkout down","body":"Nobody can pay","priority":"urgent"}') as i1 \gset
select public.staff_create_ticket('{"kind":"engineering","category":"feature","title":"Dark mode","body":"Nice to have","priority":"low"}') as i2 \gset
reset role;
select pg_temp.ok((select impact = 'critical' and priority = 'urgent' from public.internal_tickets where id = :'i1')
                  and (select impact = 'info' and priority = 'low' from public.internal_tickets where id = :'i2'), 'internal: urgent = P1, low = P4');
update private.ticket_priority_rules set priority = 3 where scope = 'internal' and category = 'feature' and impact = 'info';
select pg_temp.login(:super);
select public.staff_create_ticket('{"kind":"engineering","category":"feature","title":"Dark mode 2","body":"Nice to have","priority":"low"}') as i3 \gset
select public.admin_internal_ticket_set_priority(:'i2', 2);
reset role;
select pg_temp.ok((select priority from public.internal_tickets where id = :'i3') = 'normal', 'internal: the rule for the topic applies (P3)');
select pg_temp.ok((select priority = 'high' from public.internal_tickets where id = :'i2')
                  and exists (select 1 from public.audit_logs where action = 'internal_ticket_priority_changed'), 'internal: priority changed by Super Admin');
select pg_temp.login(:staff);
select pg_temp.throws(format($$select public.admin_internal_ticket_set_priority(%L, 1)$$, :'i1'), 'not_found', 'others cannot change it');
reset role;

-- escalation template
select pg_temp.ok((select labels ? 'Troubleshooting already done' and labels ? 'What is expected from Engineering (why escalate)'
                     from public.internal_ticket_templates where kind = 'engineering' and name = 'Escalation from support'),
  'escalation template for Engineering');

-- red icon for customers (no email)
select pg_temp.login(:super);
select public.admin_update_ticket(:'t1', null, null, false, 'Try resetting your password from the sign-in page.');
reset role;
select pg_temp.ok((select status = 'waiting_customer' and waiting_since is not null from public.support_tickets where id = :'t1')
                  and not exists (select 1 from public.notifications_outbox where event_type = 'customer_ticket_update'), 'answer: waiting, no email');
select pg_temp.login(:customer);
select pg_temp.ok((public.customer_ticket_unread() ->> 'total')::int = 1 and (public.customer_ticket_unread() -> 'tickets' ->> :'t1')::int = 1,
  'customer: 1 unread answer (red icon)');
select public.customer_ticket_seen(:'t1');
select pg_temp.ok((public.customer_ticket_unread() ->> 'total')::int = 0, 'opening the ticket clears it');
select public.customer_reply_ticket(:'t1', 'Still cannot sign in');
reset role;
select pg_temp.ok((select status = 'open' and waiting_since is null and reminders_sent = 0 from public.support_tickets where id = :'t1'),
  'the customer answered: no longer waiting');
select pg_temp.login(:customer2);
select public.customer_ticket_seen(:'t1');
select pg_temp.ok((public.customer_ticket_unread() ->> 'total')::int = 0, 'others: nothing');
reset role;
select pg_temp.ok(not exists (select 1 from private.ticket_reads where profile_id = :customer2), 'others cannot mark someone else''s ticket');

-- a new staff answer while waiting restarts the 72 h clock
select pg_temp.login(:super);
select public.admin_update_ticket(:'t1', null, null, false, 'Which phone do you use?');
reset role;
update public.support_tickets set waiting_since = now() - interval '30 hours', reminders_sent = 1 where id = :'t1';
select pg_temp.login(:super);
select public.admin_update_ticket(:'t1', null, null, false, 'Any news?');
select public.admin_update_ticket(:'t1', null, null, false, 'internal note', true);
reset role;
select pg_temp.ok((select waiting_since = now() and reminders_sent = 0 from public.support_tickets where id = :'t1'), 'a new answer restarts the clock');

-- couriers delete notifications
insert into public.courier_notifications (courier_id, kind, title) values (:staff2, 'payout', 'Paid'), (:staff2, 'payout', 'Paid 2'), (:staff, 'payout', 'Other');
select pg_temp.login(:staff2);
select public.courier_delete_notification((select id from public.courier_notifications where title = 'Paid'));
select public.courier_delete_notification((select min(id) from public.courier_notifications where title = 'Other'));
reset role;
select pg_temp.ok((select count(*) from public.courier_notifications where courier_id = :staff2) = 1
                  and exists (select 1 from public.courier_notifications where title = 'Other'), 'courier deletes one of their own (not others'')');
select pg_temp.login(:staff2);
select pg_temp.ok(public.courier_clear_notifications() = 1, 'clear all');
reset role;
select pg_temp.ok((select count(*) from public.courier_notifications where courier_id = :staff2) = 0
                  and (select count(*) from public.courier_notifications where courier_id = :staff) = 1, 'only their own are cleared');
select pg_temp.ok(not has_function_privilege('anon', 'public.courier_clear_notifications()', 'execute'), 'anon cannot clear');

-- staff activity runs reminders at most every 10 minutes
delete from private.job_marks;
select pg_temp.login(:super);
select public.staff_heartbeat();
reset role;
select pg_temp.ok(exists (select 1 from private.job_marks where name = 'close_stale_tickets'), 'staff activity runs the reminders');
rollback;
