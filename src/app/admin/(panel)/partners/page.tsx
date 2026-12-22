import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader, Panel, SubTabs, Table, Td, fieldClass, pickTab } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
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
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "").trim().slice(0, 60);
  // Filters (GET, so a filtered list can be shared or bookmarked): name / address / staff, city, open or closed, type, money due.
  const f = { q: one(sp.q).toLowerCase(), city: one(sp.city), status: one(sp.status), type: one(sp.type), due: one(sp.due) };
  const filtering = !!(f.q || f.city || f.status || f.type || f.due);
  const cities = [...new Set(list.map((s) => s.city).filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b)));
  const shown = list.filter((s) => {
    const fl = flag.get(s.id);
    if (f.q && ![s.name, s.address_line, s.staff, s.city].join(" ").toLowerCase().includes(f.q)) return false;
    if (f.city && s.city !== f.city) return false;
    if (f.status === "open" && !s.is_active) return false;
    if (f.status === "closed" && s.is_active) return false;
    if (f.type === "seller" && !fl?.sells) return false;
    if (f.type === "pickup" && fl?.is_pickup === false) return false;
    if (f.type === "no_pickup" && fl?.is_pickup !== false) return false;
    if (f.due === "yes" && !(Number(s.unpaid_etb) > 0)) return false;
    if (f.type === "no_staff" && s.staff) return false;
    return true;
  });
  if (sp.tab === "marketplace") redirect("/admin/marketplace");
  const tab = pickTab(TABS, sp.tab);
  const appUrl = surfaceUrl("business") ?? surfaceUrl("courier");

  return (
    <>
      <PageHeader title="Shops" />
      <SubTabs base="/admin/partners" tabs={TABS} active={tab} />
      <p className="mb-4 text-sm text-muted-foreground" data-testid="shop-users-moved">
        Shop users (who sign in to the Abiye Business app{appUrl ? <> at <span className="font-mono">{appUrl}</span></> : null}) are added, linked to their shop and managed under{" "}
        <Link href="/admin/app-users/shop-users" className="text-primary underline">Users → Shop users</Link>{people.some((p) => !p.shop_id && p.is_active) ? <span className="text-destructive"> — {people.filter((p) => !p.shop_id && p.is_active).length} not linked to a shop yet</span> : null}.
      </p>

      {tab === "shops" && (
        <form method="get" className="mb-4 flex flex-wrap items-center gap-2" data-testid="shop-filters">
          <input type="hidden" name="tab" value="shops" />
          <input name="q" defaultValue={one(sp.q)} placeholder="Shop, address or staff" maxLength={60} aria-label="Search shops" className={`${fieldClass} max-w-xs`} />
          <select name="city" defaultValue={f.city} aria-label="City" className={`${fieldClass} w-auto`}>
            <option value="">All cities</option>
            {cities.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <select name="status" defaultValue={f.status} aria-label="Open or closed" className={`${fieldClass} w-auto`}>
            <option value="">Open and closed</option>
            <option value="open">Open</option>
            <option value="closed">Closed</option>
          </select>
          <select name="type" defaultValue={f.type} aria-label="Type" className={`${fieldClass} w-auto`}>
            <option value="">All types</option>
            <option value="seller">Sellers</option>
            <option value="pickup">Pick-up points</option>
            <option value="no_pickup">No pick-up</option>
            <option value="no_staff">No staff</option>
          </select>
          <select name="due" defaultValue={f.due} aria-label="Money due" className={`${fieldClass} w-auto`}>
            <option value="">Any amount to pay</option>
            <option value="yes">Has money to pay</option>
          </select>
          <Button type="submit" variant="outline">Filter</Button>
          {filtering && <Button variant="ghost" asChild><Link href="/admin/partners">Clear</Link></Button>}
          {filtering && <span className="text-sm text-muted-foreground" data-testid="shop-filter-count">{shown.length} of {list.length}</span>}
        </form>
      )}
      {tab === "shops" && (
        <Table scroll filters={false} head={["Shop", "City", "Status", "Staff", "On the way", "At the shop", "This month", "To pay", "Last collected"]} empty={filtering ? "No shops match." : "No partner shops yet — Add shop."}>
          {shown.map((s) => (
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
