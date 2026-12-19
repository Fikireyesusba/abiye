import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LogOut, Store } from "lucide-react";
import { BusinessNav } from "@/components/business/business-nav";
import { AppOpenPing } from "@/components/pwa/app-open-ping";
import { IdleSignOut } from "@/components/security/idle-sign-out";
import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/sonner";
import { TermsGate, getPendingTerms } from "@/components/terms/terms-gate";
import { signOut } from "@/lib/auth/actions";
import { requireAdmin } from "@/lib/auth/guards";
import { deliveryMonitorSoon } from "@/lib/telegram/dispatch";
import { staffAppMetadata } from "@/lib/security/app-meta";
import { IDLE_MINUTES } from "@/lib/security/idle";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AppLangProvider, AppLangSwitch } from "@/components/app-lang/app-lang";
import { getAppLang } from "@/lib/i18n/app-lang";
import { getSiteSettings } from "@/lib/catalog/settings";
import { makeT } from "@/lib/i18n/app-text";
import { IdentityBanner } from "@/components/identity/identity-banner";
import { AppProfileCircle } from "@/components/identity/app-profile-circle";
import { IdentityPanel } from "@/components/identity/identity-panel";
import { identityAppText } from "@/lib/identity/app-text";
import { getMyIdentity, myPhotoUrl } from "@/lib/identity/state";

const BASE_METADATA: Metadata = {
  title: { default: "Orders", template: "%s · Abiye Business" },
  robots: { index: false, follow: false },
};
export async function generateMetadata(): Promise<Metadata> {
  return staffAppMetadata(BASE_METADATA);
}

/** Abiye Business app shell (partner shops, phone-first). Every page and action checks partner.own again. */
export default async function BusinessLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireAdmin();
  await deliveryMonitorSoon();
  if (!ctx.permissions.has("partner.own")) redirect("/admin");
  // Terms & Agreement not accepted (first time or a new version): only the terms, nothing of the app.
  const lang = await getAppLang();
  const amharicOn = (await getSiteSettings()).languages.shop;
  const t = makeT(lang);
  const terms = ctx.role !== "super_admin" ? await getPendingTerms("shop") : null;
  if (terms) return <TermsGate app="shop" terms={terms.terms} accepted={terms.accepted} locale={lang} signOut={signOut} />;
  // Identity not verified and the days are over: only the verification screen (the shop's data stays closed).
  const identity = await getMyIdentity();
  if (identity?.blocked) {
    return (
      <AppLangProvider lang={lang}>
      <div className="min-h-screen bg-muted/30">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b bg-background/95 px-4 backdrop-blur">
          <Store className="size-5 text-primary" aria-hidden />
          <span className="min-w-0 flex-1 truncate font-semibold">{t("Verify your identity")}</span>
          {amharicOn && <AppLangSwitch />}
          <form action={signOut}>
            <Button type="submit" variant="ghost" size="icon" aria-label={t("Sign out")}><LogOut className="size-4" /></Button>
          </form>
        </header>
        <main className="mx-auto w-full max-w-xl p-4" data-testid="identity-gate">
          <IdentityPanel me={identity} photoUrl={await myPhotoUrl(identity.photo_path)} text={identityAppText(t, "shop")} locale={lang} />
        </main>
        <Toaster />
      </div>
      </AppLangProvider>
    );
  }
  const supabase = await createSupabaseServerClient();
  const [{ data, error }, { data: ticketsUnread }] = await Promise.all([supabase.rpc("partner_me"), supabase.rpc("partner_ticket_unread")]);
  const me = (data ?? {}) as { shop?: string; city?: string; incoming?: number; at_shop?: number; sells?: boolean; products_pending?: number; to_prepare?: number };
  return (
    <AppLangProvider lang={lang}>
    <div className="min-h-screen bg-muted/30 pb-20">
      <AppOpenPing account={ctx.userId} />
      <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b bg-background/95 px-4 backdrop-blur">
        <AppProfileCircle me={identity} photoUrl={await myPhotoUrl(identity?.photo_path)} href="/business/verification"
          verifyLabel={t("Verify")} verifyAria={t("Verify your identity")} fallback={<Store className="size-5 text-primary" aria-hidden />} />
        <span className="min-w-0 flex-1 leading-tight">
          <span className="block truncate font-semibold" data-testid="business-shop">{me.shop ?? "Abiye Business"}</span>
          <span className="block truncate text-xs text-muted-foreground">{ctx.fullName}{me.city ? ` · ${me.city}` : ""}</span>
        </span>
        {amharicOn && <AppLangSwitch />}
        <form action={signOut}>
          <Button type="submit" variant="ghost" size="icon" aria-label={t("Sign out")}><LogOut className="size-4" /></Button>
        </form>
      </header>
      <IdentityBanner me={identity} href="/business/verification" locale={lang} text={{
        due: t("Verify your identity (selfie and ID) by {date} to keep using Abiye Business."),
        blocked: t("Verify your identity to use Abiye Business."),
        pending: t("Your identity check is waiting for review."),
        action: t("Verify now"),
      }} />
      <main className="mx-auto w-full max-w-xl p-4">
        {error ? (
          <p className="rounded-xl border bg-card p-6 text-center text-muted-foreground" data-testid="no-shop">
            {t("Your account is not linked to an open partner shop. Please contact the Abiye office.")}
          </p>
        ) : children}
      </main>
      <BusinessNav waiting={Number(me.incoming ?? 0) + Number(me.at_shop ?? 0) + Number(me.to_prepare ?? 0)} sells={!!me.sells} productsPending={Number(me.products_pending ?? 0)} tickets={Number(ticketsUnread ?? 0)} />
      <Toaster />
      <IdleSignOut minutes={IDLE_MINUTES.courier} kind="admin" warning={{ text: t("You will be signed out in 1 minute because of inactivity."), stay: t("Stay signed in") }} />
    </div>
    </AppLangProvider>
  );
}
