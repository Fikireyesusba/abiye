import type { Metadata } from "next";
import { KeyRound } from "lucide-react";
import { getAppLang } from "@/lib/i18n/app-lang";
import { makeT } from "@/lib/i18n/app-text";
import { MenuGroup, MenuRow } from "@/components/app-ui/menu";
import { AppPageTitle } from "@/components/app-ui/details";
import { requirePermission } from "@/lib/auth/guards";
import { getServerEnv } from "@/lib/env";
import { CourierPhoneAlerts } from "@/components/courier/phone-alerts";

export const metadata: Metadata = { title: "Settings" };

/** Courier → Settings: phone alerts for new deliveries and the password (language is in the side menu). */
export default async function CourierSettingsPage() {
  await requirePermission("deliveries.own");
  const t = makeT(await getAppLang());
  const env = getServerEnv();
  const vapid = env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT ? (env.VAPID_PUBLIC_KEY ?? null) : null;
  return (
    <div className="space-y-5">
      <AppPageTitle title={t("Settings")} />
      <CourierPhoneAlerts vapidPublicKey={vapid} />
      <MenuGroup title={t("Sign-in")}>
        <MenuRow href="/admin/password" icon={KeyRound} label={t("Change password")} />
      </MenuGroup>
    </div>
  );
}
