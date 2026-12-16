"use client";
import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { AppTerms } from "@/lib/terms/terms";
import { TermsAccept } from "./terms-accept";
import { TermsText } from "./terms-text";
import { TermsLangSwitch, useTermsLang, type TermsLang } from "./terms-lang";

const TEXT = {
  en: {
    intro: "To use the app you must read and accept these terms.", check: "I have read and accept these terms", accept: "Accept and continue", version: "Version",
    updated: "The terms have changed. Please read and accept the new version to keep using the app.",
    decline: "Decline and sign out", declineNote: "If you do not accept, you are signed out and cannot use the app.",
  },
  am: {
    intro: "መተግበሪያውን ለመጠቀም እነዚህን ውሎች አንብበው መቀበል አለብዎት።", check: "እነዚህን ውሎች አንብቤ ተቀብያለሁ", accept: "ተቀበል እና ቀጥል", version: "ስሪት",
    updated: "ውሎቹ ተቀይረዋል። መተግበሪያውን መጠቀም ለመቀጠል እባክዎ አዲሱን ስሪት ያንብቡ እና ይቀበሉ።",
    decline: "አልቀበልም — ውጣ", declineNote: "ካልተቀበሉ ከመለያዎ ይወጣሉ፤ መተግበሪያውን መጠቀም አይችሉም።",
  },
};

/** The must-accept screen, in English or Amharic (switch at the top). */
export function TermsGateView({ app, terms, accepted, initial, signOut }: {
  app: string; terms: AppTerms; accepted: boolean; initial: TermsLang; signOut: () => Promise<void>;
}) {
  const [lang, setLang] = useTermsLang(initial, !!terms.body_am?.trim());
  const L = TEXT[lang];
  return (
    <div className="flex min-h-[100dvh] items-stretch justify-center bg-muted/40 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="terms-title" data-testid="terms-gate" lang={lang}>
      <div className="flex max-h-[100dvh] w-full max-w-2xl flex-col bg-background shadow-xl sm:max-h-[92vh] sm:rounded-2xl sm:border">
        <header className="border-b p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h1 id="terms-title" className="text-lg font-semibold">{(lang === "am" && terms.title_am) || terms.title_en}</h1>
            {terms.body_am?.trim() && <TermsLangSwitch lang={lang} onChange={setLang} />}
          </div>
          <p className="text-xs text-muted-foreground">{L.version} {terms.version}</p>
          <p className="mt-2 text-sm" data-testid={accepted ? "terms-updated" : "terms-intro"}>{accepted ? L.updated : L.intro}</p>
        </header>
        <div className="flex-1 overflow-y-auto p-4"><TermsText text={lang === "am" ? terms.body_am : terms.body_en} /></div>
        <TermsAccept app={app} version={terms.version} check={L.check} accept={L.accept} />
        <form action={signOut} className="border-t px-4 pt-3 pb-4 text-center">
          <Button type="submit" variant="ghost" className="w-full text-muted-foreground" data-testid="terms-decline"><LogOut aria-hidden /> {L.decline}</Button>
          <p className="mt-1 text-xs text-muted-foreground">{L.declineNote}</p>
        </form>
      </div>
    </div>
  );
}
