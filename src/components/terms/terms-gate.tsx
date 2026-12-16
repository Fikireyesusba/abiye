import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { AppTerms, TermsApp } from "@/lib/terms/terms";
import { TermsText } from "./terms-text";
import { TermsAccept } from "./terms-accept";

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

/** The app's current terms (and whether an earlier version was accepted) if the signed-in person has not accepted them yet (null = nothing to accept). */
export async function getPendingTerms(app: TermsApp): Promise<{ terms: AppTerms; accepted: boolean } | null> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.rpc("terms_to_accept", { p_app: app });
  const terms = (data as unknown as AppTerms | null) ?? null;
  if (!terms) return null;
  // Accepted an earlier version: the text says the terms have changed.
  const { count } = await supabase.from("terms_acceptances").select("version", { count: "exact", head: true }).eq("app", app);
  return { terms, accepted: (count ?? 0) > 0 };
}

/**
 * Shown INSTEAD of the app (the layout renders nothing else) until the person accepts the current version.
 * Decline signs them out. Every new version the Super Admin publishes asks again.
 */
export function TermsGate({ app, terms, accepted, locale = "en", signOut }: {
  app: TermsApp; terms: AppTerms; accepted: boolean; locale?: "en" | "am"; signOut: () => Promise<void>;
}) {
  const L = TEXT[locale];
  const title = (locale === "am" && terms.title_am) || terms.title_en;
  const body = (locale === "am" && terms.body_am) || terms.body_en;
  return (
    <div className="flex min-h-[100dvh] items-stretch justify-center bg-muted/40 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="terms-title" data-testid="terms-gate">
      <div className="flex max-h-[100dvh] w-full max-w-2xl flex-col bg-background shadow-xl sm:max-h-[92vh] sm:rounded-2xl sm:border">
        <header className="border-b p-4">
          <h1 id="terms-title" className="text-lg font-semibold">{title}</h1>
          <p className="text-xs text-muted-foreground">{L.version} {terms.version}</p>
          <p className="mt-2 text-sm" data-testid={accepted ? "terms-updated" : "terms-intro"}>{accepted ? L.updated : L.intro}</p>
        </header>
        <div className="flex-1 overflow-y-auto p-4"><TermsText text={body} /></div>
        <TermsAccept app={app} version={terms.version} check={L.check} accept={L.accept} />
        <form action={signOut} className="border-t px-4 pt-3 pb-4 text-center">
          <Button type="submit" variant="ghost" className="w-full text-muted-foreground" data-testid="terms-decline"><LogOut aria-hidden /> {L.decline}</Button>
          <p className="mt-1 text-xs text-muted-foreground">{L.declineNote}</p>
        </form>
      </div>
    </div>
  );
}
