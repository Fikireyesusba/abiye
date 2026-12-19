import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader, Panel, SubTabs, Table, Td, pickTab } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { requirePermission } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/datetime";
import { formatETB, toSantim } from "@/lib/money";
import { surfaceUrl } from "@/lib/security/hosts";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { ShopForm } from "./shop-form";

export const metadata: Metadata = { title: "Shops" };
const etb = (n: number | string | null | undefined) => formatETB(toSantim(Number(n ?? 0)));

/** Partner shops (Super Admin): shops where customers collect orders in other cities, their staff and payouts (Excel: Excel exports). */
export default async function PartnersPage({ searchParams }: PageProps<"/admin/partners">) {
  await requirePermission("partners.manage");
  const supabase = await createSupabaseServerClient();
  const [{ data: shops }, { data: staff }, { data: zones }, { data: flags }] = await Promise.all([
    supabase.rpc("admin_partner_shops"),
    supabase.rpc("admin_partner_staff"),
    supabase.from("delivery_zones").select("id, name_en, is_active, fee_etb").order("is_active", { ascending: false }).order("name_en"),
    supabase.from("partner_shops").select("id, sells, is_pickup"),
  ]);
  const flag = new Map((flags ?? []).map((f) => [f.id, f]));
  const list = shops ?? [];
  const people = staff ?? [];
  const TABS = [
    { key: "shops", label: "Shops", count: list.length },
    { key: "add", label: "Add new" },
  ];
  if ((await searchParams).tab === "marketplace") redirect("/admin/marketplace");
  const tab = pickTab(TABS, (await searchParams).tab);
  const appUrl = surfaceUrl("business") ?? surfaceUrl("courier");

  return (
    <>
      <PageHeader title="Shops" description="Partner and marketplace shops. Open a shop to manage everything about it: details, marketplace, team, payments, billing (commission & licences) and documents." />
      <SubTabs base="/admin/partners" tabs={TABS} active={tab} />
      <p className="mb-4 text-sm text-muted-foreground" data-testid="shop-users-moved">
        Shop users (who sign in to the Abiye Business app{appUrl ? <> at <span className="font-mono">{appUrl}</span></> : null}) are added, linked to their shop and managed under{" "}
        <Link href="/admin/app-users/shop-users" className="text-primary underline">Users → Shop users</Link>{people.some((p) => !p.shop_id && p.is_active) ? <span className="text-destructive"> — {people.filter((p) => !p.shop_id && p.is_active).length} not linked to a shop yet</span> : null}.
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

    </>
  );
}
