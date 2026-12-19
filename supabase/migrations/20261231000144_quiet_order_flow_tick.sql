-- 0144: the order-flow timer (0139) stores its "last run" clock (last_tick_at) in website_settings. That save was logged as
-- an admin change and sent to the Security Telegram group — every minute since 0143 runs the timer every minute.
-- Clocks moving on their own (last_scan_at, last_tick_at) are not admin actions: not logged, not sent.

create or replace function private.audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id text;
  v_old jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_new jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
begin
  if tg_op = 'UPDATE' then
    -- Nothing changed (only the update time), or only a timer's own "last run" clock: not an admin action.
    if (v_new - 'updated_at' - 'updated_by') = (v_old - 'updated_at' - 'updated_by') then return new; end if;
    if tg_table_name = 'website_settings'
       and jsonb_set(v_new - 'updated_at' - 'updated_by', '{value}', (v_new -> 'value') - 'last_scan_at' - 'last_tick_at')
         = jsonb_set(v_old - 'updated_at' - 'updated_by', '{value}', (v_old -> 'value') - 'last_scan_at' - 'last_tick_at') then
      return new;
    end if;
    -- 0099: only the "last active" clock of a staff member moved.
    if tg_table_name = 'profiles'
       and (v_new - 'updated_at' - 'updated_by' - 'last_active_at') = (v_old - 'updated_at' - 'updated_by' - 'last_active_at') then
      return new;
    end if;
  end if;
  v_id := coalesce(coalesce(v_new, v_old) ->> 'id', coalesce(v_new, v_old) ->> 'key');
  perform private.audit(lower(tg_op), tg_table_name, v_id, v_old, v_new);
  return coalesce(new, old);
end;
$$;

-- Messages of this kind still waiting to be sent are dropped (they were never admin actions).
delete from public.notifications_outbox
 where event_type = 'admin_action' and status = 'pending'
   and payload ->> 'entity_type' = 'website_settings' and payload ->> 'entity_id' in ('order_flow', 'delivery_monitor');
