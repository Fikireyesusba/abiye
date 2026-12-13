import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/admin/action-form";
import { PageHeader, Panel, SubTabs, fieldClass, pickTab } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { confirmFinancePayment, saveFinanceBank } from "@/lib/admin/finance-actions";
import { requirePermission } from "@/lib/auth/guards";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatDateTime, zoneToday } from "@/lib/datetime";
import { formatETB, toSantim } from "@/lib/money";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Shop & courier payments" };
const etb = (n: number | string | null | undefined) => formatETB(toSantim(Number(n ?? 0)));

type Bank = { bank_name: string; account_holder: string; account_number: string; updated_at?: string; by_payee?: boolean } | null;
type Line = { order_number: string; kind: string; amount_etb: number; earned_at: string; reason: string | null };
type Payee = {
  id: string; name: string; is_active: boolean; member_id?: string; bank: Bank;
  due_etb: number; deductions_etb: number; later_etb: number; lines: Line[]; held: string[]; refund_warnings?: string[];
  last_payout: { amount_etb: number; paid_at: string; period_end: string | null; reference: string | null } | null;
};
type Overview = { period_end: string; period_start: string; current_period_end: string; shops: Payee[]; couriers: Payee[] };

/** "2026-11-30" → "30 Nov 2026" (a calendar day, no time zone shift). */
const day = (d: string | null | undefined) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "—");
/** The pay period before one ending on `d` (periods end on the 15th and the last day of the month). */
function previousPeriod(d: string): string {
  const [y, m, dd] = d.split("-").map(Number);
  if (dd === 15) return new Date(Date.UTC(y, m - 1, 0)).toISOString().slice(0, 10);
  return `${y}-${String(m).padStart(2, "0")}-15`;
}

/** Finance (finance.payouts): twice-a-month net payments to partner shops and couriers, with their bank accounts. */
export default async function FinancePage({ searchParams }: PageProps<"/admin/finance">) {
  const ctx = await requirePermission("finance.payouts");
  const sp = await searchParams;
  const asked = typeof sp.period === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.period) ? sp.period : undefined;
  const supabase = await createSupabaseServerClient();
  let { data, error } = await supabase.rpc("admin_finance_overview", { p_period_end: asked });
  if (error && asked) ({ data, error } = await supabase.rpc("admin_finance_overview", {}));
  if (error || !data) throw new Error("Finance overview unavailable");
  const o = data as unknown as Overview;
  const latest = previousPeriod(o.current_period_end);
  const periods = [latest];
  for (let i = 0; i < 5; i++) periods.push(previousPeriod(periods[periods.length - 1]));

  const TABS = [
    { key: "shops", label: "Shops", count: o.shops.filter((s) => Number(s.due_etb) > 0).length },
    { key: "couriers", label: "Couriers", count: o.couriers.filter((s) => Number(s.due_etb) > 0).length },
  ];
  const tab = pickTab(TABS, sp.tab);
  const list = tab === "shops" ? o.shops : o.couriers;
  const party = tab === "shops" ? "shop" : "courier";
  const totalDue = list.reduce((a, p) => a + Math.max(0, Number(p.due_etb)), 0);

  return (
    <>
      <PageHeader title="Shop & courier payments"
        description="Shops and couriers are paid twice a month: after the 15th and after the last day of the month. Each payment is the earnings up to that day minus every refund and deduction recorded so far. Earnings of orders that were returned or cancelled are held, not paid." />
      <SubTabs base="/admin/finance" tabs={TABS} active={tab} keep={{ period: asked }} />

      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm" data-testid="finance-periods">
        <span className="text-muted-foreground">Pay period ending:</span>
        {periods.map((p) => (
          <Link key={p} href={`/admin/finance?tab=${tab}&period=${p}`}
            className={`rounded-full border px-3 py-1 ${p === o.period_end ? "border-primary bg-primary/10 font-medium text-primary" : "hover:bg-muted"}`}>
            {day(p)}
          </Link>
        ))}
        <span className="text-xs text-muted-foreground">Running now: {day(o.current_period_end)} (can be paid after that day).</span>
      </div>

      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-primary/40 bg-card p-3">
          <p className="text-xs text-muted-foreground">To pay now ({tab})</p>
          <p className="text-lg font-semibold tabular-nums text-primary" data-testid="finance-total-due">{etb(totalDue)}</p>
          <p className="text-xs text-muted-foreground">earnings up to {day(o.period_end)}, net</p>
        </div>
        <div className="rounded-xl border bg-card p-3">
          <p className="text-xs text-muted-foreground">Deductions included</p>
          <p className="text-lg font-semibold tabular-nums">{etb(list.reduce((a, p) => a + Number(p.deductions_etb), 0))}</p>
          <p className="text-xs text-muted-foreground">refunds taken back, deductions</p>
        </div>
        <div className="rounded-xl border bg-card p-3">
          <p className="text-xs text-muted-foreground">Next period (not due yet)</p>
          <p className="text-lg font-semibold tabular-nums">{etb(list.reduce((a, p) => a + Number(p.later_etb), 0))}</p>
          <p className="text-xs text-muted-foreground">paid after {day(o.current_period_end)}</p>
        </div>
      </div>

      {ctx.role === "super_admin" && (
        <form method="get" action="/admin/exports/download" className="mb-4 flex flex-wrap items-end gap-2 rounded-xl border bg-card p-3 text-sm" data-testid="finance-export">
          <input type="hidden" name="kind" value="finance_payouts" />
          <label className="space-y-1"><span className="block text-xs text-muted-foreground">Paid from</span><input type="date" name="from" required defaultValue={`${zoneToday().slice(0, 7)}-01`} className={fieldClass} /></label>
          <label className="space-y-1"><span className="block text-xs text-muted-foreground">to</span><input type="date" name="to" required defaultValue={zoneToday()} className={fieldClass} /></label>
          <Button type="submit" variant="outline"><Download /> Payments Excel</Button>
          <span className="text-xs text-muted-foreground">Shops and couriers: amount, period, reference, bank used — and every order and deduction each payment settled.</span>
        </form>
      )}

      {list.length === 0 && <p className="text-sm text-muted-foreground">No {tab} yet.</p>}
      <div className="space-y-4">
        {list.map((p) => {
          const due = Number(p.due_etb);
          const href = tab === "shops" ? `/admin/partners/${p.id}` : `/admin/couriers/${p.id}`;
          return (
            <Panel key={p.id} title={p.name}
              actions={<span className="flex items-center gap-2">{!p.is_active && <Badge variant="outline">inactive</Badge>}{p.member_id && <span className="font-mono text-xs text-muted-foreground">ID {p.member_id}</span>}<Link href={href} className="text-xs text-primary hover:underline">Open</Link></span>}>
              <div className="grid gap-4 lg:grid-cols-2" data-testid={`finance-${party}-${p.id}`}>
                <div className="space-y-2 text-sm">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-muted-foreground">Net to pay for this period</span>
                    <span className={`text-lg font-semibold tabular-nums ${due > 0 ? "text-primary" : due < 0 ? "text-destructive" : ""}`} data-testid="finance-due">{etb(due)}</span>
                  </div>
                  {Number(p.deductions_etb) !== 0 && <p className="text-xs text-muted-foreground">Includes {etb(p.deductions_etb)} of refunds / deductions.</p>}
                  {due < 0 && <p className="text-xs text-destructive">Deductions are more than the earnings: the rest is taken off the next payment.</p>}
                  {Number(p.later_etb) > 0 && <p className="text-xs text-muted-foreground">{etb(p.later_etb)} earned in the running period — paid next time.</p>}
                  {p.held.length > 0 && (
                    <p className="text-xs text-warning" data-testid="finance-held">Held (order returned or cancelled after delivery): {p.held.join(", ")}</p>
                  )}
                  {(p.refund_warnings ?? []).length > 0 && (
                    <p className="text-xs text-destructive" data-testid="finance-refund-warning">
                      Refunded to the customer, nothing taken back from this shop: {(p.refund_warnings ?? []).join(", ")}. If the shop is responsible (defect, wrong item), record a deduction on the shop page before paying.
                    </p>
                  )}
                  {p.lines.length > 0 && (
                    <details className="rounded-lg border">
                      <summary className="cursor-pointer px-3 py-1.5 text-xs">{p.lines.length} lines in this payment</summary>
                      <ul className="max-h-64 divide-y overflow-y-auto text-xs">
                        {p.lines.map((l, i) => (
                          <li key={i} className="flex items-center gap-2 px-3 py-1">
                            <span className="font-mono">{l.order_number}</span>
                            {l.kind === "adjustment" && <span className="text-muted-foreground">{l.reason}</span>}
                            <span className="text-muted-foreground">{formatDateTime(l.earned_at, "en")}</span>
                            <span className={`ml-auto tabular-nums ${Number(l.amount_etb) < 0 ? "text-destructive" : ""}`}>{etb(l.amount_etb)}</span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                  {p.last_payout && (
                    <p className="text-xs text-muted-foreground">Last payment: {etb(p.last_payout.amount_etb)} on {formatDateTime(p.last_payout.paid_at, "en")}{p.last_payout.period_end ? ` (up to ${day(p.last_payout.period_end)})` : ""}{p.last_payout.reference ? ` · ref ${p.last_payout.reference}` : ""}</p>
                  )}
                </div>

                <div className="space-y-3">
                  <div className="rounded-lg border p-3 text-sm" data-testid="finance-bank">
                    <p className="mb-2 text-xs font-medium text-muted-foreground">Bank account</p>
                    {p.bank ? (
                      <p><span className="font-medium">{p.bank.bank_name}</span> · {p.bank.account_holder} · <span className="font-mono">{p.bank.account_number}</span></p>
                    ) : <p className="text-warning">No bank account yet — add it before paying.</p>}
                    {p.bank?.by_payee && (
                      <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md bg-warning/10 p-2 text-xs" data-testid="finance-bank-changed">
                        <span>Changed by the {tab === "shops" ? "shop" : "courier"} on {p.bank.updated_at ? formatDateTime(p.bank.updated_at, "en") : "—"}. Confirm it with them (phone) before paying.</span>
                        <ActionForm action={saveFinanceBank} hidden={{ party, id: p.id, bank_name: p.bank.bank_name, account_holder: p.bank.account_holder, account_number: p.bank.account_number }}
                          submitLabel="Checked with them" size="sm" variant="outline" locked={false} />
                      </div>
                    )}
                    <details className="mt-2">
                      <summary className="cursor-pointer text-xs text-primary">{p.bank ? "Change bank account" : "Add bank account"}</summary>
                      <ActionForm action={saveFinanceBank} hidden={{ party, id: p.id }} submitLabel="Save bank account" locked={false} className="mt-2 grid gap-2">
                        <input name="bank_name" required maxLength={80} defaultValue={p.bank?.bank_name ?? ""} placeholder="Bank (e.g. Commercial Bank of Ethiopia)" aria-label="Bank" className={fieldClass} />
                        <input name="account_holder" required maxLength={120} defaultValue={p.bank?.account_holder ?? ""} placeholder="Account name" aria-label="Account name" className={fieldClass} />
                        <input name="account_number" required maxLength={34} inputMode="numeric" defaultValue={p.bank?.account_number ?? ""} placeholder="Account number" aria-label="Account number" className={fieldClass} />
                      </ActionForm>
                    </details>
                  </div>
                  {due > 0 && (
                    <div className="rounded-lg border border-primary/40 p-3" data-testid="finance-pay">
                      <p className="mb-2 text-xs text-muted-foreground">After sending the money, confirm the payment here. The amount must be the net above.</p>
                      <ActionForm action={confirmFinancePayment} hidden={{ party, id: p.id, period_end: o.period_end }} submitLabel="Confirm payment made" locked={false}
                        confirm={`Confirm that you paid ${p.name} ${etb(due)}${p.bank ? ` to ${p.bank.bank_name} ${p.bank.account_number}` : ""}?${p.bank?.by_payee ? " The bank account was changed by them and not checked yet." : ""}`} className="grid gap-2 sm:grid-cols-2">
                        <input name="amount" type="number" step="0.01" min="0.01" required defaultValue={due.toFixed(2)} aria-label="Amount paid (ETB)" className={fieldClass} />
                        <input name="reference" required minLength={3} maxLength={80} placeholder="Transfer / receipt number" aria-label="Payment reference" className={fieldClass} />
                        <input name="note" maxLength={300} placeholder="Note — optional" aria-label="Payment note" className={`${fieldClass} sm:col-span-2`} />
                      </ActionForm>
                    </div>
                  )}
                </div>
              </div>
            </Panel>
          );
        })}
      </div>
    </>
  );
}
