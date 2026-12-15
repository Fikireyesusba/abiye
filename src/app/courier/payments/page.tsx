import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PaymentHistory, type PaymentHistoryData } from "@/components/payments/payment-history";
import { requirePermission } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Payment history" };

/** The courier's payment history: every payment from Abiye with the deliveries, bonuses and deductions it covered. */
export default async function CourierPaymentsPage() {
  await requirePermission("deliveries.own");
  const { data, error } = await (await createSupabaseServerClient()).rpc("courier_payouts_history");
  const back = <Link href="/courier/earnings" className="inline-flex items-center gap-1 text-sm text-muted-foreground"><ArrowLeft className="size-4" aria-hidden /> Earnings</Link>;
  if (error || !data) {
    return <div className="space-y-4">{back}<p className="rounded-xl border bg-card p-6 text-center text-muted-foreground" data-testid="not-owner">Payment history is not available.</p></div>;
  }
  return (
    <div className="space-y-5">
      {back}
      <h1 className="text-xl font-semibold">Payment history</h1>
      <PaymentHistory data={data as unknown as PaymentHistoryData} payee="you" missingBank="No bank account yet — add it in Profile." />
      <Link href="/courier/profile#bank" className="text-sm text-primary hover:underline" data-testid="change-bank-link">Bank account &amp; change requests ›</Link>
    </div>
  );
}
