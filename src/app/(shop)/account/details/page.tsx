import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { IdCard, ShieldCheck } from "lucide-react";
import { ProfileForm } from "@/components/account/auth-forms";
import { AppPageTitle, ProfileCard } from "@/components/app-ui/details";
import { MenuGroup, MenuRow } from "@/components/app-ui/menu";
import { getCustomerAccount, requireCustomer } from "@/lib/account/session";
import { getDeliveryZones } from "@/lib/catalog/queries";
import { formatEthiopianPhone } from "@/lib/validation/phone";
import { localized, type Locale } from "@/i18n/config";
import { loginLabel } from "@/lib/account/phone-login";
import { getSiteSettings } from "@/lib/catalog/settings";
import { getMyIdentity, myPhotoUrl } from "@/lib/identity/state";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t("account.personalDetails"), robots: { index: false } };
}

/** Personal details (side menu → name → Personal details): profile card, then the details in groups, then identity. */
export default async function PersonalDetailsPage() {
  const user = await requireCustomer("/account/details");
  const [t, locale, account, zones, settings, identity] = await Promise.all([getTranslations(), getLocale() as Promise<Locale>, getCustomerAccount(user.id), getDeliveryZones(), getSiteSettings(), getMyIdentity()]);
  const email = loginLabel(user.email);
  const verified = identity?.status === "verified";
  return (
    <div className="mx-auto w-full max-w-xl space-y-5 px-4 py-6 sm:py-10">
      <AppPageTitle title={t("account.personalDetails")} />
      <ProfileCard testId="customer-profile" name={account?.full_name || email} memberId={account?.member_id ?? null}
        photoUrl={await myPhotoUrl(identity?.photo_path)}
        badge={identity?.enabled && (
          <span className={verified ? "rounded-md bg-success/10 px-2 py-0.5 text-xs font-medium text-success" : "rounded-md bg-warning/15 px-2 py-0.5 text-xs font-medium"} data-testid="profile-verified">
            {verified ? t("account.verified") : t("account.notVerified")}
          </span>
        )} />
      <ProfileForm
        zones={zones.map((z) => ({ id: z.id, name: localized(z, "name", locale) }))}
        details={{
          fullName: account?.full_name ?? "", email,
          phone: account?.phone ? formatEthiopianPhone(account.phone) : "",
          dateOfBirth: account?.date_of_birth ?? "", sex: account?.sex ?? "",
          zoneId: account?.default_zone_id ?? null, address: account?.default_address ?? "",
        }}
      />
      {/* Identity check (selfie + ID) until verified; the optional ID only while the service is on. */}
      {(identity?.required || settings.services.customer_id) && (
        <MenuGroup title={t("account.groupIdentity")}>
          {identity?.required && (
            <MenuRow href="/account/verification" icon={ShieldCheck} testId="details-identity"
              label={identity.status === "pending" ? t("identity.pendingTitle") : t("identity.menu")} />
          )}
          {settings.services.customer_id && <MenuRow href="/account/identity" icon={IdCard} label={t("profile.identity")} />}
        </MenuGroup>
      )}
    </div>
  );
}
