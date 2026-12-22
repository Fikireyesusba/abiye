-- 0168: resolved tickets close automatically 24 hours after they were resolved (then they leave the apps).
\ir _helpers.sql

select pg_temp.login(:customer);
select (public.customer_create_ticket('app', '', '', 'Resolved ticket closes after a day') ->> 'ticket_id') as old \gset
select (public.customer_create_ticket('app', '', '', 'Resolved only an hour ago') ->> 'ticket_id') as fresh \gset
reset role;
update public.support_tickets set status = 'resolved', resolved_at = now() - interval '25 hours' where id = :'old';
update public.support_tickets set status = 'resolved', resolved_at = now() - interval '1 hour' where id = :'fresh';

select public.close_stale_tickets();
select pg_temp.ok((select status = 'closed' and closed_at is not null from public.support_tickets where id = :'old'), 'resolved over 24 h ago → closed');
select pg_temp.ok((select status = 'resolved' from public.support_tickets where id = :'fresh'), 'resolved an hour ago stays resolved');
select pg_temp.ok(exists (select 1 from public.audit_logs where action = 'ticket_auto_closed' and entity_id = :'old'), 'auto-close is logged');

-- closed: gone from the customer's app, but the 24-hour rating window still applies
select pg_temp.login(:customer);
select pg_temp.ok(not exists (select 1 from public.support_tickets where id = :'old'), 'closed ticket no longer visible to the customer');
select pg_temp.ok((public.customer_ticket_to_rate() ->> 'id')::uuid in (:'old', :'fresh'), 'the customer can still rate it');
reset role;
rollback;
