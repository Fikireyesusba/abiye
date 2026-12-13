import { formatDateTime } from "@/lib/datetime";
import { formatETB, toSantim } from "@/lib/money";

const etb = (n: number | string | null | undefined) => formatETB(toSantim(Number(n ?? 0)));
const day = (d: string | null | undefined) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) : "");

export type PayBank = { bank_name: string; account_holder: string; account_ending: string } | null;
type Line = { order_number: string | null; kind: string; reason: string | null; amount_etb: number; earned_at: string };
type Payment = { id: string; paid_at: string; period_end: string | null; amount_etb: number; reference: string | null; note: string | null; bank: PayBank; lines: Line[] };
export type PaymentHistoryData = { bank_on_file: PayBank; current_period_end: string; payments: Payment[] };

/** Payment history for a shop owner (Business app) or a courier (courier app): bank on file + every payment and what it covered. */
export function PaymentHistory({ data, payee, missingBank }: { data: PaymentHistoryData; payee: string; missingBank: string }) {
  const total = data.payments.reduce((a, p) => a + Number(p.amount_etb), 0);
  return (
    <>
      <div className="rounded-xl border bg-card p-4 text-sm" data-testid="bank-on-file">
        <p className="text-xs text-muted-foreground">Abiye pays {payee} to</p>
        {data.bank_on_file
          ? <p className="font-medium">{data.bank_on_file.bank_name} · {data.bank_on_file.account_holder} · account ending {data.bank_on_file.account_ending}</p>
          : <p className="text-warning">{missingBank}</p>}
        <p className="mt-1 text-xs text-muted-foreground">Wrong account? Tell the Abiye office before the next pay day (after {day(data.current_period_end)}).</p>
      </div>
      {data.payments.length === 0 ? <p className="text-sm text-muted-foreground">No payments yet.</p> : (
        <>
          <p className="text-sm text-muted-foreground">{data.payments.length} payments · {etb(total)} in total</p>
          <ul className="space-y-3" data-testid="payment-history">
            {data.payments.map((p) => (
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
    </>
  );
}
