import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader, Table, Td, fieldClass } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { etb, monthName, type Statement } from "@/components/billing/billing-view";
import { requirePermission } from "@/lib/auth/guards";
import { first } from "@/lib/catalog/search";
import { zoneToday } from "@/lib/datetime";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Billing" };
type Row = { id: string; name: string; sells: boolean; commission_pct: number | null; price_etb: number | null; active_users: number; paid_users: number; statement: Statement };

/** Billing (billing.manage): per shop and month — commission from sales and user licences (owner free, extra users paid). */
export default async function BillingPage({ searchParams }: PageProps<"/admin/billing">) {
  await requirePermission("billing.manage");
  const sp = await searchParams;
  const thisMonth = zoneToday().slice(0, 7);
  const month = /^\d{4}-\d{2}$/.test(first(sp.month) ?? "") && first(sp.month)! <= thisMonth ? first(sp.month)! : thisMonth;
  const { data, error } = await (await createSupabaseServerClient()).rpc("admin_billing", { p_month: `${month}-01` });
  if (error) throw new Error("Billing unavailable");
  const rows = (data ?? []) as unknown as Row[];
  const total = (k: "commission_etb" | "licence_etb" | "sales_etb") => rows.reduce((a, r) => a + Number(r.statement[k] ?? 0), 0);
  return (
    <>
      <PageHeader title="Billing" description="What each partner shop owes Abiye: commission on its sales and its user licences. 1 user per shop is free (the owner); every other active user is an extra licence at the shop's own monthly price, charged by the day and taken from the shop's next payment." />
      <form method="get" className="mb-4 flex flex-wrap items-end gap-2">
        <label className="text-sm">Month<input type="month" name="month" defaultValue={month} max={thisMonth} className={`${fieldClass} mt-1 block`} /></label>
        <Button type="submit" variant="outline">Show</Button>
      </form>
      <p className="mb-3 text-sm" data-testid="billing-totals">{monthName(month)}{month === thisMonth ? " (so far)" : ""}: sales {etb(total("sales_etb"))} · commission <strong>{etb(total("commission_etb"))}</strong> · licences <strong>{etb(total("licence_etb"))}</strong></p>
      <Table scroll head={["Shop", "Users", "Licence price", "Sales", "Commission", "Licences", ""]} empty="No partner shops yet.">
        {rows.map((r) => (
          <tr key={r.id} data-row data-testid="billing-shop" data-shop={r.id}>
            <Td><Link href={`/admin/billing/${r.id}`} className="font-medium text-primary hover:underline">{r.name}</Link>{r.sells && <span className="block text-xs text-muted-foreground">sells · {r.commission_pct ?? "default"}%</span>}</Td>
            <Td className="text-xs">{r.active_users} active<span className="block">{r.paid_users} extra licence(s)</span></Td>
            <Td className="text-xs">{r.price_etb === null ? <Badge variant={r.paid_users ? "warning" : "outline"}>not set</Badge> : `${etb(r.price_etb)} / user / month`}</Td>
            <Td className="text-xs">{etb(r.statement.sales_etb)}<span className="block text-muted-foreground">{r.statement.orders} order(s)</span></Td>
            <Td className="text-xs">{etb(r.statement.commission_etb)}</Td>
            <Td className="text-xs">{etb(r.statement.licence_etb)}<span className="block text-muted-foreground">{r.statement.licence_billed ? "billed" : month === thisMonth ? "so far" : "not billed yet"}</span></Td>
            <Td><Link href={`/admin/billing/${r.id}`} className="text-xs text-primary hover:underline">Open ›</Link></Td>
          </tr>
        ))}
      </Table>
    </>
  );
}
