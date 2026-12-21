import type { Metadata } from "next";
import { getAppLang } from "@/lib/i18n/app-lang";
import { makeT } from "@/lib/i18n/app-text";
import { BookOpen, FileText, Globe, KeyRound, Landmark, MessageSquare, Receipt, Users } from "lucide-react";
import { MenuGroup, MenuRow } from "@/components/app-ui/menu";
import { helpUrl } from "@/lib/fikir/links";
import { TelegramConnect, type TelegramStatus } from "@/components/business/telegram-connect";
import { requirePermission } from "@/lib/auth/guards";
import { surfaceUrl } from "@/lib/security/hosts";
import { ensureShopsWebhook, shopsBotUsername } from "@/lib/telegram/shops";
import { formatETB, toSantim } from "@/lib/money";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ShopLocationPicker } from "@/components/geo/shop-location-picker";
import { saveMyShopLocation, searchMyShopPlace } from "@/lib/geo/location-actions";

export const metadata: Metadata = { title: "Shop settings" };

/** The shop's details as customers see them at checkout (changed by the Abiye office), and the staff member's account. */
export default async function BusinessShopPage() {
  await requirePermission("partner.own");
  const lang = await getAppLang();
  const t = makeT(lang);
  const supabase = await createSupabaseServerClient();
  const [{ data }, { data: tg }, bot, , { data: unread }] = await Promise.all([supabase.rpc("partner_me"), supabase.rpc("merchant_telegram_status"), shopsBotUsername(), ensureShopsWebhook(), supabase.rpc("partner_ticket_unread")]);
  const m = (data ?? {}) as Record<string, string | number | null>;
  const rows: [string, React.ReactNode][] = [
    [t("Shop"), m.shop], [t("City"), m.city], [t("Address"), m.address_line], [t("Landmark"), m.landmark], [t("Phone"), m.phone],
    [t("Opening hours"), m.opening_hours],
    [t("Map"), m.map_url ? <a key="map" href={String(m.map_url)} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">{t("Open map")}</a> : null],
    [t("Handling fee"), `${formatETB(toSantim(Number(m.handling_fee_etb ?? 0)), lang)} ${t("per collected order")}`],
  ];
  return (
    <div className="space-y-5">
      <h1 className="text-xl font-semibold">{t("Shop settings")}</h1>
      <dl className="divide-y rounded-xl border bg-card text-sm" data-testid="shop-details">
        {rows.filter(([, v]) => v).map(([k, v]) => (
          <div key={k} className="grid grid-cols-[8rem_1fr] gap-2 px-4 py-2"><dt className="text-muted-foreground">{k}</dt><dd>{v}</dd></div>
        ))}
      </dl>
      <ShopLocationPicker
        current={m.lat !== null && m.lat !== undefined && m.lng !== null && m.lng !== undefined ? { lat: Number(m.lat), lng: Number(m.lng), label: (m.location_label as string | null) ?? null } : null}
        search={searchMyShopPlace} save={saveMyShopLocation} canEdit={(m.is_owner as unknown as boolean) === true}
        text={{
          title: t("Shop location"),
          none: t("Not set yet. The shop owner sets it."),
          search: t("Search the shop's address (street, area, landmark)"), searchButton: t("Search"),
          useGps: t("Use my current location (stand in the shop)"), locating: t("Finding your location…"),
          gpsDenied: t("Location is blocked. Allow location for this site, or search the address."),
          gpsMissing: t("Your location is not available. Search the address instead."),
          here: t("Your current location"), save: t("Save shop location"), saving: t("Saving…"), saved: t("Shop location saved."),
          change: t("Change location"), cancel: t("Cancel"), openMap: t("Open map"), noResults: t("Nothing found. Try a nearby street or landmark."),
        }} />
      {(m.sells as unknown as boolean) && (
        <TelegramConnect owner={(m.is_owner as unknown as boolean) === true}
          bot={bot} status={(tg as TelegramStatus | null) ?? { linked: false, chat_title: null, linked_at: null }} />
      )}
      {(m.sells as unknown as boolean) && m.slug && (
        <MenuGroup>
          <MenuRow href={`${surfaceUrl("customer") ?? ""}/sellers/${m.slug}`} icon={Globe} label={t("My shop page")} external testId="shop-page-link" />
        </MenuGroup>
      )}
      {(m.is_owner as unknown as boolean) && (
        <MenuGroup>
          <MenuRow href="/business/team" icon={Users} label={t("Staff")} testId="team-link" />
          <MenuRow href="/business/payments" icon={Landmark} label={t("Payouts")} testId="payments-link" />
          <MenuRow href="/business/billing" icon={Receipt} label={t("Fees")} testId="billing-link" />
        </MenuGroup>
      )}
      <MenuGroup>
        <MenuRow href="/business/requests" icon={MessageSquare} label={t("Support")} badge={unread ?? 0} testId="requests-link" />
        <MenuRow href={helpUrl("shop")} icon={BookOpen} label={t("Help center")} external testId="kb-link" />
        <MenuRow href="/business/terms" icon={FileText} label={t("Terms & Agreement")} testId="terms-link" />
        <MenuRow href="/admin/password" icon={KeyRound} label={t("Change my password")} />
      </MenuGroup>
      <section className="space-y-2 rounded-xl border bg-card p-4 text-sm">
        <h2 className="font-medium">{t("My account")}</h2>
        <p>{m.full_name} · {t("User ID")} <span className="font-mono">{m.member_id}</span></p>
        <p className="text-muted-foreground">{m.email}</p>
      </section>
    </div>
  );
}
