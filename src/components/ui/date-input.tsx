"use client";
import { useEffect, useRef, type InputHTMLAttributes } from "react";
import { CalendarDays } from "lucide-react";
import { cn } from "@/lib/utils";

export type DateKind = "date" | "datetime" | "month";

const pad = (n: string | number) => String(n).padStart(2, "0");
const PLACEHOLDER: Record<DateKind, string> = { date: "dd.mm.yyyy", datetime: "dd.mm.yyyy hh:mm", month: "mm.yyyy" };
const NATIVE: Record<DateKind, string> = { date: "date", datetime: "datetime-local", month: "month" };

function validDay(y: number, m: number, d: number) {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

/** What the person typed (22.09.2026, 22/09/2026, 2026-09-22 …) → the value the server expects, or null. */
export function toIsoValue(kind: DateKind, text: string): string | null {
  const s = text.trim();
  if (!s) return "";
  if (kind === "month") {
    let m = /^(\d{1,2})[./-](\d{4})$/.exec(s);
    if (m && +m[1] >= 1 && +m[1] <= 12) return `${m[2]}-${pad(m[1])}`;
    m = /^(\d{4})-(\d{1,2})$/.exec(s);
    if (m && +m[2] >= 1 && +m[2] <= 12) return `${m[1]}-${pad(m[2])}`;
    return null;
  }
  const re = kind === "date" ? /^(.+?)$/ : /^(.+?)(?:[ T,]+(\d{1,2}):(\d{2}))$/;
  const parts = re.exec(s);
  if (!parts) return null;
  const day = parts[1].trim();
  let y = 0, mo = 0, d = 0;
  let m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(day);
  if (m) [d, mo, y] = [+m[1], +m[2], +m[3]];
  else if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(day))) [y, mo, d] = [+m[1], +m[2], +m[3]];
  else return null;
  if (!validDay(y, mo, d)) return null;
  const iso = `${y}-${pad(mo)}-${pad(d)}`;
  if (kind === "date") return iso;
  const hh = Number(parts[2]), mm = Number(parts[3]);
  if (hh > 23 || mm > 59) return null;
  return `${iso}T${pad(hh)}:${pad(mm)}`;
}

/** Server value (2026-09-22, 2026-09-22T14:05, 2026-09) → what is shown (22.09.2026, 22.09.2026 14:05, 09.2026). */
export function toShown(kind: DateKind, value: string | null | undefined): string {
  const v = (value ?? "").trim();
  if (kind === "month") { const m = /^(\d{4})-(\d{2})$/.exec(v); return m ? `${m[2]}.${m[1]}` : v; }
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(v);
  if (!m) return v;
  return kind === "datetime" ? `${m[3]}.${m[2]}.${m[1]} ${m[4] ?? "00"}:${m[5] ?? "00"}` : `${m[3]}.${m[2]}.${m[1]}`;
}

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "defaultValue" | "value" | "onChange"> & {
  kind?: DateKind;
  defaultValue?: string | null;
};

/**
 * Date field written the Abiye way everywhere: 22.09.2026 (with time: 22.09.2026 14:05; month: 09.2026), whatever the
 * browser's language. A calendar button opens the browser's own picker. The form still sends the usual value
 * (2026-09-22 / 2026-09-22T14:05 / 2026-09), so server code and URLs do not change.
 */
export function DateInput({ kind = "date", defaultValue, className, min, max, name, required, ...rest }: Props) {
  // Layout classes (margins, widths, display) go on the wrapper so the field sits where a plain input would.
  const tokens = (className ?? "").split(/\s+/).filter(Boolean);
  const isOuter = (t: string) => /^(?:[a-z]+:)?(?:m[trblxy]?-|-m[trblxy]?-|w-|min-w-|max-w-|flex-|grow|shrink|basis-|self-|col-span-|block$|inline-block$)/.test(t);
  const outer = tokens.filter(isOuter).join(" ");
  const inner = tokens.filter((t) => !isOuter(t)).join(" ");
  const ref = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLInputElement>(null);

  const check = () => {
    const el = ref.current;
    if (!el) return;
    const iso = toIsoValue(kind, el.value);
    let msg = "";
    if (iso === null) msg = `Use the format ${PLACEHOLDER[kind]}`;
    else if (iso && min && iso < String(min)) msg = `Not before ${toShown(kind, String(min))}`;
    else if (iso && max && iso > String(max)) msg = `Not after ${toShown(kind, String(max))}`;
    el.setCustomValidity(msg);
  };

  useEffect(() => {
    const el = ref.current;
    const form = el?.form;
    if (!el || !form || !name) return;
    const onData = (e: FormDataEvent) => {
      if (el.disabled || !e.formData.has(name)) return;
      const iso = toIsoValue(kind, el.value);
      const others = e.formData.getAll(name).filter((v) => v !== el.value);
      e.formData.delete(name);
      for (const o of others) e.formData.append(name, o);
      e.formData.append(name, iso ?? el.value);
    };
    form.addEventListener("formdata", onData);
    return () => form.removeEventListener("formdata", onData);
  }, [kind, name]);

  const openPicker = () => {
    const p = picker.current;
    if (!p) return;
    p.value = toIsoValue(kind, ref.current?.value ?? "") || "";
    try { p.showPicker(); } catch { ref.current?.focus(); }
  };

  return (
    <span className={cn("relative block", outer)}>
      <input
        ref={ref}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        name={name}
        required={required}
        defaultValue={toShown(kind, defaultValue)}
        placeholder={PLACEHOLDER[kind]}
        size={kind === "datetime" ? 17 : kind === "month" ? 9 : 12}
        className={cn(inner, "w-full pr-9 tabular-nums")}
        data-date-kind={kind}
        onInput={check}
        onBlur={() => {
          const el = ref.current;
          if (!el) return;
          const iso = toIsoValue(kind, el.value);
          if (iso) el.value = toShown(kind, iso);
          check();
        }}
        onInvalid={check}
        {...rest}
      />
      <button type="button" onClick={openPicker} tabIndex={-1} aria-label="Choose from a calendar"
        className="absolute top-1/2 right-1.5 flex size-7 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground">
        <CalendarDays className="size-4" aria-hidden />
      </button>
      <input ref={picker} type={NATIVE[kind]} tabIndex={-1} aria-hidden min={min} max={max}
        className="pointer-events-none absolute right-0 bottom-0 size-px opacity-0"
        onChange={(e) => {
          const el = ref.current;
          if (!el || !e.target.value) return;
          el.value = toShown(kind, e.target.value);
          check();
          el.dispatchEvent(new Event("input", { bubbles: true }));
        }} />
    </span>
  );
}
