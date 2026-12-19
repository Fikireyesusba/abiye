import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader, Panel, SubTabs, Table, Td, pickTab } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { requirePermission } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { daysLeft, ExpiryBadge, VEHICLE_TYPE, VehicleForm } from "../documents/doc-parts";

export const metadata: Metadata = { title: "Vehicles" };

/** Delivery → Vehicles: the vehicle register (cars, motorcycles…), their insurance / Bolo dates and documents. */
export default async function VehiclesPage({ searchParams }: PageProps<"/admin/vehicles">) {
  await requirePermission("vehicles.manage", "documents.manage");
  const supabase = await createSupabaseServerClient();
  const [{ data: vehicles }, { data: docs }, { data: staff }] = await Promise.all([
    supabase.from("vehicles").select("*, rider:profiles(full_name)").order("status").order("plate_number"),
    supabase.from("documents").select("vehicle_id, expires_on").not("vehicle_id", "is", null),
    supabase.from("profiles").select("id, full_name, is_active, role:admin_roles(key)").is("removed_at", null).eq("is_active", true).order("full_name"),
  ]);
  const count = new Map<string, number>();
  for (const d of docs ?? []) count.set(d.vehicle_id!, (count.get(d.vehicle_id!) ?? 0) + 1);
  const soon = (vehicles ?? []).filter((v) => Math.min(daysLeft(v.insurance_expiry) ?? 999, daysLeft(v.inspection_expiry) ?? 999) <= 30).length;
  const TABS = [{ key: "vehicles", label: "Vehicles", count: (vehicles ?? []).length, ...(soon ? { alert: true } : {}) }, { key: "add", label: "Add new" }];
  const tab = pickTab(TABS, (await searchParams).tab);
  const people = (staff ?? []).map((s) => ({ id: s.id, full_name: s.full_name, role: (s.role as { key?: string } | null)?.key ?? "" }));
  return (
    <>
      <PageHeader title="Vehicles" description="Company and courier vehicles: plate, rider, insurance and annual inspection (Bolo). Open a vehicle for its documents (links last 5 minutes)." />
      <SubTabs base="/admin/vehicles" tabs={TABS} active={tab} />
      {tab === "vehicles" && (
        <Table scroll head={["Vehicle", "Plate", "Owner", "Rider", "Status", "Insurance", "Bolo", "Documents"]} empty="No vehicles yet — Add new.">
          {(vehicles ?? []).map((v) => (
            <tr key={v.id} data-testid="vehicle-row">
              <Td><Link href={`/admin/vehicles/${v.id}`} className="font-medium text-primary hover:underline">{VEHICLE_TYPE[v.kind] ?? v.kind}{v.make ? ` · ${v.make} ${v.model ?? ""}` : ""}</Link></Td>
              <Td className="font-mono">{v.plate_number ?? "—"}</Td>
              <Td>{v.owner === "company" ? "Shop" : "Courier"}</Td>
              <Td>{(v.rider as { full_name?: string } | null)?.full_name ?? "—"}</Td>
              <Td>{v.status === "active" ? <Badge variant="success">in use</Badge> : v.status === "in_repair" ? <Badge variant="warning">in repair</Badge> : <Badge variant="secondary">retired</Badge>}</Td>
              <Td className="text-xs"><ExpiryBadge date={v.insurance_expiry} /></Td>
              <Td className="text-xs"><ExpiryBadge date={v.inspection_expiry} /></Td>
              <Td className="tabular-nums">{count.get(v.id) ?? 0}</Td>
            </tr>
          ))}
        </Table>
      )}
      {tab === "add" && <Panel title="Add a vehicle"><VehicleForm people={people} /></Panel>}
    </>
  );
}
