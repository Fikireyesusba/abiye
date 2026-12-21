import type { Metadata } from "next";
import { getAppLang } from "@/lib/i18n/app-lang";
import { makeT } from "@/lib/i18n/app-text";
import { PaymentHistory, type PaymentHistoryData } from "@/components/payments/payment-history";
import { LockedBank } from "@/components/requests/partner-requests";
import { ActionForm } from "@/components/admin/action-form";
import { Field, fieldClass } from "@/components/admin/ui";
import { AppPageTitle } from "@/components/app-ui/details";
import { requirePermission } from "@/lib/auth/guards";
import { saveMyBank } from "@/lib/courier/actions";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Payouts & bank" };

/** Courier → Payouts & bank: the bank account Abiye pays into and every payment with what it covered. */
export default async function CourierPaymentsPage() {
  await requirePermission("deliveries.own");
  const lang = await getAppLang();
  const t = makeT(lang);
  const { data, error } = await (await createSupabaseServerClient()).rpc("courier_payouts_history");
  if (error || !data) {
    return <div className="space-y-4"><AppPageTitle title={t("Payouts & bank")} /><p className="rounded-xl border bg-card p-6 text-center text-muted-foreground" data-testid="not-owner">{t("Payouts are not available.")}</p></div>;
  }
  const hist = data as unknown as PaymentHistoryData;
  return (
    <div className="space-y-5">
      <AppPageTitle title={t("Payouts & bank")} />
      <section id="bank" className="space-y-2 rounded-2xl border bg-card p-4" data-testid="my-bank">
        <h2 className="font-medium">{t("Payout bank account")}</h2>
        {hist.bank_on_file ? <LockedBank bank={hist.bank_on_file} testId="bank-locked" /> : (
          <ActionForm action={saveMyBank} submitLabel="Save bank account" locked={false} resetOnSuccess className="space-y-3">
            <Field label={t("Bank")}><input name="bank_name" required maxLength={80} placeholder={t("e.g. Commercial Bank of Ethiopia")} className={fieldClass} /></Field>
            <Field label={t("Account name")}><input name="account_holder" required maxLength={120} className={fieldClass} /></Field>
            <Field label={t("Account number")}><input name="account_number" required maxLength={34} inputMode="numeric" autoComplete="off" className={fieldClass} /></Field>
          </ActionForm>
        )}
      </section>
      <PaymentHistory data={hist} payee={t("you")} missingBank={t("No bank account yet.")} lang={lang} showBank={false} />
    </div>
  );
}
