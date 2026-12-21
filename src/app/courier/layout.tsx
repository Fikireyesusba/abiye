import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ActionForm } from "@/components/admin/action-form";
import { CourierMenu } from "@/components/courier/courier-menu";
import { CourierRinger } from "@/components/courier/ringer";
import { publicImageUrl } from "@/lib/storage";
import { helpUrl } from "@/lib/fikir/links";
import { AppOpenPing } from "@/components/pwa/app-open-ping";
import { IdleSignOut } from "@/components/security/idle-sign-out";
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
import { AppLangProvider } from "@/components/app-lang/app-lang";
import { getAppLang } from "@/lib/i18n/app-lang";
import { getSiteSettings } from "@/lib/catalog/settings";
import { makeT } from "@/lib/i18n/app-text";
import { IdentityBanner } from "@/components/identity/identity-banner";
import { getMyIdentity, myPhotoUrl } from "@/lib/identity/state";

const BASE_METADATA: Metadata = {
  title: { default: "Jobs", template: "%s · Abiye Courier" },
  robots: { index: false, follow: false },
};
export async function generateMetadata(): Promise<Metadata> {
  return staffAppMetadata(BASE_METADATA);
}

/**
 * Courier app shell (phone-first, like the customer app): ☰ top left opens the side menu (profile + every section once),
 * the duty state on the right. Start work / Go off duty live only on Home (the map). Every page and action checks deliveries.own again.
 */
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
  const me = (data ?? {}) as { on_duty?: boolean; unread?: number; latest_unread_assigned?: number | null; ringtone_path?: string | null; member_id?: string | null; full_name?: string | null };
  const onDuty = !!me.on_duty;
  return (
    <AppLangProvider lang={lang}>
    <div className="min-h-screen bg-muted/30">
      <AppOpenPing account={ctx.userId} />
      <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-background/95 px-4 backdrop-blur">
        <CourierMenu amharic={amharicOn} signOut={signOut} unread={Number(me.unread ?? 0)} tickets={Number(ticketsUnread ?? 0)} helpHref={helpUrl("courier")}
          person={{ name: me.full_name || ctx.fullName, memberId: me.member_id ?? null, photoUrl: await myPhotoUrl(identity?.photo_path),
            verifyHref: identity?.required ? "/courier/verification" : null, detailsHref: "/courier/profile" }} />
        <span className="min-w-0 flex-1 truncate font-semibold">Abiye Courier</span>
        <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${onDuty ? "bg-success/15 text-success" : "bg-muted text-muted-foreground"}`} data-testid="duty-status">
          <span className={`size-2 rounded-full ${onDuty ? "bg-success" : "bg-muted-foreground/60"}`} aria-hidden />{t(onDuty ? "On duty" : "Off duty")}
        </span>
      </header>
      {onDuty && <LocationTracker text={{
        on: t("Location on — you get the deliveries closest to you."),
        title: t("Turn on location to keep working"),
        denied: t("Location is blocked. Allow it in your phone's settings."),
        off: t("Turn on location (GPS)."),
        allow: t("Try again"),
      }} offDuty={<ActionForm action={setDuty} hidden={{ on: "false" }} submitLabel="Go off duty" variant="outline" className="space-y-0 [&_button]:w-full" />} />}
      <IdentityBanner me={identity} href="/courier/verification" text={{ blocked: t("Verify your identity to work."), action: t("Verify now") }} />
      <main className="mx-auto w-full max-w-xl p-4 pb-10">{children}</main>
      <CourierRinger latestAssigned={me.latest_unread_assigned ?? null} ringtoneUrl={publicImageUrl("app-sounds", me.ringtone_path)} />
      <Toaster />
      <IdleSignOut minutes={IDLE_MINUTES.courier} kind="admin" warning={{ text: t("You will be signed out in 1 minute because of inactivity."), stay: t("Stay signed in") }} />
    </div>
    </AppLangProvider>
  );
}
