import Image from "next/image";
import { AUDIENCE_FILTERS } from "@/lib/catalog/audience";
import { departmentName, departmentText, getShopDepartments } from "@/lib/catalog/departments";
import { departmentLook } from "@/lib/catalog/department-look";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { ArrowRight, BadgeCheck, ShieldCheck, Truck, LogIn, UserPlus } from "lucide-react";
import { getCustomerUser } from "@/lib/account/session";
import { ProductGrid } from "@/components/shop/product-card";
import { Button } from "@/components/ui/button";
import { getFeaturedProducts, getHomeAds, getHomepageBanners, getHomepagePromotions, getOnSaleProducts, hasAudienceProducts } from "@/lib/catalog/queries";
import { getSiteSettings } from "@/lib/catalog/settings";
import { formatETB, toSantim } from "@/lib/money";
import { publicImageUrl } from "@/lib/storage";
import { formatEthiopianPhone, normalizeEthiopianPhone } from "@/lib/validation/phone";
import { localized, type Locale } from "@/i18n/config";
import { HeroAds, type HeroAd } from "@/components/shop/hero-ads";
import { VisitorFiki } from "@/components/fikir/visitor-fiki";
import { LandingPartners, LandingReviews, LandingStats, LandingSteps } from "@/components/shop/landing";

function SectionHeader({ title, href, linkLabel }: { title: string; href?: string; linkLabel?: string }) {
  return (
    <div className="mb-5 flex items-end justify-between gap-4">
      <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">{title}</h2>
      {href && (
        <Link href={href} className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
          {linkLabel} <ArrowRight className="size-4" aria-hidden />
        </Link>
      )}
    </div>
  );
}

const WHY_ICONS = [BadgeCheck, ShieldCheck, Truck];

export default async function HomePage({ searchParams }: PageProps<"/">) {
  const [s, t, locale, featured, onSale, banners, promotions] = await Promise.all([
    getSiteSettings(),
    getTranslations(),
    getLocale() as Promise<Locale>,
    getFeaturedProducts(12),
    getOnSaleProducts(4),
    getHomepageBanners(),
    getHomepagePromotions(),
  ]);
  // "Shop for: Women / Men / Kids" once any product is marked for someone.
  const shopFor = s.services.shop && (await hasAudienceProducts());
  // Signed-out visitors get "Sign in" and "Create account" buttons.
  const viewer = await getCustomerUser();
  const pick = (v: { en: string; am: string }) => v[locale] || v.en;
  const heroImage = publicImageUrl("site-assets", s.homepage.hero_image_path);
  // Advertisements (Admin → Advertisements) on the right of the top banner, for visitors who are not signed in.
  const ads: HeroAd[] = viewer ? [] : (await getHomeAds()).flatMap((a) => {
    const src = publicImageUrl("site-ads", a.media_path);
    return src ? [{ id: a.id, kind: a.kind, src, title: a.title, href: a.link_href }] : [];
  });
  const phone = normalizeEthiopianPhone(s.contact.phone);
  const name = pick(s.business.name);
  // Advertising sections (Admin → Settings → Landing page): only before sign-in.
  const landing = !viewer;

  // Online shop switched off: departments, product lists, offers, banners, "Shop now" and search disappear too.
  const shopOn = s.services.shop;
  // Departments come from Admin → Categories → Departments.
  const departments = [
    ...(shopOn ? (await getShopDepartments()).map((d) => ({ key: d.key, href: `/${d.key}`, name: departmentName(d, locale), text: departmentText(d, locale), ...departmentLook(d.key) })) : []),
  ];

  // Confirmed the email (link in the sign-up email): signed in and on the main page.
  const welcome = Boolean((await searchParams).welcome) && viewer;

  return (
    <>
      {welcome && <p className="mx-4 mt-4 rounded-md bg-success/10 p-3 text-sm text-success sm:mx-6 lg:mx-8" role="status" data-testid="welcome">{t("account.welcome")}</p>}
      {/* Hero (headline, message, Shop now, Sign in / Create account): only for visitors who are not signed in.
          Signed-in customers land straight on the categories and products. */}
      {viewer ? <h1 className="sr-only">{pick(s.homepage.hero_title)}</h1> : (
      <section className="relative overflow-hidden bg-sidebar text-sidebar-foreground" data-testid="home-hero">
        {heroImage && <Image src={heroImage} alt="" fill priority sizes="100vw" className="object-cover opacity-35" />}
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,oklch(0.8_0.12_82/0.25),transparent_60%)]" aria-hidden />
        <div className={ads.length ? "relative mx-auto grid gap-8 px-4 py-10 sm:px-6 sm:py-16 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center lg:gap-12 lg:px-8" : "relative mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-24"}>
          <div className="flex flex-col gap-5 sm:gap-6">
          <h1 className="max-w-3xl text-3xl leading-tight font-semibold tracking-tight text-balance sm:text-5xl">{pick(s.homepage.hero_title)}</h1>
          <p className="max-w-2xl text-base opacity-85 sm:text-lg">{pick(s.homepage.hero_subtitle)}</p>
          <div className="flex flex-wrap gap-3">
            {shopOn && (
              <Button size="lg" variant="accent" asChild>
                <Link href="/shop" data-testid="home-shop">
                  {t("home.shopNow")} <ArrowRight />
                </Link>
              </Button>
            )}
            {!viewer && (
              <Button size="lg" variant="outline" className="border-white/30 bg-white/10 text-sidebar-foreground hover:bg-white/20 hover:text-sidebar-foreground" asChild>
                <Link href="/account/login" data-testid="home-signin"><LogIn /> {t("home.signIn")}</Link>
              </Button>
            )}
            {!viewer && s.services.signup && (
              <Button size="lg" variant="outline" className="border-white/30 bg-white/10 text-sidebar-foreground hover:bg-white/20 hover:text-sidebar-foreground" asChild>
                <Link href="/account/signup"><UserPlus /> {t("home.createAccount")}</Link>
              </Button>
            )}
          </div>
          </div>
          {ads.length > 0 && <HeroAds ads={ads} labels={{ ad: t("home.adLabel"), soundOn: t("home.adSoundOn"), soundOff: t("home.adSoundOff"), close: t("home.adClose") }} />}
        </div>
      </section>
      )}
      {landing && <LandingStats s={s} locale={locale} name={name} />}
      {/* Visitors: a small "Ask Fiki" button that stays in the corner while scrolling (public help articles only, no tickets).
          Hidden when signed in or Fiki is off. */}
      <VisitorFiki next="/support" floating />

      <div className={`mx-auto w-full space-y-14 px-4 sm:px-6 lg:px-8 ${viewer ? "py-8" : "py-12"}`}>
        {/* Shop by category: departments, then their sub-categories */}
        {shopOn && departments.length > 0 && (
        <section aria-labelledby="home-categories" className="-mt-4 sm:mt-0">
          <h2 id="home-categories" className="mb-4 text-xl font-semibold tracking-tight sm:text-2xl">{t("home.departments")}</h2>
          <div className={`grid ${departments.length === 3 ? "grid-cols-3" : departments.length > 4 ? "grid-cols-2 lg:grid-cols-3" : "grid-cols-2"} gap-3 sm:gap-4`}>
            {departments.map((d) => (
              <Link key={d.key} href={d.href}
                className="group flex flex-col items-center gap-2 rounded-2xl border bg-card p-3 text-center shadow-xs transition-shadow hover:shadow-md sm:flex-row sm:items-start sm:gap-4 sm:p-5 sm:text-left">
                <span className={`inline-flex size-12 shrink-0 items-center justify-center rounded-xl ${d.tone}`}>
                  <d.icon className="size-6" aria-hidden />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold sm:text-lg">{d.name}</span>
                  <span className="mt-1 hidden text-sm text-muted-foreground sm:block">{d.text}</span>
                </span>
              </Link>
            ))}
          </div>
        </section>
        )}

        {shopFor && (
          <nav aria-label={t("home.shopFor")} className="-mt-4 flex flex-wrap items-center gap-2 sm:-mt-2" data-testid="home-shop-for">
            <span className="text-sm font-medium text-muted-foreground">{t("home.shopFor")}:</span>
            {AUDIENCE_FILTERS.map((a) => (
              <Link key={a} href={`/shop?for=${a}`} data-testid={`home-for-${a}`}
                className="rounded-full border bg-card px-4 py-1.5 text-sm font-medium shadow-xs transition-colors hover:border-primary hover:text-primary">
                {t(`catalog.for_${a}`)}
              </Link>
            ))}
          </nav>
        )}

        {/* Promotional banners (admin-managed) */}
        {shopOn && banners.length > 0 && (
          <section aria-label={t("home.offers")} className="-mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-2">
            {banners.map((b) => {
              const img = publicImageUrl("site-assets", b.image_path);
              const content = (
                <div className="relative aspect-[16/7] w-[85vw] max-w-3xl shrink-0 snap-start overflow-hidden rounded-2xl bg-muted sm:w-[60vw]">
                  {img && <Image src={img} alt="" fill sizes="(min-width: 640px) 60vw, 85vw" className="object-cover" />}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent" />
                  <div className="absolute bottom-0 p-5 text-white">
                    <p className="text-lg font-semibold sm:text-2xl">{localized(b, "title", locale)}</p>
                    <p className="text-sm opacity-90">{localized(b, "subtitle", locale)}</p>
                  </div>
                </div>
              );
              return b.link_href ? (
                <Link key={b.id} href={b.link_href}>
                  {content}
                </Link>
              ) : (
                <div key={b.id}>{content}</div>
              );
            })}
          </section>
        )}

        {shopOn && featured.length > 0 && (
          <section>
            <SectionHeader title={t("home.featured")} href="/shop" linkLabel={t("common.viewAll")} />
            <ProductGrid products={featured} />
          </section>
        )}

        {landing && <LandingSteps s={s} locale={locale} />}

        {shopOn && (onSale.length > 0 || promotions.length > 0) && (
          <section>
            <SectionHeader title={t("home.offers")} href="/shop?sort=price_asc" linkLabel={t("common.viewAll")} />
            {promotions.length > 0 && (
              <div className="mb-5 grid gap-3 sm:grid-cols-3">
                {promotions.map((p) => (
                  <div key={p.id} className="rounded-xl border border-accent/40 bg-accent/10 p-4">
                    <p className="font-semibold">{localized(p, "title", locale)}</p>
                    <p className="text-sm text-muted-foreground">{localized(p, "description", locale)}</p>
                    <p className="mt-2 text-sm font-medium">
                      {p.discount_type === "percent"
                        ? t("home.percentOff", { value: p.discount_value })
                        : t("home.amountOff", { amount: formatETB(toSantim(p.discount_value), locale) })}
                      {p.code && <> · {t("home.code", { code: p.code })}</>}
                    </p>
                  </div>
                ))}
              </div>
            )}
            {onSale.length > 0 && <ProductGrid products={onSale} />}
          </section>
        )}

        {landing && <LandingPartners s={s} name={name} />}
        {/* Why shop with us: between "Grow with us" and "Visit or contact us", for visitors who have not signed in yet.
            Signed-in customers see products only. */}
        {landing && s.landing.why_us_on && s.homepage.why_us.length > 0 && (
          <section data-testid="home-why">
            <SectionHeader title={t("home.whyUs")} />
            <ul className="grid gap-4 sm:grid-cols-3">
              {s.homepage.why_us.map((item, i) => {
                const Icon = WHY_ICONS[i % WHY_ICONS.length];
                return (
                  <li key={i} className="flex items-center gap-3 rounded-xl border bg-card p-5">
                    <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                      <Icon className="size-5" aria-hidden />
                    </span>
                    <span className="font-medium">{pick(item)}</span>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
        {landing && <LandingReviews s={s} locale={locale} />}

        {/* Visit / contact us: only for visitors who are not signed in (signed-in customers focus on shopping; Contact stays in the menu). */}
        {landing && s.landing.visit_on && (
        <section className="rounded-2xl border bg-card p-6 sm:p-8" data-testid="home-visit">
          <SectionHeader title={t("home.visitUs")} href="/contact" linkLabel={t("nav.contact")} />
          <dl className="grid gap-4 text-sm sm:grid-cols-3">
            {phone && (
              <div>
                <dt className="text-muted-foreground">{t("pages.phone")}</dt>
                <dd className="font-medium"><a href={`tel:${phone}`}>{formatEthiopianPhone(phone)}</a></dd>
              </div>
            )}
            <div>
              <dt className="text-muted-foreground">{t("pages.address")}</dt>
              <dd className="font-medium">{pick(s.contact.address)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">{t("footer.hours")}</dt>
              <dd className="font-medium">{pick(s.hours)}</dd>
            </div>
          </dl>
        </section>
        )}
      </div>
    </>
  );
}
