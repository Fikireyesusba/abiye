import { zoneDayStartIso } from "@/lib/datetime";
import type { Metadata } from "next";
import Link from "next/link";
import { PrintButton } from "@/components/admin/print-button";
import { DatabaseUpdateNeeded, PageHeader, Panel, Table, Td, fieldClass, isMissingDbFunction } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { reportRange, reportTitle, type SalesReport } from "@/lib/admin/sales-report";
import { requirePermission } from "@/lib/auth/guards";
import { first } from "@/lib/catalog/search";
import { formatDateTime, zoneToday } from "@/lib/datetime";
import { formatETB, toSantim } from "@/lib/money";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";
import { formatDay } from "@/lib/datetime";
import { DateInput } from "@/components/ui/date-input";

export const metadata: Metadata = { title: "Sales reports" };

const etb = (v: number) => formatETB(toSantim(Number(v ?? 0)), "en");

function Row({ label, value, strong, muted }: { label: string; value: string | number; strong?: boolean; muted?: boolean }) {
  return (
    <div className={cn("flex justify-between gap-4 py-1.5", strong && "border-t pt-2.5 text-base font-semibold", muted && "pl-4 text-muted-foreground")}>
      <dt>{label}</dt><dd className="tabular-nums">{value}</dd>
    </div>
  );
}

export default async function ReportsPage({ searchParams }: PageProps<"/admin/reports">) {
  const ctx = await requirePermission("analytics.view");
  const sp = await searchParams;
  const today = zoneToday();
  const range = reportRange(first(sp.kind), first(sp.value), today);
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_sales_report", { p_from: range.from, p_to: range.to });
  if (isMissingDbFunction(error)) return <DatabaseUpdateNeeded title="Sales reports" migration="20261120000033_sales_reports.sql" />;
  if (error || !data) throw new Error("Could not load the report");
  const r = data as unknown as SalesReport;
  // Money back to customers in the same period (by refund date) → net sales.
  const dayStart = (d: string) => zoneDayStartIso(d);
  const after = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
  const { data: refunds } = await supabase.rpc("admin_refunds", { p_from: dayStart(range.from), p_to: dayStart(after(range.to)) });
  const refundTotal = (refunds ?? []).reduce((a, x) => a + Number(x.amount_etb), 0);
  const t = r.totals;
  const title = reportTitle(range);

  return (
    <>
      {/* Laptop: the title, date pickers and Print stay at the top while the report scrolls below them. */}
      <div className="z-20 -mx-4 -mt-4 bg-background/90 px-4 pt-4 backdrop-blur-md sm:-mx-6 sm:-mt-6 sm:px-6 sm:pt-6 lg:sticky lg:top-0 lg:-mx-8 lg:px-8 print:hidden">
        <PageHeader title="Sales reports" />
        <div className="flex flex-wrap items-end gap-3 pb-4">
          <form method="get" className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="kind" value="day" />
            <label className="text-sm">Day<DateInput name="value" defaultValue={range.kind === "day" ? range.value : today} max={today} className={`${fieldClass} mt-1 block`} /></label>
            <Button type="submit" variant={range.kind === "day" ? "default" : "outline"}>Daily closing</Button>
          </form>
          <form method="get" className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="kind" value="month" />
            <label className="text-sm">Month<DateInput kind="month" name="value" defaultValue={range.kind === "month" ? range.value : today.slice(0, 7)} max={today.slice(0, 7)} className={`${fieldClass} mt-1 block`} /></label>
            <Button type="submit" variant={range.kind === "month" ? "default" : "outline"}>Monthly statement</Button>
          </form>
          <div className="ml-auto flex gap-2">
            <PrintButton />
          </div>
        </div>
      </div>

      <h2 className="mt-2 mb-1 text-xl font-semibold">{title}</h2>
      <p className="mb-5 text-sm text-muted-foreground">Period {formatDay(r.from)} to {formatDay(r.to)} (Warsaw time) · printed by {ctx.fullName} · {formatDateTime(new Date().toISOString(), "en")}</p>

      <div className="grid gap-4 lg:grid-cols-2 print:grid-cols-2">
        <Panel title="Sales">
          <dl className="text-sm">
            <Row label="Orders placed" value={t.orders_placed} />
            <Row label="Orders paid" value={t.orders_paid} />
            <Row label="Products" value={etb(t.products_sales)} muted />
            <Row label="Delivery fees" value={etb(t.delivery_fees)} muted />
            <Row label="Discounts given" value={`−${etb(t.discounts)}`} muted />
            <Row label="Sales (paid orders)" value={etb(t.sales)} strong />
            <Row label={`Refunds (money back, ${(refunds ?? []).length})`} value={`−${etb(refundTotal)}`} muted />
            <Row label="Net sales (after refunds)" value={etb(Number(t.sales) - refundTotal)} strong />
            <Row label="Average paid order" value={etb(t.average_order)} />
          </dl>
        </Panel>
        <Panel title="Money in">
          <dl className="text-sm">
            <Row label="Online orders paid by bank transfer" value={etb(t.paid_by_bank)} />
            <Row label={`Paid online — Chapa, telebirr … (${t.paid_online_count ?? 0})`} value={etb(t.paid_online ?? 0)} />
            {Number(t.in_store_count ?? 0) > 0 && (
              <>
                <Row label={`In-store sales (${t.in_store_count})`} value={etb(t.in_store_sales ?? 0)} />
                <Row label="Cash · Mobile money · Bank transfer" value={`${etb(t.in_store_cash ?? 0)} · ${etb(t.in_store_mobile ?? 0)} · ${etb(t.in_store_bank ?? 0)}`} muted />
              </>
            )}
            <Row label={`Wallet top-ups verified (${t.topups_count})`} value={etb(t.topups_amount)} />
            <Row label="Money in" value={etb(t.cash_in)} strong />
            <Row label="Orders paid with customer balance" value={etb(t.paid_by_wallet)} />
            {(t.cancelled_after_payment_count > 0 || Number(t.wallet_refunds) > 0) && (
              <>
                <Row label={`Cancelled after payment (${t.cancelled_after_payment_count})`} value="" />
                <Row label="Bank transfers to refund" value={etb(t.cancelled_after_payment_bank)} muted />
                {Number(t.cancelled_after_payment_online ?? 0) > 0 && <Row label="Online payments to refund (provider dashboard)" value={etb(t.cancelled_after_payment_online ?? 0)} muted />}
                <Row label="Refunded to customer balances" value={etb(t.wallet_refunds)} muted />
              </>
            )}
          </dl>
        </Panel>
      </div>

      <h3 className="mt-6 mb-2 font-semibold">By bank account</h3>
      <Table scroll height="h-64" searchFrom={1} head={["Bank", "Account", "Orders", "Order payments", "Top-ups", "Top-up amount", "Total in"]} empty="No money received in this period.">
        {r.by_bank.map((b) => (
          <tr key={`${b.bank}-${b.account}`}>
            <Td>{b.bank}</Td><Td className="font-mono text-xs">{b.account}</Td><Td className="tabular-nums">{b.orders}</Td>
            <Td className="tabular-nums">{etb(b.orders_amount)}</Td><Td className="tabular-nums">{b.topups}</Td>
            <Td className="tabular-nums">{etb(b.topups_amount)}</Td><Td className="font-semibold tabular-nums">{etb(b.total)}</Td>
          </tr>
        ))}
      </Table>

      {range.kind === "month" && (
        <>
          <h3 className="mt-6 mb-2 font-semibold">By day</h3>
          <Table scroll height="h-96" searchFrom={1} head={["Day", "Placed", "Paid", "Sales", "Bank", "Online", "Balance", "Top-ups"]}>
            {r.by_day.map((d) => (
              <tr key={d.day}>
                <Td><Link href={`/admin/reports?kind=day&value=${d.day}`} className="text-primary hover:underline print:text-foreground">{formatDay(d.day)}</Link></Td>
                <Td className="tabular-nums">{d.placed}</Td><Td className="tabular-nums">{d.paid}</Td><Td className="tabular-nums">{etb(d.sales)}</Td>
                <Td className="tabular-nums">{etb(d.bank)}</Td><Td className="tabular-nums">{etb(d.online ?? 0)}</Td><Td className="tabular-nums">{etb(d.wallet)}</Td><Td className="tabular-nums">{etb(d.topups)}</Td>
              </tr>
            ))}
          </Table>
        </>
      )}

      <div className="mt-6 grid gap-4 lg:grid-cols-2 print:grid-cols-2">
        <div>
          <h3 className="mb-2 font-semibold">Payments verified by</h3>
          <Table scroll height="h-72" searchFrom={1} head={["Staff member", "Payments", "Amount"]} empty="No bank payments verified.">
            {r.by_staff.map((s, i) => (
              <tr key={i}><Td>{s.name ?? "Unknown"}</Td><Td className="tabular-nums">{s.payments}</Td><Td className="tabular-nums">{etb(s.amount)}</Td></tr>
            ))}
          </Table>
        </div>
        <div>
          <h3 className="mb-2 font-semibold">Top products</h3>
          <Table scroll height="h-72" searchFrom={1} head={["Product", "Qty", "Amount"]} empty="No products sold.">
            {r.top_products.map((p) => (
              <tr key={`${p.sku}-${p.name}`}><Td>{p.name}</Td><Td className="tabular-nums">{p.quantity}</Td><Td className="tabular-nums">{etb(p.amount)}</Td></tr>
            ))}
          </Table>
        </div>
      </div>

      {r.cancelled_after_payment.length > 0 && (
        <>
          <h3 className="mt-6 mb-2 font-semibold">Cancelled after payment</h3>
          <Table scroll height="h-64" searchFrom={1} head={["Order", "Customer", "Paid by", "Total", "Cancelled"]}>
            {r.cancelled_after_payment.map((c) => (
              <tr key={c.order_number}>
                <Td>{c.order_number}</Td><Td>{c.customer}</Td>
                <Td>{c.method === "wallet" ? "Balance (refunded automatically)" : <span className="text-destructive">Bank — refund due</span>}</Td>
                <Td className="tabular-nums">{etb(c.total)}</Td><Td className="text-xs">{formatDateTime(c.cancelled_at, "en")}</Td>
              </tr>
            ))}
          </Table>
        </>
      )}
    </>
  );
}
