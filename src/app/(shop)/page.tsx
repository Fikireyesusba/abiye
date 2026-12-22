import Image from "next/image";
import { AUDIENCE_FILTERS } from "@/lib/catalog/audience";
import { departmentName, departmentText, getShopDepartments } from "@/lib/catalog/departments";
import { HomeBrowse } from "@/components/shop/home-browse";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { ArrowRight, BadgeCheck, ShieldCheck, Truck, LogIn, UserPlus } from "lucide-react";
import { getCustomerUser } from "@/lib/account/session";
import { ProductGrid } from "@/components/shop/product-card";
import { Button } from "@/components/ui/button";
import { getCategories, getFeaturedProducts, getHomeAds, getHomepageBanners, getHomepagePromotions, getOnSaleProducts, hasAudienceProducts } from "@/lib/catalog/queries";
import { getSiteSettings } from "@/lib/catalog/settings";
import { formatETB, toSantim } from "@/lib/money";
import { publicImageUrl } from "@/lib/storage";
import { formatEthiopianPhone, normalizeEthiopianPhone } from "@/lib/validation/phone";
import { localized, type Locale } from "@/i18n/config";
import { HeroAds, type HeroAd } from "@/components/shop/hero-ads";
import { LandingPartners, LandingReviews, LandingStats, LandingSteps } from "@/components/shop/landing";
import { NewsCards } from "@/components/shop/news-cards";
import { getNewsList } from "@/lib/news/news";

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
  const [s, t, locale, featured, onSale, banners, promotions, categories] = await Promise.all([
    getSiteSettings(),
    getTranslations(),
    getLocale() as Promise<Locale>,
    getFeaturedProducts(12),
    getOnSaleProducts(4),
    getHomepageBanners(),
    getHomepagePromotions(),
    getCategories(),
  ]);
  // "Shop for: Women / Men / Kids" once any product is marked for someone.
  const shopFor = s.services.shop && (await hasAudienceProducts());
  // Signed-out visitors get "Sign in" and "Create account" buttons.
  const viewer = await getCustomerUser();
  const pick = (v: { en: string; am: string }) => v[locale] || v.en;
  const heroImage = publicImageUrl("site-assets", s.homepage.hero_image_path);
  const heroVideo = publicImageUrl("site-assets", s.homepage.hero_video_path);
  // Advertisements (Admin → Advertisements) on the right of the top banner, for visitors who are not signed in.
  const ads: HeroAd[] = viewer ? [] : (await getHomeAds()).flatMap((a) => {
    const src = publicImageUrl("site-ads", a.media_path);
    return src ? [{ id: a.id, kind: a.kind, src, title: a.title, href: a.link_href }] : [];
  });
  const phone = normalizeEthiopianPhone(s.contact.phone);
  const name = pick(s.business.name);
  // Advertising sections (Admin → Settings → Landing page): only before sign-in.
  const landing = !viewer;
  // News (Admin → News): the latest posts, for visitors who are not signed in.
  const news = landing ? await getNewsList(6) : [];

  // Online shop switched off: departments, product lists, offers, banners, "Shop now" and search disappear too.
  const shopOn = s.services.shop;
  // Departments come from Admin → Categories → Departments.
  const departments = [
    ...(shopOn ? (await getShopDepartments()).map((d) => ({ key: d.key, name: departmentName(d, locale), text: departmentText(d, locale),
      categories: categories.filter((c) => c.parent_id !== null && c.department === d.key).map((c) => ({ slug: c.slug, name: (locale === "am" && c.name_am) || c.name_en })) })) : []),
  ];

  // Confirmed the email (link in the sign-up email): signed in and on the main page.
  const welcome = Boolean((await searchParams).welcome) && viewer;

  return (
    <>
      {welcome && <p className="mx-4 mt-4 rounded-md bg-success/10 p-3 text-sm text-success sm:mx-6 lg:mx-8" role="status" data-testid="welcome">{t("account.welcome")}</p>}
      {/* Hero (headline, message, Shop now, Sign in / Create account): only for visitors who are not signed in.
          Signed-in customers land straight on the categories and products. */}
      {viewer ? <h1 className="sr-only">{pick(s.homepage.hero_title)}</h1> : (
      // Computers / tablets: the banner (with its moving video) stays pinned below the header and the rest of the page
      // slides up over it when scrolling. Phones: it scrolls with the page (it would fill most of a phone screen).
      <section className="relative overflow-hidden bg-sidebar text-sidebar-foreground md:sticky md:top-[var(--site-top,0px)] md:z-0" data-testid="home-hero">
        <div className="absolute inset-0" data-testid="home-hero-backdrop" aria-hidden>
        {heroImage && <Image src={heroImage} alt="" fill priority sizes="100vw" className="object-cover opacity-35" />}
        {/* Short silent looping video (Admin → Settings → Homepage); the picture stays for slow loads and reduced motion. */}
        {heroVideo && (
          <video src={heroVideo} poster={heroImage ?? undefined} autoPlay muted loop playsInline preload="metadata" aria-hidden
            className="absolute inset-0 size-full object-cover opacity-45 motion-reduce:hidden" data-testid="home-hero-video" />
        )}
        </div>
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,oklch(0.8_0.12_82/0.25),transparent_60%)]" aria-hidden />
        <div className="absolute inset-0 bg-lines" aria-hidden />
        <div className="float-slow absolute -top-24 -left-24 size-72 rounded-full bg-accent/25 blur-3xl" aria-hidden />
        <div className="float-slower absolute -right-16 -bottom-28 size-80 rounded-full bg-primary/40 blur-3xl" aria-hidden />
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
      {/* Slides up over the pinned banner (computers / tablets). */}
      <div className="relative z-10 flex-1 bg-background md:rounded-t-3xl md:shadow-[0_-12px_30px_-12px_rgb(0_0_0/0.35)]" data-testid="home-content">
      {landing && <LandingStats s={s} locale={locale} name={name} />}

      <div className={`mx-auto w-full space-y-14 px-4 sm:px-6 lg:px-8 ${viewer ? "py-8" : "py-12"}`}>
        {/* Shop by category (tap a department → its categories) and Shop for (tap Women / Men / Kids → the departments) */}
        {shopOn && (departments.length > 0 || shopFor) && (
          <HomeBrowse departments={departments} audiences={shopFor ? AUDIENCE_FILTERS.map((a) => ({ key: a, label: t(`catalog.for_${a}`) })) : []}
            labels={{ title: t("home.departments"), shopFor: t("home.shopFor"), all: t("home.allOf", { name: "{name}" }), back: t("common.back") }} />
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

        {news.length > 0 && (
          <section data-testid="home-news">
            <SectionHeader title={t("news.latest")} href="/news" linkLabel={t("news.allNews")} />
            <NewsCards posts={news} locale={locale} size="strip" labels={{ video: t("news.video"), pinned: t("news.pinned"), readMore: t("news.readMore") }} />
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
                  <li key={i} className="flex items-center gap-3 rounded-2xl border bg-card bg-gradient-to-br from-primary/5 to-transparent p-5 shadow-xs transition-all hover:-translate-y-0.5 hover:shadow-md">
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
        <section className="relative overflow-hidden rounded-3xl border bg-card bg-mesh p-6 sm:p-8" data-testid="home-visit">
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
      </div>
    </>
  );
}
