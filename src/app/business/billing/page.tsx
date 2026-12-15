import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { LicencePeople, Statements, etb, type LicencePerson, type Statement } from "@/components/billing/billing-view";
import { requirePermission } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Billing" };
type MerchantBilling = { price_etb: number | null; commission_pct: number | null; people: LicencePerson[]; months: Statement[] };

/** Abiye Business app → Billing (owner): Abiye's commission on sales, user licences and who uses them. */
export default async function BusinessBillingPage() {
  await requirePermission("partner.own");
  const { data, error } = await (await createSupabaseServerClient()).rpc("merchant_billing");
  const back = <Link href="/business/shop" className="inline-flex items-center gap-1 text-sm text-muted-foreground"><ArrowLeft className="size-4" aria-hidden /> My shop</Link>;
  if (error || !data) return <div className="space-y-4">{back}<p className="rounded-xl border bg-card p-6 text-center text-muted-foreground" data-testid="not-owner">Only the shop owner can see Billing.</p></div>;
  const b = data as unknown as MerchantBilling;
  const price = b.price_etb === null ? null : Number(b.price_etb);
  return (
    <div className="space-y-5">
      {back}
      <h1 className="text-xl font-semibold">Billing</h1>
      <section className="space-y-2 rounded-xl border bg-card p-4 text-sm" data-testid="billing-plan">
        <p><span className="font-medium">Commission:</span> {b.commission_pct ?? "—"}% of each sale (kept by Abiye when it pays you).</p>
        <p><span className="font-medium">Users:</span> 1 user is free (the owner). Each extra user is a licence{price !== null ? <> at <strong>{etb(price)}</strong> per month</> : " (price set by Abiye)"}, counted by the day they are active and taken from your next payment. Switch someone off in Team to stop paying for them.</p>
      </section>
      <section className="rounded-xl border bg-card p-4">
        <h2 className="mb-2 font-medium">Users and licences</h2>
        <LicencePeople people={b.people} price={price} />
      </section>
      <section className="rounded-xl border bg-card p-4">
        <h2 className="mb-2 font-medium">Monthly statements</h2>
        <Statements months={b.months} />
      </section>
    </div>
  );
}
