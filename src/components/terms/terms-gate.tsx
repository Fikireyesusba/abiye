import { getSiteSettings } from "@/lib/catalog/settings";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { AppTerms, TermsApp } from "@/lib/terms/terms";
import { TermsGateView } from "./terms-gate-view";

export type PendingTerms = {
  terms: AppTerms;
  /** An earlier version was accepted (the text says the terms have changed). */
  accepted: boolean;
  /** The current terms are already accepted: only the privacy policy is asked. */
  termsDone: boolean;
  /** The privacy policy (never accepted yet), or null. */
  privacy: { en: string; am: string } | null;
};

/**
 * What the signed-in person still has to accept in this app: the current terms and/or the privacy policy (0188).
 * null = nothing to accept. Before the 0188 database update the privacy part is skipped.
 */
export async function getPendingTerms(app: TermsApp): Promise<PendingTerms | null> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.rpc("terms_to_accept", { p_app: app });
  let terms = (data as unknown as AppTerms | null) ?? null;
  const { count: privacyCount, error: privacyError } = await supabase.from("privacy_acceptances").select("user_id", { count: "exact", head: true });
  const needsPrivacy = !privacyError && (privacyCount ?? 0) === 0;
  if (!terms && !needsPrivacy) return null;
  const termsDone = !terms;
  if (!terms) {
    // Terms already accepted: show the current version alongside (nothing to accept if none is published).
    const { data: current } = await supabase.from("app_terms").select("version, title_en, title_am, body_en, body_am, published_at")
      .eq("app", app).order("version", { ascending: false }).limit(1).maybeSingle();
    if (!current) return null;
    terms = current as AppTerms;
  }
  const { count } = await supabase.from("terms_acceptances").select("version", { count: "exact", head: true }).eq("app", app);
  const legal = needsPrivacy ? (await getSiteSettings()).legal.privacy : null;
  return { terms, accepted: (count ?? 0) > 0, termsDone, privacy: legal ? { en: legal.en ?? "", am: legal.am ?? "" } : null };
}

/**
 * Shown INSTEAD of the app (the layout renders nothing else) until the person accepts the current version.
 * Decline signs them out. Every new version the Super Admin publishes asks again. English / Amharic switch.
 */
export function TermsGate({ app, pending, locale = "en", signOut }: {
  app: TermsApp; pending: PendingTerms; locale?: "en" | "am"; signOut: () => Promise<void>;
}) {
  return <TermsGateView app={app} pending={pending} initial={locale} signOut={signOut} />;
}
