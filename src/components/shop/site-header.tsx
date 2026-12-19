import Image from "next/image";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { getLocale, getTranslations } from "next-intl/server";
import { Search } from "lucide-react";
import { getCustomerAccount, getCustomerUser } from "@/lib/account/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getSiteSettings } from "@/lib/catalog/settings";
import { publicImageUrl } from "@/lib/storage";
import type { Locale } from "@/i18n/config";
import { AccountMenu, CartButton, VisitorNav } from "./header-client";
import { CustomerLanguageSwitch } from "./language-switch";
import { loginLabel } from "@/lib/account/phone-login";
import { IdentityBanner } from "@/components/identity/identity-banner";
import { getMyIdentity, myPhotoUrl } from "@/lib/identity/state";

export async function SearchForm({ defaultValue, className }: { defaultValue?: string; className?: string }) {
  const t = await getTranslations();
  return (
    <form action="/shop" method="get" role="search" className={className}>
      <label htmlFor="site-search" className="sr-only">
        {t("header.searchLabel")}
      </label>
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <input
          id="site-search"
          name="q"
          type="search"
          defaultValue={defaultValue}
          maxLength={60}
          placeholder={t("common.search")}
          className="h-10 w-full rounded-full border border-input bg-card pr-4 pl-9 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
        />
      </div>
    </form>
  );
}

export async function SiteHeader() {
  const [settings, t, locale] = await Promise.all([getSiteSettings(), getTranslations(), getLocale() as Promise<Locale>]);
  const name = settings.business.name[locale] || settings.business.name.en;
  const logo = publicImageUrl("site-assets", settings.business.logo_path);
  // Same top bar on phones and laptops: menu (top left), logo, search, basket.
  // Departments are on the home page, not in the bar.
  const shopOn = settings.services.shop;
  // The side menu shows who is signed in (customer only; a staff session is not a customer).
  const user = await getCustomerUser();
  const account = user ? await getCustomerAccount(user.id) : null;
  // Red dot on the menu / Support when staff answered a ticket and the customer has not opened it yet.
  const unread = user ? ((await (await createSupabaseServerClient()).rpc("customer_ticket_unread")).data as { total?: number } | null)?.total ?? 0 : 0;
  // Identity check (0150): the reminder under the bar, "Verify identity" in the menu, the approved selfie as the photo.
  const identity = user ? await getMyIdentity() : null;
  const viewer = user ? { name: account?.full_name ?? "", email: loginLabel(user.email), memberId: account?.member_id ?? null, ticketsUnread: Number(unread),
    verify: !!identity?.app_user && !!identity?.enabled, photoUrl: await myPhotoUrl(identity?.photo_path) } : null;

  return (
    <header className="border-b bg-background/90 backdrop-blur supports-[backdrop-filter]:bg-background/75">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2">
        {t("header.skipToContent")}
      </a>
      <div className="mx-auto flex h-16 items-center gap-2 px-4 sm:px-6 lg:px-8 sm:gap-4">
        {/* Signed in: the side menu (☰). Signed-out visitors: the main pages in the bar instead. */}
        {viewer && <AccountMenu viewer={viewer} services={{ wallet: settings.services.wallet, signup: settings.services.signup, amharic: settings.languages.customer }} />}
        <Link href="/" aria-label={name} className="flex shrink-0 items-center gap-2 font-semibold tracking-tight">
          {logo ? (
            <Image src={logo} alt={name} width={120} height={36} className="h-9 w-auto" priority />
          ) : (
            <span className="flex size-9 items-center justify-center rounded-lg bg-primary text-lg text-primary-foreground" aria-hidden>
              {(name.match(/[\p{L}\p{N}]/u)?.[0] ?? "S").toUpperCase()}
            </span>
          )}
          {/* The logo already carries the name: the text is shown only when there is no logo. */}
          {!logo && <span className={cn("hidden max-w-[12rem] truncate text-lg", viewer ? "xl:inline" : "2xl:inline")}>{name}</span>}
        </Link>
        {!viewer && <VisitorNav className="hidden lg:block" />}
        {shopOn && <SearchForm className="ml-auto hidden w-full max-w-xs md:block" />}
        <div className={cn("ml-auto flex items-center gap-1 sm:gap-2", shopOn && "md:ml-0")}>
          {!viewer && settings.languages.customer && <CustomerLanguageSwitch compact />}
          {shopOn && <CartButton />}
        </div>
      </div>
      {!viewer && (
        // Phones / tablets: the page links get their own row (it scrolls sideways if it does not fit);
        // the language switch sits in the top row next to the basket, so nothing overlaps.
        <VisitorNav className="overflow-x-auto px-3 pb-2 sm:px-5 lg:hidden" />
      )}
      {shopOn && (
        <div className="px-4 pb-3 md:hidden">
          <SearchForm />
        </div>
      )}
      {identity?.required && (
        <IdentityBanner me={identity} href="/account/verification" locale={locale === "am" ? "am" : "en"} text={{
          due: t("identity.bannerDue", { date: "{date}" }), blocked: t("identity.bannerBlocked"),
          pending: t("identity.bannerPending"), action: t("identity.verifyNow"),
        }} />
      )}
    </header>
  );
}
