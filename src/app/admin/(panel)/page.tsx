import type { Metadata } from "next";
import Link from "next/link";
import { BarChart } from "@/components/admin/bar-chart";
import { PageHeader, Panel, StatCard } from "@/components/admin/ui";
import { NeedsAction } from "@/components/admin/needs-action";
import { StatusBadge } from "@/components/status/status-badge";
import { requirePermission } from "@/lib/auth/guards";
import { APP_TIME_ZONE, formatDate, formatDateTime, formatDay } from "@/lib/datetime";
import { Button } from "@/components/ui/button";
import { ArrowRight } from "lucide-react";
import { formatETB, toSantim } from "@/lib/money";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Dashboard" };

interface Stats {
  orders_total: number;
  orders_today: number;
  awaiting_processing: number;
  awaiting_payment: number;
  pending_payments: number | null;
  products_active: number | null;
  low_stock: number | null;
  out_of_stock: number | null;
  revenue_verified_total: number | null;
  revenue_verified_period: number | null;
  orders_cancelled_paid?: number;
  revenue_gross_total?: number | null;
  refunds_total?: number | null;
  cancelled_paid_etb?: number | null;
  refunds_due_etb?: number | null;
  daily: { day: string; orders: number; revenue: number | null }[];
}

const etb = (n: number) => formatETB(toSantim(n));

export default async function DashboardPage({ searchParams }: PageProps<"/admin">) {
  const ctx = await requirePermission("dashboard.view");
  const supabase = await createSupabaseServerClient();
  const canFollowUp = ctx.permissions.has("customers.view");
  const [{ data: raw, error }, { data: recent }, { data: stalled }] = await Promise.all([
    supabase.rpc("admin_dashboard_stats", { p_days: 14 }),
    supabase
      .from("orders")
      .select("id, order_number, customer_name, total_etb, status, payment_status, created_at")
      .in("payment_status", ["pending_verification", "verified", "refunded"])
      .order("created_at", { ascending: false })
      .limit(8),
    canFollowUp ? supabase.rpc("admin_stalled_checkouts", { p_hours: 2 }) : Promise.resolve({ data: null }),
  ]);
  if (error || !raw) throw new Error("Could not load dashboard");
  const s = raw as unknown as Stats;
  const showRevenue = s.revenue_verified_total !== null;
  // Revenue is worked out by the database (same rule as New Relic monitoring): paid − refunds; orders cancelled after payment count 0.
  const refunds = Number(s.refunds_total ?? 0);
  const cancelledPaid = Number(s.cancelled_paid_etb ?? 0);
  const due = Number(s.refunds_due_etb ?? 0);
  const revenueHint = [
    `${etb(Number(s.revenue_verified_period))} in the last 14 days`,
    refunds > 0 ? `refunds ${etb(refunds)}` : "",
    cancelledPaid > 0 ? `cancelled after payment ${etb(cancelledPaid)}` : "",
  ].filter(Boolean).join(" · ");
  // Axis shows the day of month only (fits phones); tooltip + table carry the full date.
  const dayLabel = (d: string) => String(new Date(`${d}T12:00:00Z`).getUTCDate());

  const sp = await searchParams;
  const passwordChanged = !!sp.passwordChanged;
  const mfaEnabled = !!sp.mfaEnabled;
  return (
    <>
      {mfaEnabled && <p className="mb-4 rounded-md bg-success/10 p-3 text-sm text-success" role="status">Two-step login is on. From now on you sign in with your password and a code from your authenticator app.</p>}
      {passwordChanged && <p className="mb-4 rounded-md bg-success/10 p-3 text-sm text-success" role="status">Your password was changed.</p>}
      <PageHeader title={`Welcome, ${ctx.fullName.split(" ")[0]}`}
        description={`${new Date().toLocaleDateString("en-GB", { weekday: "long", timeZone: APP_TIME_ZONE })}, ${formatDate(new Date().toISOString())} · ${ctx.roleName}`}
        actions={<>
          {s.pending_payments !== null && <Button asChild variant="accent" size="sm"><Link href="/admin/payments?status=pending">Payments to verify <ArrowRight /></Link></Button>}
          <Button asChild variant="outline" size="sm"><Link href="/admin/orders">Orders</Link></Button>
        </>} />

      <div className="app-stats mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4 [&>*]:min-w-0">
        {showRevenue && <StatCard strong label="Revenue (after refunds & cancellations)" value={etb(Number(s.revenue_verified_total))} hint={revenueHint} />}
        <StatCard label="Paid orders" value={s.orders_total}
          hint={`${s.orders_today} today${s.orders_cancelled_paid ? ` · ${s.orders_cancelled_paid} cancelled after payment (not counted)` : ""}`} href="/admin/orders" />
        {showRevenue && due > 0 && (
          <StatCard label="Money to give back" value={etb(due)} hint="Cancelled after payment, not refunded yet — open the order → Refunds" href="/admin/orders?status=cancelled" tone="warning" />
        )}
        {s.pending_payments !== null && (
          <StatCard label="Payments to verify" value={s.pending_payments} href="/admin/payments?status=pending" tone={s.pending_payments > 0 ? "warning" : undefined} />
        )}
        <StatCard label="Awaiting processing" value={s.awaiting_processing} href="/admin/orders?status=confirmed" />
        {s.products_active !== null && <StatCard label="Active products" value={s.products_active} href="/admin/products" />}
        {s.low_stock !== null && (
          <StatCard label="Low / out of stock" value={`${s.low_stock} / ${s.out_of_stock}`} href="/admin/inventory?filter=low"
            tone={(s.out_of_stock ?? 0) > 0 ? "danger" : (s.low_stock ?? 0) > 0 ? "warning" : undefined} />
        )}
        {stalled && (
          <StatCard label="Stalled checkouts (2h+)" value={stalled.length} href="/admin/follow-up" hint="Not paid or cart left"
            tone={stalled.length > 0 ? "warning" : undefined} />
        )}
      </div>

      {/* What needs doing now, next to the latest orders; the chart below. */}
      <div className="mb-6 grid items-start gap-6 xl:grid-cols-2 [&>*]:min-w-0 [&>:only-child]:col-span-full">
        <NeedsAction />
        <Panel title="Recent orders" actions={<Link href="/admin/orders" className="text-sm text-primary hover:underline">View all</Link>}>
          <ul className="divide-y">
            {(recent ?? []).map((o) => (
              <li key={o.id}>
                <Link href={`/admin/orders/${o.id}`} className="flex items-center justify-between gap-3 py-2.5 hover:bg-muted/40">
                  <span className="min-w-0">
                    <span className="block font-medium">{o.order_number}</span>
                    <span className="block truncate text-xs text-muted-foreground">{o.customer_name} · {formatDateTime(o.created_at, "en")}</span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1">
                    <span className="text-sm tabular-nums">{etb(o.total_etb)}</span>
                    <StatusBadge kind="order" status={o.status} />
                  </span>
                </Link>
              </li>
            ))}
            {!recent?.length && <li className="py-6 text-center text-sm text-muted-foreground">No orders yet.</li>}
          </ul>
        </Panel>
      </div>
      <Panel title={showRevenue ? "Revenue — last 14 days (ETB, after refunds & cancellations)" : "Orders — last 14 days"}>
          <BarChart
            title={showRevenue ? "Revenue per day (by payment day, after refunds & cancellations), last 14 days" : "Orders per day, last 14 days"}
            data={s.daily.map((d) => ({
              label: dayLabel(d.day),
              full: `${new Date(`${d.day}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" })} ${formatDay(d.day)}`,
              value: showRevenue ? Number(d.revenue) : d.orders,
              display: showRevenue ? etb(Number(d.revenue)) : `${d.orders} order${d.orders === 1 ? "" : "s"}`,
            }))}
          />
      </Panel>
    </>
  );
}
