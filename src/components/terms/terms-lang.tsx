"use client";
import { useState } from "react";
import { cn } from "@/lib/utils";

export type TermsLang = "en" | "am";

/** English / አማርኛ switch for the Terms & Agreement (shown only when the Amharic text exists). */
export function TermsLangSwitch({ lang, onChange }: { lang: TermsLang; onChange: (l: TermsLang) => void }) {
  return (
    <div className="inline-flex rounded-full border p-0.5 text-xs" role="group" aria-label="Language / ቋንቋ" data-testid="terms-lang">
      {(["en", "am"] as const).map((l) => (
        <button key={l} type="button" onClick={() => onChange(l)} aria-pressed={lang === l} data-testid={`terms-lang-${l}`}
          className={cn("rounded-full px-3 py-1", lang === l ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}>
          {l === "en" ? "English" : "አማርኛ"}
        </button>
      ))}
    </div>
  );
}

/** Keeps the chosen language; falls back to English when there is no Amharic text. */
export function useTermsLang(initial: TermsLang, hasAmharic: boolean) {
  const [lang, setLang] = useState<TermsLang>(hasAmharic ? initial : "en");
  return [hasAmharic ? lang : "en", setLang] as const;
}
