"use client";
import { LegalSections } from "@/components/shop/legal-sections";
import { parseLegalText } from "@/content/legal";
import { TermsText } from "./terms-text";
import { TermsLangSwitch, useTermsLang, type TermsLang } from "./terms-lang";

/** A Terms & Agreement version with its English / Amharic switch (Terms pages and the admin preview). */
export function TermsBilingual({ title, body, initial = "en", meta, missingAm, showTitle = true, toc }: {
  title: { en: string; am: string }; body: { en: string; am: string }; initial?: TermsLang; meta?: React.ReactNode;
  /** false when the page shows its own title. */ showTitle?: boolean;
  /** Admin preview: say so when the Amharic text is not written yet. */ missingAm?: string;
  /** The public Terms page: the numbered document with "On this page" (its label). */ toc?: string;
}) {
  const hasAm = !!body.am.trim();
  const [lang, setLang] = useTermsLang(initial, hasAm);
  return (
    <div className="space-y-4" lang={lang === "am" ? "am" : "en"}>
      <header className={toc ? "relative flex flex-wrap items-start justify-end gap-2 [&_[data-testid=terms-lang]]:bg-card [&_[data-testid=terms-lang]]:shadow-sm" : "flex flex-wrap items-start justify-between gap-2"}>
        <div>
          {showTitle && <h1 className="text-lg font-semibold">{(lang === "am" && title.am) || title.en}</h1>}
          {meta}
        </div>
        {hasAm ? <TermsLangSwitch lang={lang} onChange={setLang} /> : missingAm && <span className="text-xs text-muted-foreground" data-testid="terms-no-am">{missingAm}</span>}
      </header>
      {toc ? <LegalSections sections={parseLegalText(lang === "am" ? body.am : body.en)} tocLabel={toc} /> : <TermsText text={lang === "am" ? body.am : body.en} />}
    </div>
  );
}
