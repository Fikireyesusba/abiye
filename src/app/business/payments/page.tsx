import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requirePermission } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/datetime";
import { formatETB, toSantim } from "@/lib/money";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Payment history" };
const etb = (n: number | string | null | undefined) => formatETB(toSantim(Number(n ?? 0)));
const day = (d: string | null | undefined) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) : "");

type Bank = { bank_name: string; account_holder: string; account_ending: string } | null;
type Line = { order_number: string; kind: string; reason: string | null; amount_etb: number; earned_at: string };
type Payment = { id: string; paid_at: string; period_end: string | null; amount_etb: number; orders: number; reference: string | null; note: string | null; bank: Bank; lines: Line[] };
type History = { bank_on_file: Bank; current_period_end: string; payments: Payment[] };

/** The shop owner's payment history: every payment from Abiye with what it covered (agents do not see it). */
export default async function BusinessPaymentsPage() {
  await requirePermission("partner.own");
  const { data, error } = await (await createSupabaseServerClient()).rpc("merchant_payouts");
  const back = <Link href="/business/earnings" className="inline-flex items-center gap-1 text-sm text-muted-foreground"><ArrowLeft className="size-4" aria-hidden /> Earnings</Link>;
  if (error || !data) {
    return <div className="space-y-4">{back}<p className="rounded-xl border bg-card p-6 text-center text-muted-foreground" data-testid="not-owner">Only the shop owner can see the payment history.</p></div>;
  }
  const h = data as unknown as History;
  const total = h.payments.reduce((a, p) => a + Number(p.amount_etb), 0);
  return (
    <div className="space-y-5">
      {back}
      <h1 className="text-xl font-semibold">Payment history</h1>
      <div className="rounded-xl border bg-card p-4 text-sm" data-testid="bank-on-file">
        <p className="text-xs text-muted-foreground">Abiye pays your shop to</p>
        {h.bank_on_file
          ? <p className="font-medium">{h.bank_on_file.bank_name} · {h.bank_on_file.account_holder} · account ending {h.bank_on_file.account_ending}</p>
          : <p className="text-warning">No bank account yet — send your bank details to the Abiye office.</p>}
        <p className="mt-1 text-xs text-muted-foreground">Wrong account? Tell the Abiye office before the next pay day (after {day(h.current_period_end)}).</p>
      </div>
      {h.payments.length === 0 ? <p className="text-sm text-muted-foreground">No payments yet.</p> : (
        <>
          <p className="text-sm text-muted-foreground">{h.payments.length} payments · {etb(total)} in total</p>
          <ul className="space-y-3" data-testid="payment-history">
            {h.payments.map((p) => (
              <li key={p.id} className="rounded-xl border bg-card text-sm">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 p-4">
                  <span className="text-lg font-semibold tabular-nums text-primary">{etb(p.amount_etb)}</span>
                  <span className="text-xs text-muted-foreground">paid {formatDateTime(p.paid_at, "en")}</span>
                  <span className="w-full text-xs text-muted-foreground">
                    {p.period_end ? `For earnings up to ${day(p.period_end)}` : "Earlier payment"}
                    {p.reference ? ` · ref ${p.reference}` : ""}
                    {p.bank ? ` · ${p.bank.bank_name} ending ${p.bank.account_ending}` : ""}
                  </span>
                  {p.note && <span className="w-full text-xs">{p.note}</span>}
                </div>
                {p.lines.length > 0 && (
                  <details className="border-t">
                    <summary className="cursor-pointer px-4 py-2 text-xs text-primary">What this payment covers ({p.lines.length})</summary>
                    <ul className="divide-y text-xs">
                      {p.lines.map((l, i) => (
                        <li key={i} className="flex items-center gap-2 px-4 py-1.5">
                          {l.kind === "adjustment"
                            ? <span><span className="font-medium">{Number(l.amount_etb) > 0 ? "Bonus" : "Deduction"}</span> · {l.reason}</span>
                            : <span className="font-mono">{l.order_number}{l.kind === "sale" && <span className="ml-1 font-sans text-primary">sale</span>}</span>}
                          <span className="text-muted-foreground">{formatDateTime(l.earned_at, "en")}</span>
                          <span className={`ml-auto tabular-nums ${Number(l.amount_etb) < 0 ? "text-destructive" : ""}`}>{etb(l.amount_etb)}</span>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
