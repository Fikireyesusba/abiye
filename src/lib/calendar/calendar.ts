/** Shared calendar (0179): labels, colours and the month grid. */
export const EVENT_KINDS: Record<string, { label: string; chip: string }> = {
  meeting: { label: "Meeting", chip: "bg-sky-100 text-sky-900 border-sky-300" },
  maintenance: { label: "Maintenance", chip: "bg-amber-100 text-amber-900 border-amber-300" },
  release: { label: "Release", chip: "bg-emerald-100 text-emerald-900 border-emerald-300" },
  training: { label: "Training", chip: "bg-indigo-100 text-indigo-900 border-indigo-300" },
  outage: { label: "Outage", chip: "bg-red-100 text-red-900 border-red-300" },
  other: { label: "Other", chip: "bg-muted text-foreground border-border" },
};
export const CHANGE_CHIP = "bg-violet-100 text-violet-900 border-violet-300";
export const AWAY_CHIP = "bg-stone-100 text-stone-700 border-stone-300 border-dashed";

export type CalendarItem = {
  type: "event" | "change" | "away";
  id: string; title: string; kind?: string; starts_at: string; ends_at: string; all_day: boolean;
  description?: string | null; location?: string | null; by?: string | null; mine?: boolean;
  number?: string; phase?: string; risk?: string; half_day?: boolean;
};

export const FILTERS = [
  { key: "all", label: "Everything" },
  { key: "change", label: "Changes" },
  { key: "event", label: "Events" },
  { key: "away", label: "Who is away" },
] as const;

const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** The weeks (Monday first) that show month "YYYY-MM": every day as "YYYY-MM-DD". */
export function monthGrid(month: string): string[][] {
  const first = `${month}-01`;
  const dow = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7; // Monday = 0
  let day = addDays(first, -dow);
  const weeks: string[][] = [];
  do {
    const w: string[] = [];
    for (let i = 0; i < 7; i++) { w.push(day); day = addDays(day, 1); }
    weeks.push(w);
  } while (day.slice(0, 7) === month);
  return weeks;
}

export const shiftMonth = (month: string, n: number) => {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
};

export { addDays };
