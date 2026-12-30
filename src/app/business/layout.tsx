import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LogOut, Store } from "lucide-react";
import { BusinessMenu } from "@/components/business/business-menu";
import { helpUrl } from "@/lib/fikir/links";
import { AppOpenPing } from "@/components/pwa/app-open-ping";
import { IdleSignOut } from "@/components/security/idle-sign-out";
import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/sonner";
import { EmailCheckGate } from "@/components/email-check/email-check-gate";
import { getEmailCheck } from "@/lib/account/email-check";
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
import { IdentityPanel } from "@/components/identity/identity-panel";
import { identityAppText } from "@/lib/identity/app-text";
import { getMyIdentity, myPhotoUrl } from "@/lib/identity/state";
import { NewOrderRinger } from "@/components/business/new-order-ringer";
import { publicImageUrl } from "@/lib/storage";

const BASE_METADATA: Metadata = {
  title: { default: "Orders", template: "%s · Abiye Business" },
  robots: { index: false, follow: false },
};
export async function generateMetadata(): Promise<Metadata> {
  return staffAppMetadata(BASE_METADATA);
}

/**
 * Abiye Business app shell (partner shops, phone-first, like the customer app): ☰ top left opens the side menu (profile +
 * every section once); Home is Orders. Every page and action checks partner.own again.
 */
export default async function BusinessLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireAdmin();
  await deliveryMonitorSoon();
  if (!ctx.permissions.has("partner.own")) redirect("/admin");
  // Terms & Agreement not accepted (first time or a new version): only the terms, nothing of the app.
  const lang = await getAppLang();
  const amharicOn = (await getSiteSettings()).languages.shop;
  const t = makeT(lang);
  // 0192: a verified email first (every account, once).
  const emailCheck = ctx.role !== "super_admin" ? await getEmailCheck() : null;
  if (emailCheck) return <EmailCheckGate email={emailCheck.email} phoneAccount={emailCheck.phoneAccount} locale={lang} signOut={signOut} />;
  const terms = ctx.role !== "super_admin" ? await getPendingTerms("shop") : null;
  if (terms) return <TermsGate app="shop" pending={terms} locale={lang} signOut={signOut} />;
  // Identity not verified and the days are over: only the verification screen (the shop's data stays closed).
  const identity = await getMyIdentity();
  if (identity?.blocked) {
    return (
      <AppLangProvider lang={lang}>
      <div className="app-surface min-h-screen">
        <header className="app-header sticky top-0 z-30 flex h-14 items-center gap-3 border-b bg-background/80 px-4 backdrop-blur-md">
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
  const [{ data, error }, { data: ticketsUnread }, { data: signalData }, { data: soundsData }] = await Promise.all([supabase.rpc("partner_me"), supabase.rpc("partner_ticket_unread"),
    supabase.rpc("merchant_new_order_signal"), supabase.rpc("app_sounds")]);
  const signal = (signalData ?? {}) as { latest?: number | null; count?: number };
  const me = (data ?? {}) as { shop?: string; city?: string; incoming?: number; at_shop?: number; sells?: boolean; products_pending?: number; to_prepare?: number;
    is_owner?: boolean; member_id?: string | null; full_name?: string | null };
  return (
    <AppLangProvider lang={lang}>
    <div className="app-surface min-h-screen">
      <AppOpenPing account={ctx.userId} />
      <header className="app-header sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-background/80 px-4 backdrop-blur-md">
        <BusinessMenu amharic={amharicOn} signOut={signOut} helpHref={helpUrl("shop")} sells={!!me.sells} owner={me.is_owner === true}
          waiting={Number(me.incoming ?? 0) + Number(me.at_shop ?? 0) + Number(me.to_prepare ?? 0)} productsPending={Number(me.products_pending ?? 0)} tickets={Number(ticketsUnread ?? 0)}
          person={{ name: me.full_name || ctx.fullName, subtitle: me.shop ?? null, photoUrl: await myPhotoUrl(identity?.photo_path),
            verifyHref: identity?.required ? "/business/verification" : null, detailsHref: "/business/account" }} />
        <span className="min-w-0 flex-1 leading-tight">
          <span className="block truncate font-semibold" data-testid="business-shop">{me.shop ?? "Abiye Business"}</span>
          {me.city && <span className="block truncate text-xs text-muted-foreground">{me.city}</span>}
        </span>
      </header>
      <IdentityBanner me={identity} href="/business/verification" text={{ blocked: t("Verify your identity to use Abiye Business."), action: t("Verify now") }} />
      <main className="mx-auto w-full max-w-xl p-4 pb-10">
        {error ? (
          <p className="rounded-xl border bg-card p-6 text-center text-muted-foreground" data-testid="no-shop">
            {t("Your account is not linked to an open partner shop. Please contact the Abiye office.")}
          </p>
        ) : children}
      </main>
      {!error && me.sells && <NewOrderRinger latest={signal.latest ?? null} count={Number(signal.count ?? 0)}
        soundUrl={publicImageUrl("app-sounds", (soundsData as { shop_new_order?: string | null } | null)?.shop_new_order)} />}
      <Toaster />
      <IdleSignOut minutes={IDLE_MINUTES.courier} kind="admin" warning={{ text: t("You will be signed out in 1 minute because of inactivity."), stay: t("Stay signed in") }} />
    </div>
    </AppLangProvider>
  );
}
