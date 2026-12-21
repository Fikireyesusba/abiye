import Link from "next/link";
import { Lightbulb } from "lucide-react";
import type { ReactNode } from "react";

/**
 * Admin help article text → React (never HTML). Lines:
 *   "## Heading" / "### Sub-heading" · "- bullet" · "1. step" · "> tip" · "![caption](shot-name)" · blank line = new paragraph.
 * Inline: **bold**, `code`, [text](/admin/…) or [text](help:slug).
 */
export function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\(((?:\/admin[^)\s]*)|(?:help:[a-z0-9-]+))\)/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const k = out.length;
    if (m[1]) out.push(<strong key={k}>{m[1]}</strong>);
    else if (m[2]) out.push(<code key={k} className="rounded bg-muted px-1 py-0.5 text-[0.9em]">{m[2]}</code>);
    else out.push(<Link key={k} href={m[4].startsWith("help:") ? `/admin/help/${m[4].slice(5)}` : m[4]} className="text-primary underline underline-offset-2">{m[3]}</Link>);
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

type Block =
  | { kind: "h2" | "h3" | "p" | "tip"; text: string }
  | { kind: "ul" | "ol"; items: string[]; sub?: Record<number, string[]> }
  | { kind: "img"; caption: string; name: string };

export function parseHelp(body: string): Block[] {
  const blocks: Block[] = [];
  let para: string[] = [];
  const flush = () => { if (para.length) blocks.push({ kind: "p", text: para.join(" ") }); para = []; };
  for (const raw of body.replace(/\r/g, "").split("\n")) {
    const line = raw.trim();
    const last = blocks.at(-1);
    let m: RegExpMatchArray | null;
    if (!line) { flush(); continue; }
    // An indented "- item" under a list item: a sub-list of that item.
    if ((m = raw.match(/^\s{2,}[-*]\s+(.+)$/)) && (last?.kind === "ul" || last?.kind === "ol") && !para.length) {
      const sub = (last.sub ??= {});
      (sub[last.items.length - 1] ??= []).push(m[1].trim());
      continue;
    }
    if ((m = line.match(/^###\s+(.+)$/))) { flush(); blocks.push({ kind: "h3", text: m[1] }); }
    else if ((m = line.match(/^##\s+(.+)$/))) { flush(); blocks.push({ kind: "h2", text: m[1] }); }
    else if ((m = line.match(/^!\[([^\]]*)\]\(([a-z0-9-]+)\)$/))) { flush(); blocks.push({ kind: "img", caption: m[1], name: m[2] }); }
    else if ((m = line.match(/^>\s*(.+)$/))) { flush(); blocks.push({ kind: "tip", text: m[1] }); }
    else if ((m = line.match(/^[-*]\s+(.+)$/))) { flush(); if (last?.kind === "ul" && !para.length) last.items.push(m[1]); else blocks.push({ kind: "ul", items: [m[1]] }); }
    else if ((m = line.match(/^\d+[.)]\s+(.+)$/))) { flush(); if (last?.kind === "ol") last.items.push(m[1]); else blocks.push({ kind: "ol", items: [m[1]] }); }
    else para.push(line);
  }
  flush();
  return blocks;
}

const subList = (items?: string[]) => items?.length ? <ul className="mt-1.5 list-[circle] space-y-1 pl-5">{items.map((x, k) => <li key={k}>{inline(x)}</li>)}</ul> : null;

export function HelpBody({ body }: { body: string }) {
  return (
    <div className="space-y-4 leading-relaxed" data-testid="help-body">
      {parseHelp(body).map((b, i) => {
        switch (b.kind) {
          case "h2": return <h2 key={i} className="pt-4 text-lg font-semibold">{inline(b.text)}</h2>;
          case "h3": return <h3 key={i} className="pt-2 font-semibold">{inline(b.text)}</h3>;
          case "p": return <p key={i}>{inline(b.text)}</p>;
          case "tip": return <p key={i} className="flex gap-2 rounded-lg border border-primary/20 bg-primary/5 p-3 text-sm"><Lightbulb className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden /><span>{inline(b.text)}</span></p>;
          case "ul": return <ul key={i} className="list-disc space-y-1.5 pl-5">{b.items.map((x, j) => <li key={j}>{inline(x)}{subList(b.sub?.[j])}</li>)}</ul>;
          case "ol": return <ol key={i} className="list-decimal space-y-1.5 pl-5">{b.items.map((x, j) => <li key={j}>{inline(x)}{subList(b.sub?.[j])}</li>)}</ol>;
          case "img": return (
            <figure key={i} className="space-y-1.5">
              {/* eslint-disable-next-line @next/next/no-img-element -- staff-only screenshot served by /admin/help/screens */}
              <img src={`/admin/help/screens/${b.name}`} alt={b.caption} loading="lazy" className="w-full rounded-lg border shadow-sm" data-testid="help-shot" />
              {b.caption && <figcaption className="text-center text-xs text-muted-foreground">{b.caption}</figcaption>}
            </figure>
          );
        }
      })}
    </div>
  );
}
