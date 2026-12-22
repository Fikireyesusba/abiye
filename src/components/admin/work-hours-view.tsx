import { Download } from "lucide-react";
import { Panel, StatCard, Table, Td, fieldClass } from "@/components/admin/ui";
import { UserIdLink } from "@/components/admin/user-id";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDateTime, zoneToday } from "@/lib/datetime";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { dailyTotals, hm, LOG_LABEL, LOG_STATUSES, type LogStatus, type WorkRow } from "@/lib/admin/work-hours";
import { formatDay } from "@/lib/datetime";
import { DateInput } from "@/components/ui/date-input";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TONE: Record<LogStatus, "success" | "warning" | "secondary" | "outline"> = { on_duty: "success", break: "warning", meeting: "secondary", lunch: "outline" };

export type HoursFilter = { from: string; to: string; user: string; team: string; status: string };

/** Reads the filter from the address (default: the last 7 days). */
export function hoursFilter(sp: Record<string, string | string[] | undefined>): HoursFilter {
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const today = zoneToday();
  const weekAgo = new Date(Date.parse(`${today}T00:00:00Z`) - 6 * 86400000).toISOString().slice(0, 10);
  let from = DAY.test(one("from")) ? one("from") : weekAgo;
  let to = DAY.test(one("to")) ? one("to") : today;
  if (to < from) [from, to] = [to, from];
  const status = (LOG_STATUSES as readonly string[]).includes(one("status")) ? one("status") : "";
  return { from, to, user: /^[0-9a-f-]{36}$/i.test(one("user")) ? one("user") : "", team: one("team").slice(0, 80), status };
}

/**
 * Working hours: filters (dates, person, team, status), totals, one line per person per day, every period, and the
 * Excel download (Super Admin). `self` = only the signed-in person (My account → My working hours).
 */
export async function WorkHoursView({ filter, self, base, excel, people }: {
  filter: HoursFilter; self?: string; base: string; excel: boolean; people?: { id: string; name: string }[];
}) {
  const supabase = await createSupabaseServerClient();
  const user = self ?? (filter.user || undefined);
  const { data, error } = await supabase.rpc("staff_work_report", { p_from: filter.from, p_to: filter.to, p_user: user, p_status: filter.status || undefined });
  const rows = ((data ?? []) as WorkRow[]).filter((r) => !filter.team || r.team === filter.team);
  const days = dailyTotals(rows);
  const sum = (s: LogStatus) => days.reduce((a, d) => a + d.minutes[s], 0);
  const teams = [...new Set(((data ?? []) as WorkRow[]).map((r) => r.team).filter(Boolean))] as string[];
  const qs = new URLSearchParams(Object.entries({ ...filter, user: user ?? "" }).filter(([, v]) => v) as [string, string][]).toString();
  return (
    <div className="space-y-4" data-testid="work-hours">
      <form method="get" action={base} className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-4">
        <input type="hidden" name="tab" value="hours" />
        <label className="text-sm">From<DateInput name="from" defaultValue={filter.from} className={`${fieldClass} mt-1 block w-40`} /></label>
        <label className="text-sm">To<DateInput name="to" defaultValue={filter.to} className={`${fieldClass} mt-1 block w-40`} /></label>
        {!self && people && (
          <label className="text-sm">Person
            <select name="user" defaultValue={filter.user} className={`${fieldClass} mt-1 block w-52`} data-testid="hours-person">
              <option value="">Everyone</option>
              {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
        )}
        {!self && (
          <label className="text-sm">Team
            <select name="team" defaultValue={filter.team} className={`${fieldClass} mt-1 block w-44`}>
              <option value="">All teams</option>
              {teams.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </label>
        )}
        <label className="text-sm">Status
          <select name="status" defaultValue={filter.status} className={`${fieldClass} mt-1 block w-40`} data-testid="hours-status">
            <option value="">All</option>
            {LOG_STATUSES.map((s) => <option key={s} value={s}>{LOG_LABEL[s]}</option>)}
          </select>
        </label>
        <Button type="submit" data-testid="hours-apply">Show</Button>
        {excel && (
          <Button variant="outline" asChild className="ml-auto">
            <a href={`/admin/duty/hours-export?${qs}`} data-testid="hours-excel"><Download /> Download Excel</a>
          </Button>
        )}
      </form>
      {error && <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">Could not load working hours.</p>}
      <div className="grid gap-3 sm:grid-cols-4" data-testid="hours-totals">
        <StatCard label="Working" value={hm(sum("on_duty"))} />
        <StatCard label="Break" value={hm(sum("break"))} />
        <StatCard label="Meeting" value={hm(sum("meeting"))} />
        <StatCard label="Lunch" value={hm(sum("lunch"))} />
      </div>
      <Panel title="Per day">
        <Table scroll searchBox={false} dates={false} head={["Day", ...(self ? [] : ["Person"]), "Started", "Ended", "Working", "Break", "Meeting", "Lunch", "Total"]} empty="No working time in these days.">
          {days.map((d) => (
            <tr key={`${d.day}${d.profile_id}`} data-row data-testid="hours-day">
              <Td className="font-medium whitespace-nowrap">{formatDay(d.day)}</Td>
              {!self && <Td><span className="font-medium">{d.full_name}</span> <UserIdLink id={d.user_id} />{d.team && <span className="block text-xs text-muted-foreground">{d.team}</span>}</Td>}
              <Td className="text-xs whitespace-nowrap">{formatDateTime(d.first, "en")}</Td>
              <Td className="text-xs whitespace-nowrap">{d.open ? <Badge variant="success">● now</Badge> : d.last ? formatDateTime(d.last, "en") : "—"}</Td>
              <Td className="tabular-nums font-medium">{hm(d.minutes.on_duty)}</Td>
              <Td className="tabular-nums">{hm(d.minutes.break)}</Td>
              <Td className="tabular-nums">{hm(d.minutes.meeting)}</Td>
              <Td className="tabular-nums">{hm(d.minutes.lunch)}</Td>
              <Td className="tabular-nums">{hm(d.total)}</Td>
            </tr>
          ))}
        </Table>
      </Panel>
      {!self && <Panel title="Every status change">
        <Table scroll head={["Person", "Status", "From", "To", "Length", "Set by"]} empty="Nothing logged.">
          {rows.map((r) => (
            <tr key={r.log_id} data-row data-testid="hours-period">
              <Td><span className="font-medium">{r.full_name}</span> <UserIdLink id={r.user_id} /></Td>
              <Td><Badge variant={TONE[r.status as LogStatus] ?? "secondary"}>{LOG_LABEL[r.status as LogStatus] ?? r.status}</Badge></Td>
              <Td className="text-xs whitespace-nowrap">{formatDateTime(r.started_at, "en")}</Td>
              <Td className="text-xs whitespace-nowrap">{r.ended_at ? formatDateTime(r.ended_at, "en") : "now"}</Td>
              <Td className="tabular-nums">{hm(r.minutes)}</Td>
              <Td className="text-xs">{r.set_by === "self" ? "Themselves" : r.set_by === "manager" ? "Manager" : "Automatic"}</Td>
            </tr>
          ))}
        </Table>
      </Panel>}
    </div>
  );
}
