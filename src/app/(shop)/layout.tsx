import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { IdleSignOut } from "@/components/security/idle-sign-out";
import { IDLE_MINUTES } from "@/lib/security/idle";
import { InstallBanner } from "@/components/pwa/pwa";
import { PushClaim } from "@/components/pwa/push-claim";
import { AppOpenPing } from "@/components/pwa/app-open-ping";
import { getCustomerUser } from "@/lib/account/session";
import { RatePrompt } from "@/components/shop/rate-ticket";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { CartSync } from "@/components/shop/cart-sync";
import { SiteFooter } from "@/components/shop/site-footer";
import { VisitorFiki } from "@/components/fikir/visitor-fiki";
import { SiteHeader } from "@/components/shop/site-header";
import { NavMemory } from "@/components/shop/nav-memory";
import { SiteTopHeight } from "@/components/shop/site-top-height";
import { Suspense } from "react";
import { AnnouncementBar } from "@/components/shop/landing";
import { Toaster } from "@/components/ui/sonner";
import { EmailCheckGate } from "@/components/email-check/email-check-gate";
import { getEmailCheck } from "@/lib/account/email-check";
import { TermsGate, getPendingTerms } from "@/components/terms/terms-gate";
import { signOutCustomer } from "@/lib/account/actions";
import { getSiteSettings } from "@/lib/catalog/settings";
import type { Locale } from "@/i18n/config";

export async function generateMetadata(): Promise<Metadata> {
  const [s, locale] = await Promise.all([getSiteSettings(), getLocale() as Promise<Locale>]);
  const name = s.business.name[locale] || s.business.name.en;
  return {
    title: { absolute: name, template: `%s · ${name}` },
    description: s.business.tagline[locale] || s.business.tagline.en,
    metadataBase: process.env.APP_URL ? new URL(process.env.APP_URL) : undefined,
    openGraph: { siteName: name, type: "website", locale: locale === "am" ? "am_ET" : "en_US" },
  };
}

export default async function ShopLayout({ children }: LayoutProps<"/">) {
  const [t, viewer, locale, settings] = await Promise.all([getTranslations("account"), getCustomerUser(), getLocale() as Promise<Locale>, getSiteSettings()]);
  // A resolved / closed ticket not rated yet: ask for 1–5 stars (RLS: own tickets, closed ones for 24 h).
  // New accounts wait for approval: shown on every page (they can browse and use Support meanwhile).
  const { data: approval } = viewer
    ? await (await createSupabaseServerClient()).from("customer_accounts").select("approval_status").eq("id", viewer.id).maybeSingle()
    : { data: null };
  const pending = approval?.approval_status === "pending";
  // 0192: every account verifies an email once (phone accounts add one): only that screen until done.
  const emailCheck = viewer ? await getEmailCheck() : null;
  if (emailCheck) {
    return (
      <>
        <IdleSignOut minutes={IDLE_MINUTES.customer} kind="customer" warning={{ text: t("idleWarning"), stay: t("idleStay") }} />
        <EmailCheckGate email={emailCheck.email} phoneAccount={emailCheck.phoneAccount} locale={locale === "am" ? "am" : "en"} signOut={signOutCustomer} />
      </>
    );
  }
  // Terms & Agreement not accepted (first time or a new version): only the terms, nothing of the app.
  const terms = viewer ? await getPendingTerms("customer") : null;
  if (terms) {
    return (
      <>
        <IdleSignOut minutes={IDLE_MINUTES.customer} kind="customer" warning={{ text: t("idleWarning"), stay: t("idleStay") }} />
        <TermsGate app="customer" pending={terms} locale={locale === "am" ? "am" : "en"} signOut={signOutCustomer} />
      </>
    );
  }
  // Rating pop-up: the latest answered ticket without stars (closed ones for 24 h — the ticket itself has already left the app).
  const toRate = viewer
    ? ((await (await createSupabaseServerClient()).rpc("customer_ticket_to_rate")).data as { id: string; number: string } | null)
    : null;
  return (
    <>
      <IdleSignOut minutes={IDLE_MINUTES.customer} kind="customer" warning={{ text: t("idleWarning"), stay: t("idleStay") }} />
      {/* The promotion bar stays on screen with the header while scrolling. */}
      <div className="sticky top-0 z-40" data-testid="site-top">
        <AnnouncementBar s={settings} locale={locale} />
        <SiteHeader />
      </div>
      <Suspense><NavMemory /></Suspense>
      <SiteTopHeight />
      {pending && (
        <div role="status" className="border-b border-warning/40 bg-warning/10 px-4 py-3 text-sm" data-testid="account-pending">
          <div className="mx-auto">
            <strong>{t("pendingTitle")}</strong> {t("pendingText")}
          </div>
        </div>
      )}
      <main id="main" className="flex flex-1 flex-col">
        {children}
      </main>
      <SiteFooter />
      {/* Visitors: the "Ask Fiki" button in the bottom-right corner on every page (the only place Fiki is shown on the
          website; public help articles only, no tickets). Hidden when signed in or Fiki is off. */}
      <VisitorFiki next="/support" floating />
      <Toaster />
      <CartSync />
      <InstallBanner />
      <PushClaim />
      <AppOpenPing account={viewer?.id ?? ""} />
      <RatePrompt ticket={toRate ? { id: toRate.id, number: toRate.number } : null} />
    </>
  );
}
