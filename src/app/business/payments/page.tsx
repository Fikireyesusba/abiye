import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { ActionForm } from "@/components/admin/action-form";
import { Field, fieldClass } from "@/components/admin/ui";
import { PaymentHistory, type PaymentHistoryData } from "@/components/payments/payment-history";
import { saveShopBank } from "@/lib/business/bank-actions";
import { requirePermission } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Payment history" };

/** The shop owner's payment history: every payment from Abiye with what it covered (agents do not see it). */
export default async function BusinessPaymentsPage() {
  await requirePermission("partner.own");
  const { data, error } = await (await createSupabaseServerClient()).rpc("merchant_payouts");
  const back = <Link href="/business/earnings" className="inline-flex items-center gap-1 text-sm text-muted-foreground"><ArrowLeft className="size-4" aria-hidden /> Earnings</Link>;
  if (error || !data) {
    return <div className="space-y-4">{back}<p className="rounded-xl border bg-card p-6 text-center text-muted-foreground" data-testid="not-owner">Only the shop owner can see the payment history.</p></div>;
  }
  return (
    <div className="space-y-5">
      {back}
      <h1 className="text-xl font-semibold">Payment history</h1>
      <PaymentHistory data={data as unknown as PaymentHistoryData} payee="your shop" missingBank="No bank account yet — add it below so Abiye can pay your shop." />
      <section id="bank" className="rounded-xl border bg-card p-4" data-testid="shop-bank">
        <details>
          <summary className="cursor-pointer text-sm font-medium text-primary">{(data as unknown as PaymentHistoryData).bank_on_file ? "Change the shop's bank account" : "Add the shop's bank account"}</summary>
          <ActionForm action={saveShopBank} submitLabel="Save bank account" locked={false} resetOnSuccess className="mt-3 space-y-3">
            <Field label="Bank"><input name="bank_name" required maxLength={80} defaultValue={(data as unknown as PaymentHistoryData).bank_on_file?.bank_name ?? ""} placeholder="e.g. Commercial Bank of Ethiopia" className={fieldClass} /></Field>
            <Field label="Account name"><input name="account_holder" required maxLength={120} defaultValue={(data as unknown as PaymentHistoryData).bank_on_file?.account_holder ?? ""} className={fieldClass} /></Field>
            <Field label="Account number"><input name="account_number" required maxLength={34} inputMode="numeric" autoComplete="off" className={fieldClass} /></Field>
            <p className="text-xs text-muted-foreground">Every owner of the shop gets an email when it changes. The Abiye office may call you to check before the next payment.</p>
          </ActionForm>
        </details>
      </section>
    </div>
  );
}
