/**
 * The shop's clock: Warsaw time (Europe/Warsaw, with summer time) for every date and time
 * the system shows, counts by day, or exports. The shop itself is in Ethiopia (ETB, +251).
 */
export const APP_TIME_ZONE = "Europe/Warsaw";
export const APP_TIME_LABEL = "Warsaw time";

const parts = new Intl.DateTimeFormat("en-US", {
  timeZone: APP_TIME_ZONE, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
});

/** Offset of Warsaw time from UTC at that moment, in milliseconds (+1 h in winter, +2 h in summer). */
export function zoneOffsetMs(at: Date): number {
  const p = Object.fromEntries(parts.formatToParts(at).map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second));
  return asUtc - Math.floor(at.getTime() / 1000) * 1000;
}

/** A Date whose UTC fields show the Warsaw wall-clock time (Excel shows the stored clock time). */
export function wallClock(iso: string | Date | null | undefined): Date | null {
  if (!iso) return null;
  const d = typeof iso === "string" ? new Date(iso) : iso;
  return Number.isNaN(d.getTime()) ? null : new Date(d.getTime() + zoneOffsetMs(d));
}

/** "YYYY-MM-DD HH:mm" in Warsaw time. */
export function zoneStamp(iso: string | Date): string {
  return wallClock(iso)?.toISOString().slice(0, 16).replace("T", " ") ?? "";
}

/** Today's date in Warsaw (YYYY-MM-DD). */
export function zoneToday(now = new Date()): string {
  return wallClock(now)!.toISOString().slice(0, 10);
}

/** Warsaw wall-clock "YYYY-MM-DDTHH:mm[:ss]" → the real moment (ISO). */
function fromWall(value: string): string {
  const guess = Date.parse(`${value.length === 16 ? `${value}:00` : value}Z`);
  let t = guess - zoneOffsetMs(new Date(guess));
  t = guess - zoneOffsetMs(new Date(t)); // second pass: correct around summer-time changes
  return new Date(t).toISOString();
}

/** A form's Warsaw date-time ("YYYY-MM-DDTHH:mm", datetime-local) → ISO, or null when it is not one. */
export function zonedToIso(value: string): string | null {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}:00Z`)) ? fromWall(value) : null;
}

/** Midnight at the start of a Warsaw day, as an ISO timestamp (for date-range filters). */
export function zoneDayStartIso(day: string): string {
  return fromWall(`${day}T00:00:00`);
}

const dmyParts = new Intl.DateTimeFormat("en-GB", {
  timeZone: APP_TIME_ZONE, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
});
function zoneParts(iso: string | Date) {
  const p = Object.fromEntries(dmyParts.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return { d: p.day, m: p.month, y: p.year, hh: p.hour === "24" ? "00" : p.hour, mm: p.minute };
}

/**
 * Every date in all apps, emails, Telegram and exports is written dd.mm.yyyy (e.g. 22.09.2026), times 24 h (14:05),
 * in Warsaw time, the same in English and Amharic. The `locale` parameters are kept for callers but do not change it.
 */
export function formatDateTime(iso: string, locale?: "en" | "am"): string {
  void locale;
  const p = zoneParts(iso);
  return `${p.d}.${p.m}.${p.y}, ${p.hh}:${p.mm}`;
}

/** Date only (no time), Warsaw time: 22.09.2026. */
export function formatDate(iso: string, locale?: "en" | "am"): string {
  void locale;
  const p = zoneParts(iso);
  return `${p.d}.${p.m}.${p.y}`;
}

/** A calendar day "2026-09-22" (no time zone) → "22.09.2026". Anything else is returned as it is. */
export function formatDay(day: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(day ?? "");
  return m ? `${m[3]}.${m[2]}.${m[1]}` : (day ?? "");
}

/** A month "2026-09" → "09.2026". */
export function formatMonth(month: string): string {
  const m = /^(\d{4})-(\d{2})/.exec(month);
  return m ? `${m[2]}.${m[1]}` : month;
}

/** Time only, Warsaw time, 24 h: 14:05. */
export function formatTime(iso: string): string {
  const p = zoneParts(iso);
  return `${p.hh}:${p.mm}`;
}

/** ISO timestamp → value for <input type="datetime-local"> in Warsaw time. */
export function toZoneInput(iso: string | null | undefined): string {
  if (!iso) return "";
  return wallClock(iso)?.toISOString().slice(0, 16) ?? "";
}

/** <input type="datetime-local"> value (Warsaw time) → ISO timestamp, or null when empty/invalid. */
export function fromZoneInput(value: string | null | undefined): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const iso = fromWall(value);
  return Number.isNaN(Date.parse(iso)) ? null : iso;
}

/** Rewrites dates inside free text (activity details, notes): ISO timestamps → 22.09.2026, 14:05; days → 22.09.2026. */
export function formatDatesIn(text: string): string {
  return text
    .replace(/\b\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}(?::?\d{2})?)\b/g, (m) => (Number.isNaN(Date.parse(m.replace(" ", "T"))) ? m : formatDateTime(m.replace(" ", "T"))))
    .replace(/(?<![\w-])(\d{4})-(\d{2})-(\d{2})(?![\w-])/g, "$3.$2.$1");
}
