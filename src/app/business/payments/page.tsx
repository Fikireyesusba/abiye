import type { Metadata } from "next";
import { getAppLang } from "@/lib/i18n/app-lang";
import { makeT } from "@/lib/i18n/app-text";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { ActionForm } from "@/components/admin/action-form";
import { Field, fieldClass } from "@/components/admin/ui";
import { PaymentHistory, type PaymentHistoryData } from "@/components/payments/payment-history";
import { LockedBank } from "@/components/requests/partner-requests";
import { saveShopBank } from "@/lib/business/bank-actions";
import { requirePermission } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Payouts" };

/** The shop owner's payment history: every payment from Abiye with what it covered (agents do not see it). */
export default async function BusinessPaymentsPage() {
  await requirePermission("partner.own");
  const lang = await getAppLang();
  const t = makeT(lang);
  const { data, error } = await (await createSupabaseServerClient()).rpc("merchant_payouts");
  const back = <Link href="/business/earnings" className="inline-flex items-center gap-1 text-sm text-muted-foreground"><ArrowLeft className="size-4" aria-hidden /> {t("Sales & pay")}</Link>;
  if (error || !data) {
    return <div className="space-y-4">{back}<p className="rounded-xl border bg-card p-6 text-center text-muted-foreground" data-testid="not-owner">{t("Only the shop owner can see the payment history.")}</p></div>;
  }
  return (
    <div className="space-y-5">
      {back}
      <h1 className="text-xl font-semibold">{t("Payouts")}</h1>
      <PaymentHistory data={data as unknown as PaymentHistoryData} payee={t("your shop")} missingBank={t("No bank account yet — add it below so Abiye can pay your shop.")} lang={lang} />
      <section id="bank" className="rounded-xl border bg-card p-4" data-testid="shop-bank">
        <h2 className="mb-2 text-sm font-medium">{t("The shop's bank account")}</h2>
        {(data as unknown as PaymentHistoryData).bank_on_file ? (
          <LockedBank bank={(data as unknown as PaymentHistoryData).bank_on_file!} testId="bank-locked" />
        ) : (
          <ActionForm action={saveShopBank} submitLabel="Save bank account" locked={false} resetOnSuccess className="space-y-3">
            <Field label={t("Bank")}><input name="bank_name" required maxLength={80} placeholder={t("e.g. Commercial Bank of Ethiopia")} className={fieldClass} /></Field>
            <Field label={t("Account name")}><input name="account_holder" required maxLength={120} className={fieldClass} /></Field>
            <Field label={t("Account number")}><input name="account_number" required maxLength={34} inputMode="numeric" autoComplete="off" className={fieldClass} /></Field>
            <p className="text-xs text-muted-foreground">{t("Every owner of the shop gets an email. Once saved the account is locked; a later change is a request to Abiye.")}</p>
          </ActionForm>
        )}
      </section>
    </div>
  );
}
