import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LogOut, Truck } from "lucide-react";
import { ActionForm } from "@/components/admin/action-form";
import { CourierNav } from "@/components/courier/courier-nav";
import { CourierRinger } from "@/components/courier/ringer";
import { publicImageUrl } from "@/lib/storage";
import Link from "next/link";
import { AppOpenPing } from "@/components/pwa/app-open-ping";
import { IdleSignOut } from "@/components/security/idle-sign-out";
import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/sonner";
import { TermsGate, getPendingTerms } from "@/components/terms/terms-gate";
import { signOut } from "@/lib/auth/actions";
import { requireAdmin } from "@/lib/auth/guards";
import { deliveryMonitorSoon } from "@/lib/telegram/dispatch";
import { setDuty } from "@/lib/courier/actions";
import { LocationTracker } from "@/components/courier/location-tracker";
import { staffAppMetadata } from "@/lib/security/app-meta";
import { IDLE_MINUTES } from "@/lib/security/idle";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AppLangProvider, AppLangSwitch } from "@/components/app-lang/app-lang";
import { getAppLang } from "@/lib/i18n/app-lang";
import { getSiteSettings } from "@/lib/catalog/settings";
import { makeT } from "@/lib/i18n/app-text";
import { IdentityBanner } from "@/components/identity/identity-banner";
import { AppProfileCircle } from "@/components/identity/app-profile-circle";
import { getMyIdentity, myPhotoUrl } from "@/lib/identity/state";

const BASE_METADATA: Metadata = {
  title: { default: "Jobs", template: "%s · Abiye Courier" },
  robots: { index: false, follow: false },
};
export async function generateMetadata(): Promise<Metadata> {
  return staffAppMetadata(BASE_METADATA);
}

/** Courier app shell (phone-first): header with on-duty switch, bottom tabs. Every page and action checks deliveries.own again. */
export default async function CourierLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireAdmin();
  await deliveryMonitorSoon();
  if (!ctx.permissions.has("deliveries.own")) redirect("/admin");
  // Terms & Agreement not accepted (first time or a new version): only the terms, nothing of the app.
  const lang = await getAppLang();
  const amharicOn = (await getSiteSettings()).languages.courier;
  const t = makeT(lang);
  const terms = ctx.role !== "super_admin" ? await getPendingTerms("courier") : null;
  if (terms) return <TermsGate app="courier" terms={terms.terms} accepted={terms.accepted} locale={lang} signOut={signOut} />;
  const supabase = await createSupabaseServerClient();
  const [{ data }, { data: ticketsUnread }, identity] = await Promise.all([supabase.rpc("courier_me"), supabase.rpc("partner_ticket_unread"), getMyIdentity()]);
  const me = (data ?? {}) as { on_duty?: boolean; unread?: number; latest_unread_assigned?: number | null; ringtone_path?: string | null };
  const onDuty = !!me.on_duty;
  return (
    <AppLangProvider lang={lang}>
    <div className="min-h-screen bg-muted/30 pb-20">
      <AppOpenPing account={ctx.userId} />
      <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b bg-background/95 px-4 backdrop-blur">
        <AppProfileCircle me={identity} photoUrl={await myPhotoUrl(identity?.photo_path)} href="/courier/verification"
          verifyLabel={t("Verify")} verifyAria={t("Verify your identity")} fallback={<Truck className="size-5 text-primary" aria-hidden />} />
        <span className="min-w-0 flex-1 leading-tight">
          <span className="block truncate font-semibold">{ctx.fullName}</span>
          <span className={`block truncate text-xs ${onDuty ? "text-success" : "text-muted-foreground"}`} data-testid="duty-status">
            {onDuty ? `● ${t("On duty")}` : `○ ${t("Off duty")}`}
          </span>
        </span>
        {onDuty ? <ActionForm action={setDuty} hidden={{ on: "false" }} submitLabel="Go off duty" size="sm" variant="outline" className="space-y-0" />
          : <Button asChild size="sm"><Link href="/courier/duty">{t("Start work")}</Link></Button>}
        {amharicOn && <AppLangSwitch />}
        <form action={signOut}>
          <Button type="submit" variant="ghost" size="icon" aria-label={t("Sign out")}><LogOut className="size-4" /></Button>
        </form>
      </header>
      {onDuty && <LocationTracker text={{
        on: t("Location on — you get the deliveries closest to you."),
        title: t("Turn on location to keep working"),
        denied: t("Location is blocked for this app. Allow location in your phone's settings, then press Try again. Location is required while you are on duty."),
        off: t("Your location is not available. Turn on location (GPS) and press Try again. Location is required while you are on duty."),
        allow: t("Try again"),
      }} offDuty={<ActionForm action={setDuty} hidden={{ on: "false" }} submitLabel="Go off duty" variant="outline" className="space-y-0 [&_button]:w-full" />} />}
      <IdentityBanner me={identity} href="/courier/verification" text={{ blocked: t("Verify your identity to go on duty and take deliveries."), action: t("Verify now") }} />
      <main className="mx-auto w-full max-w-xl p-4">{children}</main>
      <CourierNav unread={Number(me.unread ?? 0)} tickets={Number(ticketsUnread ?? 0)} />
      <CourierRinger latestAssigned={me.latest_unread_assigned ?? null} ringtoneUrl={publicImageUrl("app-sounds", me.ringtone_path)} />
      <Toaster />
      <IdleSignOut minutes={IDLE_MINUTES.courier} kind="admin" warning={{ text: t("You will be signed out in 1 minute because of inactivity."), stay: t("Stay signed in") }} />
    </div>
    </AppLangProvider>
  );
}
