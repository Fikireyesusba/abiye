import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PaymentHistory, type PaymentHistoryData } from "@/components/payments/payment-history";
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
      <PaymentHistory data={data as unknown as PaymentHistoryData} payee="your shop" missingBank="No bank account yet — send your bank details to the Abiye office." />
    </div>
  );
}
