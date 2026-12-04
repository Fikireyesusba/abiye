-- =============================================================================
-- 0088 NO ACTIVITY-LOG ENTRY FOR THE DELIVERY MONITOR'S CLOCK
--   The delivery monitor writes "last checked at" into Website settings every 5 minutes (while staff use the admin
--   or the courier / Business apps). That was logged as "Changed — Website settings" by whoever had a page open,
--   and counted as a sensitive admin change for Grafana. Now:
--   * an update that changes nothing but delivery_monitor.last_scan_at (or nothing at all) is not logged;
--   * real changes (thresholds, switch) are logged as before.
-- =============================================================================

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
    -- Nothing changed (only the update time), or only the monitor's own "last checked" clock: not an admin action.
    if (v_new - 'updated_at' - 'updated_by') = (v_old - 'updated_at' - 'updated_by') then return new; end if;
    if tg_table_name = 'website_settings'
       and jsonb_set(v_new - 'updated_at' - 'updated_by', '{value}', (v_new -> 'value') - 'last_scan_at')
         = jsonb_set(v_old - 'updated_at' - 'updated_by', '{value}', (v_old -> 'value') - 'last_scan_at') then
      return new;
    end if;
  end if;
  v_id := coalesce(coalesce(v_new, v_old) ->> 'id', coalesce(v_new, v_old) ->> 'key');
  perform private.audit(lower(tg_op), tg_table_name, v_id, v_old, v_new);
  return coalesce(new, old);
end;
$$;
