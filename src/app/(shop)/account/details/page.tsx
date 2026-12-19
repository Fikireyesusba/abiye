import type { Metadata } from "next";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { ArrowLeft, ChevronRight, IdCard } from "lucide-react";
import { ProfileForm } from "@/components/account/auth-forms";
import { Card, CardContent } from "@/components/ui/card";
import { getCustomerAccount, requireCustomer } from "@/lib/account/session";
import { getDeliveryZones } from "@/lib/catalog/queries";
import { formatEthiopianPhone } from "@/lib/validation/phone";
import { localized, type Locale } from "@/i18n/config";
import { loginLabel } from "@/lib/account/phone-login";
import { getSiteSettings } from "@/lib/catalog/settings";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t("account.personalDetails"), robots: { index: false } };
}

export default async function PersonalDetailsPage() {
  const user = await requireCustomer("/account/details");
  const [t, locale, account, zones, settings] = await Promise.all([getTranslations(), getLocale() as Promise<Locale>, getCustomerAccount(user.id), getDeliveryZones(), getSiteSettings()]);
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:py-12">
      <Link href="/account" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" aria-hidden /> {t("account.title")}</Link>
      <h1 className="text-2xl font-semibold tracking-tight">{t("account.personalDetails")}</h1>
      {account?.member_id
        ? <p className="mb-6 font-mono text-sm text-muted-foreground" data-testid="profile-user-id">{t("profile.userId", { id: account.member_id })}</p>
        : <div className="mb-6" />}
      <Card>
        <CardContent className="pt-6">
            <ProfileForm
            zones={zones.map((z) => ({ id: z.id, name: localized(z, "name", locale) }))}
            details={{
              fullName: account?.full_name ?? "", email: loginLabel(user.email),
              phone: account?.phone ? formatEthiopianPhone(account.phone) : "",
              dateOfBirth: account?.date_of_birth ?? "", sex: account?.sex ?? "",
              zoneId: account?.default_zone_id ?? null, address: account?.default_address ?? "",
            }}
          />
        </CardContent>
      </Card>
      {settings.services.customer_id && (
        <Link href="/account/identity" className="mt-4 flex items-center gap-4 rounded-xl border bg-card px-4 py-4 hover:bg-muted/40">
          <IdCard className="size-5 shrink-0 text-muted-foreground" aria-hidden />
          <span className="min-w-0 flex-1"><span className="block">{t("profile.identity")}</span><span className="block text-sm text-muted-foreground">{t("profile.identityHint")}</span></span>
          <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden />
        </Link>
      )}
    </div>
  );
}
