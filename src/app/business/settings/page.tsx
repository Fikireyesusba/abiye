import type { Metadata } from "next";
import { KeyRound } from "lucide-react";
import { getAppLang } from "@/lib/i18n/app-lang";
import { DeleteAccountSection } from "@/components/delete-account/delete-account-section";
import { makeT } from "@/lib/i18n/app-text";
import { MenuGroup, MenuRow } from "@/components/app-ui/menu";
import { AppPageTitle } from "@/components/app-ui/details";
import { TelegramConnect, type TelegramStatus } from "@/components/business/telegram-connect";
import { requirePermission } from "@/lib/auth/guards";
import { ensureShopsWebhook, shopsBotUsername } from "@/lib/telegram/shops";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { BiometricLogin } from "@/components/app-ui/biometric-login";
import { getMfaState } from "@/lib/auth/mfa";
import { getServerEnv } from "@/lib/env";

export const metadata: Metadata = { title: "Settings" };

/** Business → Settings: Telegram order alerts (selling shops) and the password (language is in the side menu). */
export default async function BusinessSettingsPage() {
  await requirePermission("partner.own");
  const [t, bio] = await Promise.all([getAppLang().then(makeT), getMfaState()]);
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.rpc("partner_me");
  const m = (data ?? {}) as { sells?: boolean; is_owner?: boolean };
  const [{ data: tg }, bot] = m.sells
    ? await Promise.all([supabase.rpc("merchant_telegram_status"), shopsBotUsername(), ensureShopsWebhook()])
    : [{ data: null }, null];
  return (
    <div className="space-y-5">
      <AppPageTitle title={t("Settings")} />
      {m.sells && (
        <TelegramConnect owner={m.is_owner === true} bot={bot} status={(tg as TelegramStatus | null) ?? { linked: false, chat_title: null, linked_at: null }} />
      )}
      <MenuGroup title={t("Sign-in")}>
        <MenuRow href="/admin/password" icon={KeyRound} label={t("Change my password")} />
      </MenuGroup>
      {bio.userId && getServerEnv().BIOMETRIC_LOGIN === "on" && <BiometricLogin userId={bio.userId} ids={bio.biometricIds} />}
      <DeleteAccountSection locale={(await getAppLang()) === "am" ? "am" : "en"} />
    </div>
  );
}
