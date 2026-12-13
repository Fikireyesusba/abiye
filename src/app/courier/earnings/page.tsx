import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/datetime";

const formatDay = (d: string | undefined) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) : "the next pay day");
import { formatETB, toSantim } from "@/lib/money";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Earnings" };
const etb = (n: number | string | null | undefined) => formatETB(toSantim(Number(n ?? 0)));

/** What the courier earned (the city's delivery price per delivered order), what is still to be paid, and past payments. */
export default async function CourierEarningsPage() {
  const ctx = await requirePermission("deliveries.own");
  const supabase = await createSupabaseServerClient();
  const { data: sched } = await supabase.rpc("payout_schedule");
  const schedule = formatDay((sched as { current_period_end?: string } | null)?.current_period_end);
  const [{ data: me }, { data: earnings }, { data: payouts }] = await Promise.all([
    supabase.rpc("courier_me"),
    supabase.from("courier_earnings").select("id, order_number, amount_etb, earned_at, payout_id, kind, reason, trip_note").eq("courier_id", ctx.userId)
      .order("earned_at", { ascending: false }).limit(100),
    supabase.from("courier_payouts").select("id, amount_etb, deliveries, reference, paid_at").eq("courier_id", ctx.userId).order("paid_at", { ascending: false }).limit(24),
  ]);
  const m = (me ?? {}) as Record<string, number | string>;
  const cards = [
    { label: "Today", value: etb(m.today_etb), hint: `${m.today_delivered ?? 0} deliveries` },
    { label: "This month", value: etb(m.month_etb) },
    { label: "To be paid", value: etb(m.unpaid_etb), strong: true },
    { label: "Delivered (all time)", value: String(m.total_delivered ?? 0) },
  ];
  return (
    <div className="space-y-5">
      <h1 className="text-xl font-semibold">Earnings</h1>
      <div className="grid grid-cols-2 gap-3" data-testid="earning-cards">
        {cards.map((c) => (
          <div key={c.label} className={`rounded-xl border bg-card p-3 ${c.strong ? "border-primary/40" : ""}`}>
            <p className="text-xs text-muted-foreground">{c.label}</p>
            <p className={`text-lg font-semibold tabular-nums ${c.strong ? "text-primary" : ""}`}>{c.value}</p>
            {c.hint && <p className="text-xs text-muted-foreground">{c.hint}</p>}
          </div>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">For every order you deliver with the customer&apos;s PIN you earn the full delivery price of that city.</p>
      <p className="text-xs text-muted-foreground" data-testid="payout-schedule">Payments are made twice a month: after the 15th and after the last day of the month, for what you earned up to that day (deductions are taken off first). Next payment covers earnings up to <strong>{schedule}</strong>.</p>
      <section className="space-y-2">
        <h2 className="text-sm font-medium">Deliveries</h2>
        {(earnings ?? []).length === 0 ? <p className="text-sm text-muted-foreground">No deliveries yet.</p> : (
          <ul className="divide-y rounded-xl border bg-card text-sm" data-testid="earnings-list">
            {(earnings ?? []).map((e) => (
              <li key={e.id} className="flex items-center gap-2 px-4 py-2">
                {e.kind === "adjustment"
                  ? <span className="text-xs"><span className="font-medium">{Number(e.amount_etb) > 0 ? "Bonus" : "Deduction"}</span> · {e.reason}</span>
                  : <span><span className="font-mono">{e.order_number}</span>{e.trip_note && <span className="block text-xs text-muted-foreground" data-testid="trip-note">{e.trip_note}</span>}</span>}
                <span className="text-xs text-muted-foreground">{formatDateTime(e.earned_at, "en")}</span>
                <span className="ml-auto tabular-nums">{etb(e.amount_etb)}</span>
                <span className={`w-12 text-right text-xs ${e.payout_id ? "text-success" : "text-muted-foreground"}`}>{e.payout_id ? "paid" : "unpaid"}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-medium">Payments received</h2>
          <Link href="/courier/payments" className="text-xs text-primary hover:underline" data-testid="payment-history-link">Full payment history ›</Link>
        </div>
        {(payouts ?? []).length === 0 ? <p className="text-sm text-muted-foreground">No payments yet.</p> : (
          <ul className="divide-y rounded-xl border bg-card text-sm">
            {(payouts ?? []).map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-2 px-4 py-2">
                <span className="font-medium tabular-nums">{etb(p.amount_etb)}</span>
                <span className="text-xs text-muted-foreground">{p.deliveries} deliveries{p.reference ? ` · ref ${p.reference}` : ""}</span>
                <span className="ml-auto text-xs text-muted-foreground">{formatDateTime(p.paid_at, "en")}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
