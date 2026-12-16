import type { Metadata } from "next";
import { getAppLang } from "@/lib/i18n/app-lang";
import { makeT } from "@/lib/i18n/app-text";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { LicencePeople, Statements, etb, type LicencePerson, type Statement } from "@/components/billing/billing-view";
import { requirePermission } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Fees" };
type MerchantBilling = { price_etb: number | null; commission_pct: number | null; people: LicencePerson[]; months: Statement[] };

/** Abiye Business app → Billing (owner): Abiye's commission on sales, user licences and who uses them. */
export default async function BusinessBillingPage() {
  await requirePermission("partner.own");
  const t = makeT(await getAppLang());
  const { data, error } = await (await createSupabaseServerClient()).rpc("merchant_billing");
  const back = <Link href="/business/shop" className="inline-flex items-center gap-1 text-sm text-muted-foreground"><ArrowLeft className="size-4" aria-hidden /> {t("Shop settings")}</Link>;
  if (error || !data) return <div className="space-y-4">{back}<p className="rounded-xl border bg-card p-6 text-center text-muted-foreground" data-testid="not-owner">{t("Only the shop owner can see Fees.")}</p></div>;
  const b = data as unknown as MerchantBilling;
  const price = b.price_etb === null ? null : Number(b.price_etb);
  return (
    <div className="space-y-5">
      {back}
      <h1 className="text-xl font-semibold">{t("Fees")}</h1>
      <section className="space-y-2 rounded-xl border bg-card p-4 text-sm" data-testid="billing-plan">
        <p><span className="font-medium">{t("Commission:")}</span> {b.commission_pct ?? "—"}%</p>
        <p><span className="font-medium">{t("Users:")}</span> {t("extra user licence")}{price !== null ? <> <strong>{etb(price)}</strong> {t("per month")}</> : ` — ${t("price set by Abiye")}`}.</p>
      </section>
      <section className="rounded-xl border bg-card p-4">
        <h2 className="mb-2 font-medium">{t("Staff accounts")}</h2>
        <LicencePeople people={b.people} price={price} t={t} />
      </section>
      <section className="rounded-xl border bg-card p-4">
        <h2 className="mb-2 font-medium">{t("Statements")}</h2>
        <Statements months={b.months} t={t} />
      </section>
    </div>
  );
}
