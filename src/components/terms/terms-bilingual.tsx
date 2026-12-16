"use client";
import { TermsText } from "./terms-text";
import { TermsLangSwitch, useTermsLang, type TermsLang } from "./terms-lang";

/** A Terms & Agreement version with its English / Amharic switch (Terms pages and the admin preview). */
export function TermsBilingual({ title, body, initial = "en", meta, missingAm, showTitle = true }: {
  title: { en: string; am: string }; body: { en: string; am: string }; initial?: TermsLang; meta?: React.ReactNode;
  /** false when the page shows its own title. */ showTitle?: boolean;
  /** Admin preview: say so when the Amharic text is not written yet. */ missingAm?: string;
}) {
  const hasAm = !!body.am.trim();
  const [lang, setLang] = useTermsLang(initial, hasAm);
  return (
    <div className="space-y-4" lang={lang === "am" ? "am" : "en"}>
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div>
          {showTitle && <h1 className="text-lg font-semibold">{(lang === "am" && title.am) || title.en}</h1>}
          {meta}
        </div>
        {hasAm ? <TermsLangSwitch lang={lang} onChange={setLang} /> : missingAm && <span className="text-xs text-muted-foreground" data-testid="terms-no-am">{missingAm}</span>}
      </header>
      <TermsText text={lang === "am" ? body.am : body.en} />
    </div>
  );
}
