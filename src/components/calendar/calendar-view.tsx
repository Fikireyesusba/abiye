import Link from "next/link";
import { ChevronLeft, ChevronRight, MapPin, Plus } from "lucide-react";
import { ActionForm } from "@/components/admin/action-form";
import { Field, PageHeader, Panel, SubTabs, fieldClass } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { AWAY_CHIP, CHANGE_CHIP, EVENT_KINDS, FILTERS, addDays, monthGrid, shiftMonth, type CalendarItem } from "@/lib/calendar/calendar";
import { deleteCalendarEvent, saveCalendarEvent } from "@/lib/calendar/actions";
import { formatDate, formatDay, formatTime, toZoneInput, zoneDayStartIso, zoneStamp, zoneToday } from "@/lib/datetime";
import { serviceHref } from "@/lib/service/links";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const PHASE: Record<string, string> = { assess: "Assess", authorize: "Waiting for approval", scheduled: "Scheduled", implement: "Implementing", review: "Review", closed: "Closed" };

/** The days an item covers ("YYYY-MM-DD", Warsaw time; leave is stored as whole days). */
function daysOf(i: CalendarItem): [string, string] {
  if (i.type === "away") return [i.starts_at.slice(0, 10), addDays(i.ends_at.slice(0, 10), -1)];
  return [zoneStamp(i.starts_at).slice(0, 10), zoneStamp(new Date(Date.parse(i.ends_at) - 1)).slice(0, 10)];
}
const chipClass = (i: CalendarItem) => (i.type === "change" ? CHANGE_CHIP : i.type === "away" ? AWAY_CHIP : EVENT_KINDS[i.kind ?? "other"]?.chip ?? EVENT_KINDS.other.chip);
const chipText = (i: CalendarItem) =>
  i.type === "change" ? `${i.number} ${i.title}` : i.type === "away" ? `Away: ${i.title}${i.half_day ? " (½)" : ""}` : `${i.all_day ? "" : `${formatTime(i.starts_at)} `}${i.title}`;
const when = (i: CalendarItem) => {
  const [a, b] = daysOf(i);
  if (i.all_day) return a === b ? formatDay(a) : `${formatDay(a)} – ${formatDay(b)}`;
  return a === b ? `${formatDate(i.starts_at)}, ${formatTime(i.starts_at)}–${formatTime(i.ends_at)}` : `${formatDate(i.starts_at)} ${formatTime(i.starts_at)} – ${formatDate(i.ends_at)} ${formatTime(i.ends_at)}`;
};

function EventFields({ e, day }: { e?: CalendarItem; day: string }) {
  const k = e?.id ?? "new";
  const [a, b] = e ? daysOf(e) : [day, day];
  return (
    <div className="space-y-3">
      <Field label="Title" htmlFor={`ce-title-${k}`}><input id={`ce-title-${k}`} name="title" required minLength={3} maxLength={160} defaultValue={e?.title} className={fieldClass} data-testid="cal-title" /></Field>
      <Field label="Type" htmlFor={`ce-kind-${k}`}>
        <select id={`ce-kind-${k}`} name="kind" defaultValue={e?.kind ?? "meeting"} className={fieldClass} data-testid="cal-kind">
          {Object.entries(EVENT_KINDS).map(([key, v]) => <option key={key} value={key}>{v.label}</option>)}
        </select>
      </Field>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="all_day" defaultChecked={e?.all_day} data-testid="cal-all-day" /> All day (only the dates count)</label>
      <div className="grid gap-2 sm:grid-cols-2">
        <Field label="Starts" htmlFor={`ce-start-${k}`}><DateInput kind="datetime" id={`ce-start-${k}`} name="starts_at" required defaultValue={e && !e.all_day ? toZoneInput(e.starts_at) : `${a}T09:00`} className="w-full" /></Field>
        <Field label="Ends" htmlFor={`ce-end-${k}`}><DateInput kind="datetime" id={`ce-end-${k}`} name="ends_at" required defaultValue={e && !e.all_day ? toZoneInput(e.ends_at) : `${b}T10:00`} className="w-full" /></Field>
      </div>
      <Field label="Place or link (optional)" htmlFor={`ce-loc-${k}`}><input id={`ce-loc-${k}`} name="location" maxLength={200} defaultValue={e?.location ?? ""} className={fieldClass} /></Field>
      <Field label="Details (optional)" htmlFor={`ce-desc-${k}`}><textarea id={`ce-desc-${k}`} name="description" maxLength={2000} rows={3} defaultValue={e?.description ?? ""} className={`${fieldClass} h-auto py-2`} /></Field>
    </div>
  );
}

/**
 * Shared month calendar (0179) for the service portal and the HR portal: change windows, staff events and who is away.
 * Everyone on staff sees everyone's entries; people change only their own events (a Super Admin any).
 */
export async function CalendarView({ base, searchParams }: { base: string; searchParams: Record<string, string | string[] | undefined> }) {
  const str = (k: string) => (typeof searchParams[k] === "string" ? (searchParams[k] as string) : "");
  const today = zoneToday();
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(str("m")) ? str("m") : today.slice(0, 7);
  const show = FILTERS.some((f) => f.key === str("show")) ? str("show") : "all";
  const selectedDay = /^\d{4}-\d{2}-\d{2}$/.test(str("day")) ? str("day") : today.slice(0, 7) === month ? today : `${month}-01`;
  const weeks = monthGrid(month);
  const from = zoneDayStartIso(weeks[0][0]), to = zoneDayStartIso(addDays(weeks.at(-1)![6], 1));
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.rpc("calendar_items", { p_from: from, p_to: to });
  const all = ((data ?? []) as unknown as CalendarItem[]).filter((i) => show === "all" || i.type === show);
  const byDay = new Map<string, CalendarItem[]>();
  for (const i of all) {
    const [a, b] = daysOf(i);
    for (let d = a < weeks[0][0] ? weeks[0][0] : a; d <= b && d <= weeks.at(-1)![6]; d = addDays(d, 1)) byDay.set(d, [...(byDay.get(d) ?? []), i]);
  }
  const selected = all.find((i) => i.id === str("item")) ?? null;
  const changeLinks = new Map(await Promise.all(all.filter((i) => i.type === "change").map(async (i) => [i.id, await serviceHref(`/service/internal/${i.id}`)] as const)));
  const keep = { m: month, show };
  const q = (extra: Record<string, string>) => `${base}?${new URLSearchParams({ ...keep, ...extra })}`;
  const href = (i: CalendarItem) => (i.type === "change" ? changeLinks.get(i.id)! : q({ day: daysOf(i)[0] < weeks[0][0] ? selectedDay : daysOf(i)[0], item: i.id }));
  const [y, mo] = month.split("-").map(Number);
  const dayItems = byDay.get(selectedDay) ?? [];

  return (
    <>
      <PageHeader title="Calendar" description="Changes, events and who is away — everyone on the team sees the same calendar. Warsaw time." />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Link href={q({ m: shiftMonth(month, -1) })} className={buttonVariants({ variant: "outline", size: "sm" })} aria-label="Previous month" data-testid="cal-prev"><ChevronLeft className="size-4" /></Link>
        <h2 className="min-w-40 text-center text-lg font-semibold" data-testid="cal-month">{MONTHS[mo - 1]} {y}</h2>
        <Link href={q({ m: shiftMonth(month, 1) })} className={buttonVariants({ variant: "outline", size: "sm" })} aria-label="Next month" data-testid="cal-next"><ChevronRight className="size-4" /></Link>
        <Link href={`${base}?${new URLSearchParams({ show })}`} className={buttonVariants({ variant: "ghost", size: "sm" })}>Today</Link>
        <div className="ml-auto"><SubTabs base={base} tabs={FILTERS} active={show} param="show" keep={{ m: month }} level={2} /></div>
      </div>
      <div className="grid gap-4 xl:grid-cols-[1fr_22rem]">
        <div className="overflow-x-auto rounded-2xl border bg-card shadow-xs">
          <div className="grid min-w-[44rem] grid-cols-7 border-b bg-muted/40 text-xs font-medium text-muted-foreground">
            {WEEKDAYS.map((d) => <div key={d} className="px-2 py-2">{d}</div>)}
          </div>
          <div className="min-w-[44rem]" data-testid="cal-grid">
            {weeks.map((w) => (
              <div key={w[0]} className="grid grid-cols-7 border-b last:border-b-0">
                {w.map((d) => {
                  const items = byDay.get(d) ?? [];
                  const out = d.slice(0, 7) !== month;
                  return (
                    <div key={d} className={cn("min-h-28 border-r p-1.5 last:border-r-0", out && "bg-muted/30", d === selectedDay && "ring-2 ring-inset ring-primary/40")} data-testid="cal-day" data-day={d}>
                      <Link href={q({ day: d })} className={cn("mb-1 inline-flex size-6 items-center justify-center rounded-full text-xs", d === today ? "bg-primary font-semibold text-primary-foreground" : out ? "text-muted-foreground" : "hover:bg-secondary")}>{Number(d.slice(8))}</Link>
                      <ul className="space-y-0.5">
                        {items.slice(0, 4).map((i) => (
                          <li key={`${i.type}-${i.id}`}>
                            <Link href={href(i)} className={cn("block truncate rounded border px-1.5 py-0.5 text-[11px] leading-tight", chipClass(i))} title={`${chipText(i)} · ${when(i)}`} data-testid={`cal-chip-${i.type}`}>{chipText(i)}</Link>
                          </li>
                        ))}
                        {items.length > 4 && <li><Link href={q({ day: d })} className="px-1 text-[11px] text-muted-foreground hover:underline">+{items.length - 4} more</Link></li>}
                      </ul>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
        <div className="space-y-4">
          {selected && (
            <Panel title={selected.type === "away" ? "Away" : EVENT_KINDS[selected.kind ?? "other"]?.label ?? "Event"} actions={<Link href={q({ day: selectedDay })} className="text-xs text-muted-foreground hover:underline">Close</Link>}>
              <div className="space-y-2 text-sm" data-testid="cal-detail">
                <p className="font-semibold">{selected.title}</p>
                <p className="text-muted-foreground">{when(selected)}</p>
                {selected.location && <p className="flex items-center gap-1"><MapPin className="size-3.5" /> {selected.location}</p>}
                {selected.description && <p className="whitespace-pre-wrap">{selected.description}</p>}
                {selected.by && <p className="text-xs text-muted-foreground">Added by {selected.by}</p>}
              </div>
              {selected.type === "event" && selected.mine && (
                <details className="mt-3">
                  <summary className="cursor-pointer text-sm text-primary" data-testid="cal-edit">Edit</summary>
                  <ActionForm action={saveCalendarEvent} hidden={{ id: selected.id }} submitLabel="Save event" locked={false} className="mt-3"><EventFields e={selected} day={selectedDay} /></ActionForm>
                  <ActionForm action={deleteCalendarEvent} hidden={{ id: selected.id }} submitLabel="Delete event" variant="destructive" size="sm" confirm="Delete this event?" className="mt-3" />
                </details>
              )}
            </Panel>
          )}
          <Panel title={formatDay(selectedDay)}>
            <ul className="space-y-2 text-sm" data-testid="cal-day-list">
              {dayItems.length === 0 && <li className="text-muted-foreground">Nothing on this day.</li>}
              {dayItems.map((i) => (
                <li key={`${i.type}-${i.id}`} className="flex items-start gap-2">
                  <span className={cn("mt-1 size-2.5 shrink-0 rounded-full border", chipClass(i))} />
                  <Link href={href(i)} className="min-w-0 flex-1 hover:underline">
                    <span className="block truncate font-medium">{i.type === "change" ? `${i.number} ${i.title}` : i.type === "away" ? `${i.title} is away${i.half_day ? " (half day)" : ""}` : i.title}</span>
                    <span className="block text-xs text-muted-foreground">{i.all_day ? "All day" : `${formatTime(i.starts_at)}–${formatTime(i.ends_at)}`}{i.type === "change" && i.phase ? ` · ${PHASE[i.phase] ?? i.phase}` : ""}</span>
                  </Link>
                  {i.type === "change" && i.risk && <Badge variant={i.risk === "high" ? "destructive" : i.risk === "moderate" ? "warning" : "secondary"}>{i.risk}</Badge>}
                </li>
              ))}
            </ul>
          </Panel>
          <Panel title="Add an event" actions={<Plus className="size-4 text-muted-foreground" />}>
            <ActionForm action={saveCalendarEvent} hidden={{ id: "" }} submitLabel="Add event" resetOnSuccess><EventFields day={selectedDay} /></ActionForm>
          </Panel>
        </div>
      </div>
    </>
  );
}
