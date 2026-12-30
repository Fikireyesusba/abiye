import type { Metadata } from "next";
import { Bell, KeyRound } from "lucide-react";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getAppLang } from "@/lib/i18n/app-lang";
import { DeleteAccountSection } from "@/components/delete-account/delete-account-section";
import { makeT } from "@/lib/i18n/app-text";
import { MenuGroup, MenuRow } from "@/components/app-ui/menu";
import { AppPageTitle } from "@/components/app-ui/details";
import { requirePermission } from "@/lib/auth/guards";
import { getServerEnv } from "@/lib/env";
import { CourierPhoneAlerts } from "@/components/courier/phone-alerts";
import { BiometricLogin } from "@/components/app-ui/biometric-login";
import { getMfaState } from "@/lib/auth/mfa";

export const metadata: Metadata = { title: "Settings" };

/** Courier → Settings: notifications (messages from the office), phone alerts for new deliveries and the password (language is in the side menu). */
export default async function CourierSettingsPage() {
  await requirePermission("deliveries.own");
  const [t, bio] = await Promise.all([getAppLang().then(makeT), getMfaState()]);
  const env = getServerEnv();
  const vapid = env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT ? (env.VAPID_PUBLIC_KEY ?? null) : null;
  const { data: me } = await (await createSupabaseServerClient()).rpc("courier_me");
  const unread = Number((me as { unread?: number } | null)?.unread ?? 0);
  return (
    <div className="space-y-5">
      <AppPageTitle title={t("Settings")} />
      <MenuGroup>
        <MenuRow href="/courier/notifications" icon={Bell} label={t("Notifications")} badge={unread} testId="settings-notifications" />
      </MenuGroup>
      <CourierPhoneAlerts vapidPublicKey={vapid} />
      <MenuGroup title={t("Sign-in")}>
        <MenuRow href="/admin/password" icon={KeyRound} label={t("Change password")} />
      </MenuGroup>
      {bio.userId && getServerEnv().BIOMETRIC_LOGIN === "on" && <BiometricLogin userId={bio.userId} ids={bio.biometricIds} />}
      <DeleteAccountSection locale={(await getAppLang()) === "am" ? "am" : "en"} />
    </div>
  );
}
