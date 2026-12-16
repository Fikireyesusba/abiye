/**
 * Knowledge base article text format (written in the admin):
 *   "## Heading" starts a section, "- item" is a bullet, "1. step" is a numbered step,
 *   a blank line separates paragraphs. Everything is shown as plain text (never HTML).
 * Placeholders such as {name} are filled from the live settings (see fillPlaceholders).
 */
export type KbBlock = { kind: "p"; text: string } | { kind: "ul"; items: string[] } | { kind: "ol"; items: string[] };
export interface KbSection { heading: string | null; blocks: KbBlock[] }

const BULLET = /^[-*•]\s+(.*)$/;
const STEP = /^\d{1,2}[.)]\s+(.*)$/;

export function parseKbBody(text: string): KbSection[] {
  const sections: KbSection[] = [];
  let cur: KbSection = { heading: null, blocks: [] };
  let para: string[] = [];
  const flush = () => {
    if (para.length) cur.blocks.push({ kind: "p", text: para.join(" ") });
    para = [];
  };
  const pushItem = (kind: "ul" | "ol", item: string) => {
    flush();
    const last = cur.blocks.at(-1);
    if (last && last.kind === kind) last.items.push(item);
    else cur.blocks.push({ kind, items: [item] });
  };
  for (const raw of text.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trim();
    if (line.startsWith("## ")) {
      flush();
      if (cur.heading !== null || cur.blocks.length) sections.push(cur);
      cur = { heading: line.slice(3).trim() || null, blocks: [] };
      continue;
    }
    if (!line) { flush(); continue; }
    const b = BULLET.exec(line);
    if (b) { pushItem("ul", b[1]); continue; }
    const s = STEP.exec(line);
    if (s) { pushItem("ol", s[1]); continue; }
    const last = cur.blocks.at(-1);
    // A line right after a list item without a blank line continues the paragraph flow.
    if (!para.length && last && last.kind !== "p" && raw.startsWith("  ")) { last.items[last.items.length - 1] += ` ${line}`; continue; }
    para.push(line);
  }
  flush();
  if (cur.heading !== null || cur.blocks.length) sections.push(cur);
  return sections;
}

/** Plain text of a section, used for search and for Fikir's excerpts. */
export function sectionText(s: KbSection): string {
  return s.blocks.map((b) => (b.kind === "p" ? b.text : b.items.map((x, i) => (b.kind === "ol" ? `${i + 1}. ${x}` : `• ${x}`)).join("\n"))).join("\n");
}

export type Placeholders = Record<string, string>;

/** {name}, {minutes}, … → live values; unknown placeholders stay as written. */
export function fillPlaceholders(text: string, values: Placeholders): string {
  return text.replace(/\{([a-zA-Z]+)\}/g, (m, k: string) => values[k] ?? m);
}
