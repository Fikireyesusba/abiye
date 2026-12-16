import type { Metadata } from "next";
import { getAppLang } from "@/lib/i18n/app-lang";
import { makeT } from "@/lib/i18n/app-text";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PaymentHistory, type PaymentHistoryData } from "@/components/payments/payment-history";
import { requirePermission } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Payouts" };

/** The courier's payment history: every payment from Abiye with the deliveries, bonuses and deductions it covered. */
export default async function CourierPaymentsPage() {
  await requirePermission("deliveries.own");
  const lang = await getAppLang();
  const t = makeT(lang);
  const { data, error } = await (await createSupabaseServerClient()).rpc("courier_payouts_history");
  const back = <Link href="/courier/earnings" className="inline-flex items-center gap-1 text-sm text-muted-foreground"><ArrowLeft className="size-4" aria-hidden /> {t("My pay")}</Link>;
  if (error || !data) {
    return <div className="space-y-4">{back}<p className="rounded-xl border bg-card p-6 text-center text-muted-foreground" data-testid="not-owner">{t("Payouts are not available.")}</p></div>;
  }
  return (
    <div className="space-y-5">
      {back}
      <h1 className="text-xl font-semibold">{t("Payouts")}</h1>
      <PaymentHistory data={data as unknown as PaymentHistoryData} payee={t("you")} missingBank={t("No bank account yet — add it in Profile.")} lang={lang} />
      <Link href="/courier/profile#bank" className="text-sm text-primary hover:underline" data-testid="change-bank-link">{t("Bank account & change requests")} ›</Link>
    </div>
  );
}
