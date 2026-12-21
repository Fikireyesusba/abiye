import type { Metadata } from "next";
import { AppPageTitle } from "@/components/app-ui/details";
import { getLocale, getTranslations } from "next-intl/server";
import { CopyButton } from "@/components/shop/copy-button";
import { requireCustomer } from "@/lib/account/session";
import { formatDateTime } from "@/lib/datetime";
import { formatETB, toSantim } from "@/lib/money";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { Locale } from "@/i18n/config";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t("account.offers"), robots: { index: false } };
}

export default async function MyOffersPage() {
  await requireCustomer("/account/offers");
  const [t, locale] = await Promise.all([getTranslations(), getLocale() as Promise<Locale>]);
  const { data: offers } = await (await createSupabaseServerClient()).rpc("my_offers");
  return (
    <div className="mx-auto w-full max-w-xl space-y-5 px-4 py-6 sm:py-10">
      <AppPageTitle title={t("account.offers")} count={offers?.length ?? 0} />
      {!offers?.length ? <p className="text-sm text-muted-foreground">{t("account.noOffers")}</p> : (
          <ul id="offers" className="grid scroll-mt-24 gap-3" data-testid="my-offers">
                {offers.map((o) => (
                  <li key={o.code} className="space-y-1.5 rounded-2xl border border-accent/50 bg-card p-4 text-sm shadow-sm">
                    <p className="font-semibold">{(locale === "am" ? o.title_am : o.title_en) || o.title_en}</p>
                    {(locale === "am" ? o.description_am : o.description_en) && <p className="text-muted-foreground">{locale === "am" ? o.description_am : o.description_en}</p>}
                    <p className="text-lg font-semibold text-primary">
                      {o.discount_type === "percent" ? t("home.percentOff", { value: Number(o.discount_value) }) : t("home.amountOff", { amount: formatETB(toSantim(o.discount_value), locale) })}
                    </p>
                    <div className="flex items-center gap-2">
                      <span className="rounded-md border border-dashed border-primary/50 bg-primary/5 px-2 py-1 font-mono text-base font-semibold tracking-wide">{o.code}</span>
                      <CopyButton value={o.code} />
                    </div>
                    {Number(o.min_order_etb) > 0 && <p className="text-xs text-muted-foreground">{t("account.offerMin", { amount: formatETB(toSantim(o.min_order_etb), locale) })}</p>}
                    {o.ends_at && <p className="text-xs text-muted-foreground">{t("account.offerUntil", { date: formatDateTime(o.ends_at, locale) })}</p>}
                  </li>
                ))}
              </ul>
      )}
    </div>
  );
}
