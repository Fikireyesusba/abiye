import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { AppTerms, TermsApp } from "@/lib/terms/terms";
import { TermsGateView } from "./terms-gate-view";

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
 * Decline signs them out. Every new version the Super Admin publishes asks again. English / Amharic switch.
 */
export function TermsGate({ app, terms, accepted, locale = "en", signOut }: {
  app: TermsApp; terms: AppTerms; accepted: boolean; locale?: "en" | "am"; signOut: () => Promise<void>;
}) {
  return <TermsGateView app={app} terms={terms} accepted={accepted} initial={locale} signOut={signOut} />;
}
