import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader, Panel, SubTabs, pickTab } from "@/components/admin/ui";
import { requirePermission } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { daysLeft, ExpiryBadge } from "./doc-parts";

export const metadata: Metadata = { title: "Expiring documents" };
const ITEM: Record<string, string> = {
  document: "Document", vehicle_insurance: "Vehicle insurance", vehicle_inspection: "Annual inspection (Bolo)",
  courier_licence: "Courier's driving licence", courier_insurance: "Courier's own vehicle insurance",
  fayda: "Fayda (national ID)", passport: "Passport", shop_licence: "Shop business licence", shop_owner_id: "Shop owner's ID",
};
const PERSON = new Set(["fayda", "passport", "courier_licence", "courier_insurance"]);
const VEHICLE = new Set(["vehicle_insurance", "vehicle_inspection"]);
const SHOP = new Set(["shop_licence", "shop_owner_id"]);

/**
 * Users → Expiring documents: everything with an expiry date (people's IDs and documents, vehicles, shop licences),
 * expired first. Each row opens the account it belongs to, where its documents are (Documents tab).
 */
export default async function ExpiringDocumentsPage({ searchParams }: PageProps<"/admin/documents">) {
  await requirePermission("documents.manage", "hr.manage");
  const sp = await searchParams;
  // Old tabs: vehicles moved to Delivery → Vehicles, shop documents to each shop's page.
  if (sp.tab === "vehicles" || sp.tab === "add") redirect(`/admin/vehicles${sp.tab === "add" ? "?tab=add" : ""}`);
  if (sp.tab === "shops") redirect("/admin/partners");
  const TABS = [{ key: "30", label: "Next 30 days" }, { key: "60", label: "Next 60 days" }, { key: "90", label: "Next 90 days" }];
  const days = Number(pickTab(TABS, typeof sp.days === "string" ? sp.days : "60"));
  const supabase = await createSupabaseServerClient();
  const { data: expiring } = await supabase.rpc("admin_expiring", { p_days: days });
  const rows = (expiring ?? []).slice().sort((a, b) => a.expires_on.localeCompare(b.expires_on));
  // Uploaded documents: whose are they (a person, a vehicle or a shop)?
  const docIds = rows.filter((e) => e.item === "document").map((e) => e.ref_id);
  const { data: docs } = docIds.length
    ? await supabase.from("documents").select("id, profile_id, vehicle_id, shop_id").in("id", docIds)
    : { data: [] as { id: string; profile_id: string | null; vehicle_id: string | null; shop_id: string | null }[] };
  const docOf = new Map((docs ?? []).map((d) => [d.id, d]));
  const href = (item: string, ref: string): string | null => {
    if (PERSON.has(item)) return `/admin/staff/${ref}`; // couriers and shop users open their account (HR / Documents)
    if (VEHICLE.has(item)) return `/admin/vehicles/${ref}`;
    if (SHOP.has(item)) return `/admin/partners/${ref}?tab=documents`;
    const d = docOf.get(ref);
    if (d?.profile_id) return `/admin/staff/${d.profile_id}`;
    if (d?.vehicle_id) return `/admin/vehicles/${d.vehicle_id}`;
    if (d?.shop_id) return `/admin/partners/${d.shop_id}?tab=documents`;
    return null;
  };
  const expired = rows.filter((e) => (daysLeft(e.expires_on) ?? 0) < 0).length;
  return (
    <>
      <PageHeader title="Expiring documents" description="IDs, licences, insurance and inspections that are expired or expire soon — for every account. Open one to update it on that account's Documents tab. 30 days before something expires, HR gets an automatic ticket (Ticket queues → HR) and the security Telegram group an alert." />
      <SubTabs base="/admin/documents" tabs={TABS} active={String(days)} param="days" />
      <Panel title={`${rows.length} expired or expiring${expired ? ` · ${expired} already expired` : ""}`}>
        {rows.length === 0 ? <p className="text-sm text-muted-foreground">Nothing expires in the next {days} days.</p> : (
          <ul className="divide-y text-sm" data-testid="expiring-list">
            {rows.map((e) => {
              const to = href(e.item, e.ref_id);
              return (
                <li key={`${e.item}-${e.ref_id}`} className="flex flex-wrap items-center gap-2 py-2" data-testid="expiring-row">
                  <ExpiryBadge date={e.expires_on} />
                  {to ? <Link href={to} className="font-medium text-primary hover:underline">{e.label}</Link> : <span className="font-medium">{e.label}</span>}
                  <span className="text-muted-foreground">{ITEM[e.item] ?? e.item} · {e.who}</span>
                </li>
              );
            })}
          </ul>
        )}
        <p className="mt-3 text-xs text-muted-foreground">Includes uploaded documents with an expiry date, Fayda and passport expiry dates (HR details), couriers&apos; driving licences and own-vehicle insurance, vehicle insurance and Bolo, and shops&apos; business licences and owners&apos; IDs. People&apos;s documents show only with the HR permission.</p>
      </Panel>
    </>
  );
}
