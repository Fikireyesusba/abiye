-- 0194: Grafana / New Relic also watch what was added since the monitoring was built (totals and IDs only, no names):
--   * ID checks (selfie + document) waiting for review — alert when one waits more than a day.
--   * Email: app accounts that have not verified their email yet; emails verified today.
--   * Activation: accounts created by an admin and never opened — alert after 7 days (send the email again).
--   * Account deletion: accounts deleted by their holder today / this month.
--   * Service portal: open tickets past their resolution target (SLA) — alert.
--   * HR portal: leave requests waiting for HR — alert after 2 days.
-- Grafana's link and the heartbeat both use private.metrics_full(). Re-runnable.

create or replace function private.metrics_more()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with t as (
    select date_trunc('day', now() at time zone 'Europe/Warsaw') at time zone 'Europe/Warsaw' as day,
           date_trunc('month', now() at time zone 'Europe/Warsaw') at time zone 'Europe/Warsaw' as month
  ),
  app_users as (   -- customers, couriers and shop users still in use (not staff, not deleted)
    select u.id from (
      select c.id from public.customer_accounts c where c.deactivated_at is null
      union
      select p.id from public.profiles p where p.is_active and p.removed_at is null
    ) u where private.app_user_kind(u.id) is not null
  ),
  sla as (
    select s.ticket_number as ref, s.created_at from public.support_tickets s
     where s.status not in ('resolved', 'closed') and now() > private.service_due(s.priority, s.created_at)
    union all
    select i.number, i.created_at from public.internal_tickets i
     where i.status not in ('resolved', 'closed', 'approved', 'rejected') and i.record_type is distinct from 'change'
       and now() > private.service_due(private.service_priority_num(i.priority), i.created_at)
  ),
  never_opened as (
    select u.id, u.invited_at from auth.users u
     where u.invited_at is not null and u.last_sign_in_at is null and u.banned_until is null
       and u.email not like '%@deleted.abiye.invalid'
  )
  select jsonb_build_object(
    'identity_checks_pending', (select count(distinct user_id) from public.identity_checks where status = 'pending'),
    'email_unverified', (select count(*) from app_users a where not private.email_verified(a.id)),
    'emails_verified_today', (select count(*) from public.email_verifications where verified_at >= (select day from t)),
    'activations_pending', (select count(*) from never_opened),
    'accounts_deleted_today', (select count(*) from public.audit_logs where action = 'account_self_deleted' and created_at >= (select day from t)),
    'accounts_deleted_month', (select count(*) from public.audit_logs where action = 'account_self_deleted' and created_at >= (select month from t)),
    'service_sla_breached', (select count(*) from sla),
    'leave_pending_hr', (select count(*) from public.hr_leave_requests where status = 'pending_hr'),
    'alert_ids', jsonb_build_object(
      'identity_waiting_1d', (select coalesce(jsonb_agg(x.m order by x.at), '[]'::jsonb) from (
          select private.member_of(user_id) as m, min(submitted_at) as at from public.identity_checks
           where status = 'pending' and submitted_at < now() - interval '1 day' group by user_id) x where x.m is not null),
      'activation_waiting_7d', (select coalesce(jsonb_agg(x.m order by x.invited_at), '[]'::jsonb) from (
          select private.member_of(n.id) as m, n.invited_at from never_opened n where n.invited_at < now() - interval '7 days') x
          where x.m is not null),
      'service_sla_breached', (select coalesce(jsonb_agg(ref order by created_at), '[]'::jsonb) from sla),
      'leave_waiting_hr_2d', (select coalesce(jsonb_agg(x.m order by x.at), '[]'::jsonb) from (
          select private.member_of(profile_id) as m, coalesce(manager_at, created_at) as at from public.hr_leave_requests
           where status = 'pending_hr' and coalesce(manager_at, created_at) < now() - interval '2 days') x where x.m is not null)))
$$;
revoke all on function private.metrics_more() from public, anon, authenticated;

-- Everything the monitoring reads: the snapshot, the new numbers (their alert IDs joined to the others) and the alert details.
create or replace function private.metrics_full()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s jsonb := public.metrics_snapshot();
  m jsonb := private.metrics_more();
begin
  return s || (m - 'alert_ids')
           || jsonb_build_object('alert_ids', coalesce(s -> 'alert_ids', '{}'::jsonb) || coalesce(m -> 'alert_ids', '{}'::jsonb),
                                 'alert_details', private.alert_details());
end;
$$;
revoke all on function private.metrics_full() from public, anon, authenticated;

create or replace function public.monitoring_heartbeat(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.monitoring_token_ok(p_token) then perform private.app_error('forbidden'); end if;
  update private.monitoring set last_heartbeat_at = now()
   where id and (last_heartbeat_at is null or last_heartbeat_at < now() - interval '2 minutes');
  begin
    perform public.order_flow_tick();
    perform public.delivery_monitor_tick();
  exception when others then null;  -- the numbers still go out
  end;
  return private.metrics_full();
end;
$$;
revoke all on function public.monitoring_heartbeat(text) from public;
grant execute on function public.monitoring_heartbeat(text) to anon, authenticated, service_role;

create or replace function public.metrics_snapshot_for(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_token is null or char_length(p_token) not between 32 and 200
     or not exists (select 1 from private.monitoring m
                     where m.metrics_token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')) then
    perform private.app_error('forbidden');
  end if;
  update private.monitoring set metrics_read_at = now()
   where id and (metrics_read_at is null or metrics_read_at < now() - interval '5 minutes');
  return private.metrics_full();
end;
$$;
revoke all on function public.metrics_snapshot_for(text) from public;
grant execute on function public.metrics_snapshot_for(text) to anon, authenticated, service_role;

-- CHECK: should return true
-- select (private.metrics_full() ? 'service_sla_breached') and (private.metrics_full() -> 'alert_ids' ? 'identity_waiting_1d') and (private.metrics_full() -> 'alert_ids' ? 'payments_waiting_1h');
