import { cn } from "@/lib/utils";

export interface LegalSection { heading: string | null; paragraphs: string[] }

/**
 * Privacy / Terms text as a readable document: "On this page" (headed sections, sticky on laptops) and the sections in
 * one card, each heading numbered. Plain text only; lines starting with "- " become a list.
 */
export function LegalSections({ sections, tocLabel, className }: { sections: LegalSection[]; tocLabel: string; className?: string }) {
  let n = 0;
  const numbered = sections.map((s) => ({ ...s, n: s.heading ? ++n : 0 }));
  const toc = numbered.filter((s) => s.heading);
  return (
    <div className={cn("grid gap-6 lg:grid-cols-[230px_1fr] lg:gap-10", className)} data-testid="legal-sections">
      {toc.length > 1 && (
        <nav aria-label={tocLabel} className="lg:sticky lg:top-24 lg:self-start">
          <details className="group rounded-2xl border bg-card p-4 shadow-sm lg:open:p-5" open>
            <summary className="cursor-pointer list-none text-xs font-semibold tracking-wider text-muted-foreground uppercase marker:hidden lg:pointer-events-none">
              {tocLabel}
            </summary>
            <ol className="mt-3 space-y-1 text-sm">
              {toc.map((s) => (
                <li key={s.n}>
                  <a href={`#section-${s.n}`} className="flex gap-2 rounded-lg px-2 py-1.5 text-muted-foreground transition hover:bg-muted hover:text-foreground">
                    <span className="w-5 shrink-0 text-xs leading-5 font-semibold text-primary tabular-nums">{String(s.n).padStart(2, "0")}</span>
                    <span className="min-w-0">{s.heading}</span>
                  </a>
                </li>
              ))}
            </ol>
          </details>
        </nav>
      )}
      <div className={cn("divide-y rounded-2xl border bg-card shadow-sm", toc.length <= 1 && "lg:col-span-2")}>
        {numbered.map((s, i) => (
          <section key={i} id={s.n ? `section-${s.n}` : undefined} className="scroll-mt-24 space-y-3 p-5 sm:p-8">
            {s.heading && (
              <h2 className="flex items-center gap-3 text-lg font-semibold sm:text-xl">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary tabular-nums">{s.n}</span>
                {s.heading}
              </h2>
            )}
            {s.paragraphs.map((p, j) => {
              const lines = p.split("\n").map((l) => l.trim()).filter(Boolean);
              if (lines.length > 1 && lines.every((l) => /^[-•*]\s+/.test(l))) {
                return <ul key={j} className="list-disc space-y-1.5 pl-5 leading-relaxed text-muted-foreground marker:text-primary sm:pl-16">{lines.map((l, k) => <li key={k}>{l.replace(/^[-•*]\s+/, "")}</li>)}</ul>;
              }
              return <p key={j} className={cn("leading-relaxed whitespace-pre-line text-muted-foreground", s.heading && "sm:pl-11")}>{p}</p>;
            })}
          </section>
        ))}
      </div>
    </div>
  );
}
