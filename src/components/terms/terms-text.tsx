import { parseLegalText } from "@/content/legal";

/** Terms text: "## Heading" lines start a section; plain text only. */
export function TermsText({ text }: { text: string }) {
  return (
    <div className="space-y-5" data-testid="terms-text">
      {parseLegalText(text).map((section, i) => (
        <section key={i} className="space-y-2">
          {section.heading && <h2 className="text-base font-semibold">{section.heading}</h2>}
          {section.paragraphs.map((p, j) => <p key={j} className="whitespace-pre-line text-sm leading-relaxed text-muted-foreground">{p}</p>)}
        </section>
      ))}
    </div>
  );
}
