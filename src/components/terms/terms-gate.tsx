import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { AppTerms, TermsApp } from "@/lib/terms/terms";
import { TermsText } from "./terms-text";
import { TermsAccept } from "./terms-accept";

const TEXT = {
  en: { intro: "Please read and accept to continue using the app.", check: "I have read and accept these terms", accept: "Accept and continue", version: "Version" },
  am: { intro: "መተግበሪያውን መጠቀም ለመቀጠል እባክዎ ያንብቡ እና ይቀበሉ።", check: "እነዚህን ውሎች አንብቤ ተቀብያለሁ", accept: "ተቀበል እና ቀጥል", version: "ስሪት" },
};

/** Signed-in people must accept the app's current terms (if the Super Admin published any) before using it. */
export async function TermsGate({ app, locale = "en" }: { app: TermsApp; locale?: "en" | "am" }) {
  const { data } = await (await createSupabaseServerClient()).rpc("terms_to_accept", { p_app: app });
  const t = data as unknown as AppTerms | null;
  if (!t) return null;
  const L = TEXT[locale];
  const title = (locale === "am" && t.title_am) || t.title_en;
  const body = (locale === "am" && t.body_am) || t.body_en;
  return (
    <div className="fixed inset-0 z-[100] flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="terms-title" data-testid="terms-gate">
      <div className="flex max-h-[100dvh] w-full max-w-2xl flex-col rounded-t-2xl bg-background shadow-xl sm:max-h-[90vh] sm:rounded-2xl">
        <header className="border-b p-4">
          <h1 id="terms-title" className="text-lg font-semibold">{title}</h1>
          <p className="text-xs text-muted-foreground">{L.version} {t.version} · {L.intro}</p>
        </header>
        <div className="flex-1 overflow-y-auto p-4"><TermsText text={body} /></div>
        <TermsAccept app={app} version={t.version} check={L.check} accept={L.accept} />
      </div>
    </div>
  );
}
