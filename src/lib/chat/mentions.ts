/**
 * Team chat mentions (0197). A message keeps a mention as a token — <@profile-id> or <@all> — and the page shows it
 * as @Name. People type @Name (picked from the list, or typed in full) and @all; tokens are made just before sending.
 */
export type MentionPerson = { id: string; name: string };
export const ALL = "all";
const TOKEN = /<@([0-9a-f-]{36}|all)>/gi;

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** @Name / @all → tokens. Longest names first, so "@Ana Maria" wins over "@Ana". @all only where allowed. */
export function toTokens(text: string, people: MentionPerson[], allowAll: boolean): string {
  let out = text;
  const sorted = [...people].filter((p) => p.name.trim()).sort((a, b) => b.name.length - a.name.length);
  for (const p of sorted) {
    out = out.replace(new RegExp(`(^|[^\\w<])@${esc(p.name.trim())}(?![\\p{L}\\p{N}_])`, "giu"), `$1<@${p.id}>`);
  }
  if (allowAll) out = out.replace(/(^|[^\w<])@(all|everyone|channel|here)(?![\p{L}\p{N}_])/giu, "$1<@all>");
  return out;
}

/** Tokens → @Name (for editing a message). */
export function toPlain(body: string, people: MentionPerson[]): string {
  const names = new Map(people.map((p) => [p.id, p.name]));
  return body.replace(TOKEN, (_, id: string) => (id.toLowerCase() === ALL ? "@all" : `@${names.get(id) ?? "former member"}`));
}

export type BodyPart = { text: string } | { mention: string; label: string; me: boolean };

/** Splits a message into text and mentions for showing it. */
export function splitBody(body: string, people: MentionPerson[], me: string | undefined): BodyPart[] {
  const names = new Map(people.map((p) => [p.id, p.name]));
  const parts: BodyPart[] = [];
  let last = 0;
  for (const m of body.matchAll(TOKEN)) {
    if (m.index > last) parts.push({ text: body.slice(last, m.index) });
    const id = m[1].toLowerCase();
    parts.push(id === ALL ? { mention: ALL, label: "@all", me: true } : { mention: id, label: `@${names.get(id) ?? "former member"}`, me: id === me });
    last = m.index + m[0].length;
  }
  if (last < body.length) parts.push({ text: body.slice(last) });
  return parts;
}

/** The "@word" being typed just before the caret, or null. Names may hold spaces (up to 3 words). */
export function mentionQuery(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret);
  const m = /(^|\s)@([\p{L}\p{N}_.'-]*(?: [\p{L}\p{N}_.'-]*){0,2})$/u.exec(before);
  if (!m) return null;
  return { start: before.length - m[2].length - 1, query: m[2] };
}

/** People (and @all) matching the query: a name or any of its words starting with it. */
export function mentionMatches(query: string, people: MentionPerson[], allowAll: boolean): MentionPerson[] {
  const q = query.trim().toLowerCase();
  const hit = (n: string) => !q || n.toLowerCase().startsWith(q) || n.toLowerCase().split(/\s+/).some((w) => w.startsWith(q));
  const list = people.filter((p) => hit(p.name)).sort((a, b) => a.name.localeCompare(b.name)).slice(0, 8);
  if (allowAll && (!q || "all".startsWith(q) || "everyone".startsWith(q))) list.unshift({ id: ALL, name: "all" });
  return list;
}
