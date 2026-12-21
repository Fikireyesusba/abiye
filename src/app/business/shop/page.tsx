import type { Metadata } from "next";
import { getAppLang } from "@/lib/i18n/app-lang";
import { makeT } from "@/lib/i18n/app-text";
import { Clock, Globe, Landmark as Fee, MapPin, Phone, Signpost, Store } from "lucide-react";
import { MenuGroup, MenuRow } from "@/components/app-ui/menu";
import { AppPageTitle, DetailGroup, DetailRow } from "@/components/app-ui/details";
import { requirePermission } from "@/lib/auth/guards";
import { surfaceUrl } from "@/lib/security/hosts";
import { formatETB, toSantim } from "@/lib/money";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ShopLocationPicker } from "@/components/geo/shop-location-picker";
import { saveMyShopLocation, searchMyShopPlace } from "@/lib/geo/location-actions";

export const metadata: Metadata = { title: "Shop" };

/** Business → Shop: the shop as customers see it (changed by the Abiye office), its map location and its page in the store. */
export default async function BusinessShopPage() {
  await requirePermission("partner.own");
  const lang = await getAppLang();
  const t = makeT(lang);
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.rpc("partner_me");
  const m = (data ?? {}) as Record<string, string | number | null>;
  return (
    <div className="space-y-5">
      <AppPageTitle title={t("Shop")} />
      <DetailGroup testId="shop-details">
        <DetailRow icon={Store} label={t("Shop")} value={m.shop} />
        <DetailRow icon={MapPin} label={t("Address")} value={[m.city, m.address_line].filter(Boolean).join(" — ")} />
        <DetailRow icon={Signpost} label={t("Landmark")} value={m.landmark} />
        <DetailRow icon={Phone} label={t("Phone")} value={m.phone} />
        <DetailRow icon={Clock} label={t("Opening hours")} value={m.opening_hours} />
        {(m.is_pickup as unknown) !== false && <DetailRow icon={Fee} label={t("Handling fee")} value={`${formatETB(toSantim(Number(m.handling_fee_etb ?? 0)), lang)} ${t("per collected order")}`} />}
      </DetailGroup>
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
      {(m.sells as unknown as boolean) && m.slug && (
        <MenuGroup>
          <MenuRow href={`${surfaceUrl("customer") ?? ""}/sellers/${m.slug}`} icon={Globe} label={t("My shop page")} external testId="shop-page-link" />
        </MenuGroup>
      )}
    </div>
  );
}
