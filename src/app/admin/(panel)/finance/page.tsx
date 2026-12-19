import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader, Panel, SubTabs, pickTab } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { PayeeCard, payDay as day, type FinanceOverview } from "@/components/admin/payee-card";
import { requirePermission } from "@/lib/auth/guards";
import { formatETB, toSantim } from "@/lib/money";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Payouts due" };
const etb = (n: number | string | null | undefined) => formatETB(toSantim(Number(n ?? 0)));

/** The pay period before one ending on `d` (periods end on the 15th and the last day of the month). */
function previousPeriod(d: string): string {
  const [y, m, dd] = d.split("-").map(Number);
  if (dd === 15) return new Date(Date.UTC(y, m - 1, 0)).toISOString().slice(0, 10);
  return `${y}-${String(m).padStart(2, "0")}-15`;
}

/**
 * Users → Payouts due (finance.payouts): who is owed what for a pay period (shops and couriers are paid twice a month),
 * with their bank account and "Confirm payment made". The same card is on each shop's and courier's own page.
 */
export default async function FinancePage({ searchParams }: PageProps<"/admin/finance">) {
  await requirePermission("finance.payouts");
  const sp = await searchParams;
  const asked = typeof sp.period === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.period) ? sp.period : undefined;
  const supabase = await createSupabaseServerClient();
  let { data, error } = await supabase.rpc("admin_finance_overview", { p_period_end: asked });
  if (error && asked) ({ data, error } = await supabase.rpc("admin_finance_overview", {}));
  if (error || !data) throw new Error("Finance overview unavailable");
  const o = data as unknown as FinanceOverview;
  const latest = previousPeriod(o.current_period_end);
  const periods = [latest];
  for (let i = 0; i < 5; i++) periods.push(previousPeriod(periods[periods.length - 1]));

  const TABS = [
    { key: "shops", label: "Shops", count: o.shops.filter((s) => Number(s.due_etb) > 0).length },
    { key: "couriers", label: "Couriers", count: o.couriers.filter((s) => Number(s.due_etb) > 0).length },
  ];
  const tab = pickTab(TABS, sp.tab);
  const all = tab === "shops" ? o.shops : o.couriers;
  // Only those with something to pay (or held, a refund warning, or a bank account they changed), unless "Show everyone".
  const everyone = sp.all === "1";
  const list = everyone ? all : all.filter((p) => Number(p.due_etb) !== 0 || p.held.length > 0 || (p.refund_warnings ?? []).length > 0 || p.bank?.by_payee === true);
  const party = tab === "shops" ? "shop" : "courier";
  const totalDue = list.reduce((a, p) => a + Math.max(0, Number(p.due_etb)), 0);

  return (
    <>
      <PageHeader title="Payouts due"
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


      <p className="mb-3 text-sm" data-testid="finance-filter">
        {everyone
          ? <>Showing all {all.length} {tab}. <Link href={`/admin/finance?tab=${tab}${asked ? `&period=${asked}` : ""}`} className="text-primary hover:underline">Only those to pay</Link></>
          : <>Showing {list.length} of {all.length} {tab} with something to pay. <Link href={`/admin/finance?tab=${tab}&all=1${asked ? `&period=${asked}` : ""}`} className="text-primary hover:underline">Show everyone</Link></>}
      </p>
      {list.length === 0 && <p className="text-sm text-muted-foreground">Nothing to pay for this period.</p>}
      <div className="space-y-4">
        {list.map((p) => {
          const href = tab === "shops" ? `/admin/partners/${p.id}?tab=payments` : `/admin/app-users/${p.id}?tab=earnings`;
          return (
            <Panel key={p.id} title={p.name}
              actions={<span className="flex items-center gap-2">{!p.is_active && <Badge variant="outline">inactive</Badge>}{p.member_id && <span className="font-mono text-xs text-muted-foreground">ID {p.member_id}</span>}<Link href={href} className="text-xs text-primary hover:underline">Open account</Link></span>}>
              <PayeeCard p={p} party={party} periodEnd={o.period_end} />
            </Panel>
          );
        })}
      </div>
    </>
  );
}
