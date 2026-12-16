import Image from "next/image";
import { departmentName, getShopDepartments } from "@/lib/catalog/departments";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { getLocale, getTranslations } from "next-intl/server";
import { Search } from "lucide-react";
import { getCustomerAccount, getCustomerUser } from "@/lib/account/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getSiteSettings } from "@/lib/catalog/settings";
import { publicImageUrl } from "@/lib/storage";
import type { Locale } from "@/i18n/config";
import { AccountMenu, CartButton, MainNav } from "./header-client";
import { loginLabel } from "@/lib/account/phone-login";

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
  // Home always shows; the departments join it on wide screens
  // (on phones they are on the home page under "Shop by Category").
  const shopOn = settings.services.shop;
  const links = [
    // Home is in the side menu (above My orders); the logo also opens it.
    // Departments and printing are hidden while that service is switched off (Admin → Manage services).
    ...(settings.services.shop ? (await getShopDepartments()).map((d) => ({ href: `/${d.key}`, label: departmentName(d, locale) })) : []),
    // Hidden while printing is switched off (Admin → Manage services).
    ...(settings.services.printing ? [{ href: "/printing", label: t("nav.printing") }] : []),
  ];
  // The side menu shows who is signed in (customer only; a staff session is not a customer).
  const user = await getCustomerUser();
  const account = user ? await getCustomerAccount(user.id) : null;
  // Red dot on the menu / Support when staff answered a ticket and the customer has not opened it yet.
  const unread = user ? ((await (await createSupabaseServerClient()).rpc("customer_ticket_unread")).data as { total?: number } | null)?.total ?? 0 : 0;
  const viewer = user ? { name: account?.full_name ?? "", email: loginLabel(user.email), memberId: account?.member_id ?? null, ticketsUnread: Number(unread) } : null;

  return (
    <header className="sticky top-0 z-40 border-b bg-background/90 backdrop-blur supports-[backdrop-filter]:bg-background/75">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2">
        {t("header.skipToContent")}
      </a>
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-2 px-4 sm:gap-4">
        <AccountMenu viewer={viewer} services={{ printing: settings.services.printing, wallet: settings.services.wallet, signup: settings.services.signup, amharic: settings.languages.customer }} />
        <Link href="/" aria-label={name} className="flex shrink-0 items-center gap-2 font-semibold tracking-tight">
          {logo ? (
            <Image src={logo} alt={name} width={120} height={36} className="h-9 w-auto" priority />
          ) : (
            <span className="flex size-9 items-center justify-center rounded-lg bg-primary text-lg text-primary-foreground" aria-hidden>
              {(name.match(/[\p{L}\p{N}]/u)?.[0] ?? "S").toUpperCase()}
            </span>
          )}
          <span className="hidden max-w-[12rem] truncate text-lg xl:inline">{name}</span>
        </Link>
        <MainNav links={links} />
        {shopOn && <SearchForm className="ml-auto hidden w-full max-w-xs md:block" />}
        {/* The basket also holds printing jobs: it goes only when both services are off. */}
        <div className={cn("ml-auto flex items-center gap-1", shopOn && "md:ml-0")}>
          {(shopOn || settings.services.printing) && <CartButton />}
        </div>
      </div>
      {shopOn && (
        <div className="px-4 pb-3 md:hidden">
          <SearchForm />
        </div>
      )}
    </header>
  );
}
