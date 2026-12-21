import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { ArrowRight, Bike, CreditCard, Megaphone, PackageCheck, Search, Star, Store } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { SiteSettings } from "@/lib/catalog/settings";
import type { Locale } from "@/i18n/config";

/**
 * Advertising sections of the home page (Admin → Settings → Landing page).
 * Texts the admin left empty use the built-in wording from messages/*.json ("landing").
 */
type L = { en: string; am: string };
const pickFor = (locale: Locale) => (v: L) => v[locale] || v.en;

/** A page on this site opens in place; an https:// address opens in a new tab. */
export function SiteLink({ href, className, children, testId }: { href: string; className?: string; children: React.ReactNode; testId?: string }) {
  return href.startsWith("/")
    ? <Link href={href} className={className} data-testid={testId}>{children}</Link>
    : <a href={href} target="_blank" rel="noopener noreferrer" className={className} data-testid={testId}>{children}</a>;
}

/** Thin bar above the header on every page (everyone sees it). */
export async function AnnouncementBar({ s, locale }: { s: SiteSettings; locale: Locale }) {
  const a = s.landing;
  const text = pickFor(locale)(a.announcement).trim();
  if (!a.announcement_on || !text) return null;
  const t = await getTranslations("landing");
  const inner = (
    <span className="inline-flex items-center gap-2">
      <Megaphone className="size-4 shrink-0" aria-hidden />
      <span>{text}</span>
      {a.announcement_link && <ArrowRight className="size-4 shrink-0" aria-hidden />}
    </span>
  );
  // Moves from right to left; longer texts move a little longer so they stay readable.
  const seconds = Math.min(40, Math.max(14, Math.round(text.length * 0.3)));
  return (
    <div role="region" aria-label={t("announcement")} className="marquee-box overflow-hidden bg-accent py-2 text-sm font-medium text-accent-foreground" data-testid="announcement-bar">
      <div className="marquee-track" style={{ "--marquee-duration": `${seconds}s` } as React.CSSProperties} data-testid="announcement-track">
        {a.announcement_link ? <SiteLink href={a.announcement_link} className="hover:underline">{inner}</SiteLink> : inner}
      </div>
    </div>
  );
}

/** Numbers strip right under the hero. */
export async function LandingStats({ s, locale, name }: { s: SiteSettings; locale: Locale; name: string }) {
  if (!s.landing.stats_on || s.landing.stats.length === 0) return null;
  const t = await getTranslations("landing");
  const pick = pickFor(locale);
  return (
    <section aria-label={t("statsLabel", { name })} className="border-b bg-card bg-mesh" data-testid="home-stats">
      <dl className={`grid grid-cols-2 gap-6 px-4 py-6 text-center sm:px-6 lg:px-8 ${s.landing.stats.length >= 4 ? "md:grid-cols-4" : s.landing.stats.length === 3 ? "md:grid-cols-3" : ""}`}>
        {s.landing.stats.map((x, i) => (
          <div key={i} className="flex flex-col-reverse">
            <dt className="text-sm text-muted-foreground">{pick(x.label)}</dt>
            <dd className="text-2xl font-bold tracking-tight text-primary sm:text-3xl">{x.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

const STEP_ICONS = [Search, CreditCard, PackageCheck, Star];

export async function LandingSteps({ s, locale }: { s: SiteSettings; locale: Locale }) {
  if (!s.landing.steps_on) return null;
  const t = await getTranslations("landing");
  const pick = pickFor(locale);
  const steps = s.landing.steps.length > 0
    ? s.landing.steps.map((x) => ({ title: pick(x.title), text: pick(x.text) }))
    : [1, 2, 3].map((n) => ({ title: t(`step${n}Title` as "step1Title"), text: t(`step${n}Text` as "step1Text") }));
  return (
    <section aria-labelledby="home-steps" className="relative -mx-4 bg-dots px-4 py-8 sm:-mx-6 sm:rounded-3xl sm:px-6 lg:mx-0" data-testid="home-steps">
      <h2 id="home-steps" className="mb-5 text-xl font-semibold tracking-tight sm:text-2xl">{t("stepsTitle")}</h2>
      <ol className={`grid gap-4 sm:grid-cols-2 ${steps.length >= 4 ? "lg:grid-cols-4" : steps.length === 3 ? "lg:grid-cols-3" : ""}`}>
        {steps.map((x, i) => {
          const Icon = STEP_ICONS[i % STEP_ICONS.length];
          return (
            <li key={i} className="relative rounded-2xl border bg-card p-5 shadow-xs transition-all hover:-translate-y-0.5 hover:shadow-md">
              <span className="absolute top-4 right-4 text-3xl font-bold text-muted-foreground/25" aria-hidden>{i + 1}</span>
              <span className="mb-3 inline-flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <Icon className="size-5" aria-hidden />
              </span>
              <p className="font-semibold">{x.title}</p>
              {x.text && <p className="mt-1 text-sm text-muted-foreground">{x.text}</p>}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** "Sell on Abiye" / "Deliver with Abiye" recruitment cards. */
export async function LandingPartners({ s, name }: { s: SiteSettings; name: string }) {
  if (!s.landing.partners_on) return null;
  const t = await getTranslations("landing");
  const cards = [
    ...(s.services.shop ? [{ k: "sell", icon: Store, title: t("sellTitle", { name }), text: t("sellText", { name }), cta: t("sellCta"), href: s.landing.sell_link || "/apply?type=shop" }] : []),
    { k: "courier", icon: Bike, title: t("courierTitle", { name }), text: t("courierText"), cta: t("courierCta"), href: s.landing.courier_link || "/apply?type=courier" },
  ];
  return (
    <section aria-labelledby="home-partners" data-testid="home-partners">
      <h2 id="home-partners" className="mb-5 text-xl font-semibold tracking-tight sm:text-2xl">{t("partnersTitle", { name })}</h2>
      <div className="grid gap-4 md:grid-cols-2">
        {cards.map((c) => (
          <div key={c.k} className="relative isolate flex flex-col gap-4 overflow-hidden rounded-2xl bg-sidebar bg-lines p-6 text-sidebar-foreground sm:flex-row sm:items-center sm:p-8">
            <div className="pointer-events-none absolute -top-16 -right-16 -z-10 size-48 rounded-full bg-accent/20 blur-3xl" aria-hidden />
            <span className="inline-flex size-14 shrink-0 items-center justify-center rounded-2xl bg-white/10">
              <c.icon className="size-7" aria-hidden />
            </span>
            <div className="min-w-0 flex-1 space-y-1">
              <p className="text-lg font-semibold">{c.title}</p>
              <p className="text-sm opacity-85">{c.text}</p>
            </div>
            <Button variant="accent" asChild className="self-start sm:self-center">
              <SiteLink href={c.href} testId={`home-${c.k}-cta`}>{c.cta} <ArrowRight /></SiteLink>
            </Button>
          </div>
        ))}
      </div>
    </section>
  );
}

export async function LandingReviews({ s, locale }: { s: SiteSettings; locale: Locale }) {
  if (!s.landing.reviews_on || s.landing.reviews.length === 0) return null;
  const t = await getTranslations("landing");
  const pick = pickFor(locale);
  return (
    <section aria-labelledby="home-reviews" data-testid="home-reviews">
      <h2 id="home-reviews" className="mb-5 text-xl font-semibold tracking-tight sm:text-2xl">{t("reviewsTitle")}</h2>
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {s.landing.reviews.map((r, i) => (
          <li key={i} className="flex flex-col gap-3 rounded-2xl border bg-card p-5">
            <span className="flex gap-0.5 text-accent" role="img" aria-label={t("stars", { count: r.stars })}>
              {[1, 2, 3, 4, 5].map((n) => <Star key={n} className={`size-4 ${n <= r.stars ? "fill-current" : "opacity-30"}`} aria-hidden />)}
            </span>
            <blockquote className="flex-1 text-sm">“{pick(r.text)}”</blockquote>
            <p className="text-sm font-semibold">— {r.name}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
