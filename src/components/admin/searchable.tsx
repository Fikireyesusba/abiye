"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { DateInput, toIsoValue } from "@/components/ui/date-input";
import { cn } from "@/lib/utils";

/** Table columns with these names get a dropdown filter built from the values in the list. */
const FACET_HEADERS = new Set([
  "status", "state", "type", "kind", "role", "category", "shop", "city", "cities", "bank", "payment", "paid by", "pays with", "method",
  "app", "action", "event", "result", "priority", "provider", "team", "duty", "fulfillment", "via", "network", "topic", "assigned",
  "access", "two-step login", "vehicle", "device", "courier", "rider", "staff member", "location", "queues", "queue", "sex", "language", "zone",
]);
const MAX_OPTIONS = 40;
const MAX_VALUE = 48;

type Facet = { label: string; col?: number; values: string[] };
type Row = { el: HTMLElement; tokens: string[]; text: string; date: string | null; facets: Map<string, string[]> };

const norm = (s: string) => s.replace(/\s+/g, " ").trim();
const DAY = /(\d{2})\.(\d{2})\.(\d{4})/;
const ISO_DAY = /\b(\d{4})-(\d{2})-(\d{2})\b/;

/** The day a row is about: data-date="2026-12-22", or the first dd.mm.yyyy (or yyyy-mm-dd) in its text. */
function rowDate(el: HTMLElement, text: string): string | null {
  if (el.dataset.date) return el.dataset.date.slice(0, 10);
  const m = DAY.exec(text);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  const i = ISO_DAY.exec(text);
  return i ? `${i[1]}-${i[2]}-${i[3]}` : null;
}

/** A cell's filter values: its badges (a row can be "open" and "seller"), else its text. */
function cellValues(cell: Element | null | undefined): string[] {
  if (!cell) return [];
  const badges = Array.from(cell.querySelectorAll("[data-slot=badge]")).map((b) => norm(b.textContent ?? "")).filter(Boolean);
  if (badges.length) return badges;
  const tagged = cell.querySelector<HTMLElement>("[data-value]");
  if (tagged) return [tagged.dataset.value!];
  const link = cell.querySelector("a");
  const t = norm((link ?? cell).textContent ?? "");
  return t && t.length <= MAX_VALUE ? [t] : [];
}

/** Words of a row that a search may start with: "ABY-2026-0007" can be found by "aby", "aby-2026" or "0007". */
function tokensOf(text: string): string[] {
  const low = text.toLowerCase();
  const spaced = low.split(/[\s,;()|·•/]+/).filter(Boolean);
  const parts = low.split(/[^\p{L}\p{N}@+]+/u).filter(Boolean);
  return [...new Set([...spaced, ...parts])];
}

function scan(box: HTMLElement): { rows: Row[]; facets: Facet[]; hasDates: boolean } {
  const heads = Array.from(box.querySelectorAll<HTMLElement>("thead th")).map((th) => norm(th.textContent ?? ""));
  const facetCols = heads.map((h, i) => ({ h, i })).filter(({ h }) => FACET_HEADERS.has(h.toLowerCase()));
  const found = new Map<string, { col?: number; values: Set<string> }>();
  for (const { h, i } of facetCols) found.set(h, { col: i, values: new Set() });
  const rows: Row[] = [];
  const els = Array.from(box.querySelectorAll<HTMLElement>("tbody > tr, [data-row]")).filter((r) => !r.querySelector(":scope > td[colspan]") || r.children.length > 1);
  for (const el of els) {
    if (el.matches("tr") && el.closest("[data-row]")) continue;
    const text = norm(el.textContent ?? "");
    const facets = new Map<string, string[]>();
    if (el.matches("tr")) {
      const cells = el.querySelectorAll(":scope > td");
      for (const { h, i } of facetCols) {
        const v = cellValues(cells[i]);
        facets.set(h, v);
        v.forEach((x) => found.get(h)!.values.add(x));
      }
    }
    // Lists of cards: <span data-facet="Status">Waiting</span> inside a [data-row]; without such tags, its badges are its status.
    const tags = el.matches("tr") ? [] : Array.from(el.querySelectorAll<HTMLElement>("[data-facet]"));
    if (!el.matches("tr") && !tags.length) {
      const v = [...new Set(Array.from(el.querySelectorAll("[data-slot=badge]")).map((b) => norm(b.textContent ?? "")).filter((x) => x && x.length <= MAX_VALUE && !DAY.test(x)))];
      if (v.length) {
        if (!found.has("Status")) found.set("Status", { values: new Set() });
        v.forEach((x) => found.get("Status")!.values.add(x));
        facets.set("Status", v);
      }
    }
    for (const f of tags) {
      const label = f.dataset.facet!;
      const v = f.dataset.value ?? norm(f.textContent ?? "");
      if (!v) continue;
      if (!found.has(label)) found.set(label, { values: new Set() });
      found.get(label)!.values.add(v);
      facets.set(label, [...(facets.get(label) ?? []), v]);
    }
    rows.push({ el, text, tokens: tokensOf(text), date: rowDate(el, text), facets });
  }
  const facets: Facet[] = [...found.entries()]
    .map(([label, f]) => ({ label, col: f.col, values: [...f.values].sort((a, b) => a.localeCompare(b)) }))
    .filter((f) => f.values.length > 0 && f.values.length <= MAX_OPTIONS);
  return { rows, facets, hasDates: rows.some((r) => r.date) };
}

/** Search: every typed word must be the START of a word in the row ("fa" finds "Fantaf Shop", not "Sofa"). */
function matches(row: Row, words: string[], whole: string) {
  if (!words.length) return true;
  if (row.text.toLowerCase().startsWith(whole)) return true;
  return words.every((w) => row.tokens.some((t) => t.startsWith(w)));
}

/**
 * Search box and filters for a list (table rows, or elements marked data-row). Rows that do not match are hidden;
 * nothing is reloaded. Adds a From / To date filter when the rows show dates, and a dropdown for columns such as
 * Status, Type, City or Shop (and for [data-facet] tags in card lists).
 */
export function Searchable({ children, placeholder = "Search this list…", className, dates = true, filters = true, box: showBox = true, scroll = false }: {
  children: React.ReactNode; placeholder?: string; className?: string;
  /** Show the search box (off where the page has its own server search). */ box?: boolean;
  /** Card list: on laptops it fills the rest of the screen and scrolls inside its own window. */ scroll?: boolean;
  /** Show the From / To date filter when rows have dates. */ dates?: boolean;
  /** Show dropdown filters. */ filters?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const tools = useRef<HTMLDivElement>(null);
  const data = useRef<ReturnType<typeof scan>>({ rows: [], facets: [], hasDates: false });
  const [meta, setMeta] = useState<{ facets: Facet[]; hasDates: boolean }>({ facets: [], hasDates: false });
  const [counts, setCounts] = useState<{ shown: number; total: number } | null>(null);
  const [active, setActive] = useState(false);
  const [ready, setReady] = useState(false);

  const apply = useCallback(() => {
    const root = tools.current;
    if (!root) return;
    const q = (root.querySelector<HTMLInputElement>("input[type=search]")?.value ?? "").toLowerCase().trim();
    const words = q.split(/\s+/).filter(Boolean);
    const from = toIsoValue("date", root.querySelector<HTMLInputElement>("[data-list-from]")?.value ?? "") || "";
    const to = toIsoValue("date", root.querySelector<HTMLInputElement>("[data-list-to]")?.value ?? "") || "";
    const picks = Array.from(root.querySelectorAll<HTMLSelectElement>("select[data-facet-select]")).filter((s) => s.value).map((s) => [s.dataset.facetSelect!, s.value] as const);
    const { rows } = data.current;
    let shown = 0;
    for (const r of rows) {
      let hit = matches(r, words, q);
      if (hit && (from || to)) hit = !!r.date && (!from || r.date >= from) && (!to || r.date <= to);
      if (hit) for (const [label, v] of picks) if (!(r.facets.get(label) ?? []).includes(v)) { hit = false; break; }
      r.el.style.display = hit ? "" : "none";
      if (hit) shown++;
    }
    const on = !!(words.length || from || to || picks.length);
    setActive(on);
    setCounts(on ? { shown, total: rows.length } : null);
  }, []);

  // Read the rows once rendered, and again whenever the server re-renders the list (after an action).
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const refresh = () => {
      data.current = scan(el);
      setMeta({ facets: data.current.facets, hasDates: data.current.hasDates });
      setReady(true);
      apply();
    };
    const first = requestAnimationFrame(refresh);
    let pending = 0;
    const obs = new MutationObserver((list) => {
      if (list.every((m) => m.type === "attributes")) return;
      cancelAnimationFrame(pending);
      pending = requestAnimationFrame(refresh);
    });
    obs.observe(el, { childList: true, subtree: true });
    return () => { cancelAnimationFrame(first); cancelAnimationFrame(pending); obs.disconnect(); };
  }, [apply]);

  const clear = () => {
    const root = tools.current;
    if (!root) return;
    root.querySelectorAll<HTMLInputElement>("input").forEach((i) => { i.value = ""; });
    root.querySelectorAll<HTMLSelectElement>("select").forEach((s) => { s.value = ""; });
    apply();
  };

  const field = "h-9 rounded-md border border-input bg-card px-2 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50";
  return (
    <div className={cn("space-y-2", scroll && "admin-fill-wrap", className)}>
      <div ref={tools} className="flex flex-wrap items-center gap-2 print:hidden" data-testid="list-tools" data-ready={ready ? "" : undefined} onInput={apply} onChange={apply}>
        {showBox && <label className="relative block w-full max-w-sm sm:w-72">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input type="search" placeholder={placeholder} aria-label={placeholder}
            className="h-9 w-full rounded-md border border-input bg-card pr-3 pl-9 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50" />
        </label>}
        {filters && meta.facets.map((f) => (
          <select key={f.label} data-facet-select={f.label} aria-label={f.label} defaultValue="" className={cn(field, "max-w-[14rem]")} data-testid="list-filter">
            <option value="">{`${f.label}: all`}</option>
            {f.values.map((v) => <option key={v} value={v}>{v}</option>)}
          </select>
        ))}
        {dates && meta.hasDates && (
          <span className="flex items-center gap-1.5 text-sm text-muted-foreground" data-testid="list-dates">
            From <DateInput aria-label="From date" data-list-from="" className={cn(field, "w-36")} />
            to <DateInput aria-label="To date" data-list-to="" className={cn(field, "w-36")} />
          </span>
        )}
        {active && (
          <button type="button" onClick={clear} className="inline-flex h-9 items-center gap-1 rounded-md px-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground" data-testid="list-clear">
            <X className="size-4" aria-hidden />Clear
          </button>
        )}
        {counts && <span className="text-xs text-muted-foreground" aria-live="polite" data-testid="list-count">{counts.shown} of {counts.total} shown</span>}
      </div>
      <div ref={box} className={cn("admin-fill-inner", scroll && "lg:overflow-y-auto lg:overscroll-contain lg:rounded-2xl lg:border lg:bg-muted/30 lg:p-3 print:overflow-visible")} data-testid={scroll ? "list-window" : undefined}>{children}</div>
    </div>
  );
}
