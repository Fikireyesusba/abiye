import type { Metadata } from "next";
import Link from "next/link";
import { Download } from "lucide-react";
import { Field, PageHeader, Panel, SubTabs, Table, Td, fieldClass, pickTab } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { requirePermission } from "@/lib/auth/guards";
import { formatDateTime, zoneToday } from "@/lib/datetime";
import { formatETB, toSantim } from "@/lib/money";
import { surfaceUrl } from "@/lib/security/hosts";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ActionForm } from "@/components/admin/action-form";
import { setDefaultCommission, setMarketplaceOptions } from "@/lib/admin/partner-admin-actions";
import { ShopForm } from "./shop-form";

export const metadata: Metadata = { title: "Partner shops" };
const etb = (n: number | string | null | undefined) => formatETB(toSantim(Number(n ?? 0)));

/** Partner shops (Super Admin): shops where customers collect orders in other cities, their staff, payouts and Excel. */
export default async function PartnersPage({ searchParams }: PageProps<"/admin/partners">) {
  await requirePermission("partners.manage");
  const supabase = await createSupabaseServerClient();
  const [{ data: shops }, { data: staff }, { data: zones }, { data: flags }, { data: market }] = await Promise.all([
    supabase.rpc("admin_partner_shops"),
    supabase.rpc("admin_partner_staff"),
    supabase.from("delivery_zones").select("id, name_en, is_active, fee_etb").order("is_active", { ascending: false }).order("name_en"),
    supabase.from("partner_shops").select("id, sells, is_pickup"),
    supabase.from("website_settings").select("value").eq("key", "marketplace").maybeSingle(),
  ]);
  const flag = new Map((flags ?? []).map((f) => [f.id, f]));
  const mv = (market?.value ?? {}) as { commission_pct?: number; selling?: boolean; extra_stop_pct?: number };
  const defaultPct = Number(mv.commission_pct ?? 0);
  const list = shops ?? [];
  const people = staff ?? [];
  const TABS = [
    { key: "shops", label: "Shops", count: list.length },
    { key: "add", label: "Add shop" },
    { key: "marketplace", label: "Marketplace" },
    { key: "excel", label: "Excel" },
  ];
  const tab = pickTab(TABS, (await searchParams).tab);
  const appUrl = surfaceUrl("business") ?? surfaceUrl("courier");

  return (
    <>
      <PageHeader title="Partner shops" description="Shops in other cities where customers collect their orders. The courier and the shop check each other's PIN at hand-over; the customer collects with their own PIN and the shop earns its handling fee." />
      <SubTabs base="/admin/partners" tabs={TABS} active={tab} />
      <p className="mb-4 text-sm text-muted-foreground" data-testid="shop-users-moved">
        Shop users (who sign in to the Abiye Business app{appUrl ? <> at <span className="font-mono">{appUrl}</span></> : null}) are added, linked to their shop and managed under{" "}
        <Link href="/admin/app-users?tab=shops" className="text-primary underline">App users → Shop users</Link>{people.some((p) => !p.shop_id && p.is_active) ? <span className="text-destructive"> — {people.filter((p) => !p.shop_id && p.is_active).length} not linked to a shop yet</span> : null}.
      </p>

      {tab === "shops" && (
        <Table scroll head={["Shop", "City", "Status", "Staff", "On the way", "At the shop", "This month", "To pay", "Last collected"]} empty="No partner shops yet — Add shop.">
          {list.map((s) => (
            <tr key={s.id} data-testid="partner-row">
              <Td><Link href={`/admin/partners/${s.id}`} className="font-medium text-primary hover:underline">{s.name}</Link><span className="block text-xs text-muted-foreground">{s.address_line}</span></Td>
              <Td>{s.city}</Td>
              <Td>
                <span className="flex flex-wrap gap-1">
                  {s.is_active ? <Badge variant="success">open</Badge> : <Badge variant="secondary">closed</Badge>}
                  {flag.get(s.id)?.sells && <Badge variant="outline">seller</Badge>}
                  {flag.get(s.id)?.is_pickup === false && <Badge variant="outline">no pickup</Badge>}
                </span>
              </Td>
              <Td className="max-w-[12rem] text-xs">{s.staff || <span className="text-destructive">no staff</span>}</Td>
              <Td className="tabular-nums">{s.incoming}</Td>
              <Td className="tabular-nums">{s.at_shop}</Td>
              <Td className="tabular-nums">{s.collected_month} collected</Td>
              <Td className="tabular-nums font-medium">{etb(s.unpaid_etb)}</Td>
              <Td className="text-xs text-muted-foreground">{s.last_collected_at ? formatDateTime(s.last_collected_at, "en") : "—"}</Td>
            </tr>
          ))}
        </Table>
      )}

      {tab === "add" && (
        <Panel title="Add a partner shop" className="max-w-3xl">
          <ShopForm zones={(zones ?? []).map((z) => ({ ...z, fee_etb: Number(z.fee_etb) }))} />
        </Panel>
      )}

      {tab === "marketplace" && (
        <Panel title="Marketplace" className="max-w-xl">
          <div className="space-y-3 text-sm">
            <p className="text-muted-foreground">Shops marked <span className="font-medium text-foreground">Sells on Abiye</span> (open a shop → Marketplace) add their own products in the Business app. Every new product, change and photo waits for staff under <Link href="/admin/product-approvals" className="text-primary underline">Product approvals</Link>.</p>
            <ActionForm action={setDefaultCommission} submitLabel="Save default commission" className="space-y-2">
              <Field label="Default commission %" htmlFor="default-commission" hint="Abiye's share of each sale for shops without their own commission.">
                <input id="default-commission" name="commission_pct" type="number" min={0} max={100} step="0.01" required defaultValue={defaultPct} className={fieldClass} />
              </Field>
            </ActionForm>
            <ActionForm action={setMarketplaceOptions} submitLabel="Save marketplace settings" className="space-y-2 border-t pt-3">
              <label className="flex items-center gap-2">
                <input type="checkbox" name="selling" defaultChecked={mv.selling === true} className="size-4" />
                <span>Shop products are on sale in the store</span>
              </label>
              <Field label="Each extra shop stop, % of the delivery price" htmlFor="extra-stop" hint="A cart with items from 2 places (our office + 1 shop, or 2 shops) pays the delivery price + this % once; 3 places twice, and so on. The courier earns it too.">
                <input id="extra-stop" name="extra_stop_pct" type="number" min={0} max={100} step="0.01" required defaultValue={Number(mv.extra_stop_pct ?? 100)} className={fieldClass} />
              </Field>
            </ActionForm>
          </div>
        </Panel>
      )}

      {tab === "excel" && (
        <Panel title="Excel: orders collected at partner shops" className="max-w-lg">
          <form method="get" action="/admin/exports/download" className="space-y-3" data-testid="partner-orders-export">
            <input type="hidden" name="kind" value="partner_orders" />
            <div className="grid grid-cols-2 gap-3">
              <Field label="From"><input type="date" name="from" required defaultValue={`${zoneToday().slice(0, 7)}-01`} className={fieldClass} /></Field>
              <Field label="To"><input type="date" name="to" required defaultValue={zoneToday()} className={fieldClass} /></Field>
            </div>
            <Field label="Shop">
              <select name="shop" defaultValue="" className={fieldClass}>
                <option value="">All shops</option>
                {list.map((s) => <option key={s.id} value={s.id}>{s.name} · {s.city}</option>)}
              </select>
            </Field>
            <Button type="submit" variant="outline"><Download /> Excel</Button>
            <p className="text-xs text-muted-foreground">Order, shop, city, status, courier (User ID), paid / picked up / at the shop / collected times, delivery fee paid, city price, order total, shop earned and when it was paid out.</p>
          </form>
        </Panel>
      )}
    </>
  );
}
