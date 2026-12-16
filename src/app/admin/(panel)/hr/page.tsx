import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader, SubTabs, Table, Td, fieldClass, pickTab } from "@/components/admin/ui";
import { UserIdLink } from "@/components/admin/user-id";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { requirePermission } from "@/lib/auth/guards";
import { first } from "@/lib/catalog/search";
import { memberIds } from "@/lib/admin/member-ids";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { daysLeft, ExpiryBadge } from "../documents/doc-parts";

export const metadata: Metadata = { title: "HR" };

const KIND: Record<string, string> = { courier: "Courier", partner: "Shop user" };

/** HR (hr.manage): every staff member, courier and shop user — start / end dates, ID, documents; one click to their HR page. */
export default async function HrPage({ searchParams }: PageProps<"/admin/hr">) {
  await requirePermission("hr.manage");
  const sp = await searchParams;
  const q = (first(sp.q) ?? "").trim().toLowerCase().slice(0, 60);
  const supabase = await createSupabaseServerClient();
  const [{ data: people }, { data: hr }, { data: docs }, { data: shops }] = await Promise.all([
    supabase.from("profiles").select("id, full_name, is_active, role:admin_roles(key, name)").is("removed_at", null).order("full_name"),
    supabase.from("staff_hr").select("profile_id, job_title, start_date, end_date, end_reason, fayda_number, fayda_expiry, passport_number, passport_expiry"),
    supabase.from("documents").select("profile_id, expires_on").not("profile_id", "is", null),
    supabase.from("partner_staff").select("profile_id, is_owner, shop:partner_shops(name)"),
  ]);
  const mids = await memberIds((people ?? []).map((p) => p.id));
  const hrOf = new Map((hr ?? []).map((h) => [h.profile_id, h]));
  const shopOf = new Map((shops ?? []).map((s) => [s.profile_id, s]));
  const docCount = new Map<string, { n: number; soon: number }>();
  for (const d of docs ?? []) {
    const c = docCount.get(d.profile_id!) ?? { n: 0, soon: 0 };
    c.n++;
    if ((daysLeft(d.expires_on) ?? 999) <= 30) c.soon++;
    docCount.set(d.profile_id!, c);
  }
  const today = new Date().toISOString().slice(0, 10);
  const kindOf = (p: (typeof rows)[number]) => (p.role as { key?: string } | null)?.key ?? "";
  const rows = people ?? [];
  const groups = {
    staff: rows.filter((p) => !["courier", "partner"].includes((p.role as { key?: string } | null)?.key ?? "")),
    couriers: rows.filter((p) => (p.role as { key?: string } | null)?.key === "courier"),
    shops: rows.filter((p) => (p.role as { key?: string } | null)?.key === "partner"),
  };
  const missing = (id: string) => { const h = hrOf.get(id); return !h || (!h.fayda_number && !h.passport_number); };
  const TABS = [
    { key: "staff", label: "Staff", count: groups.staff.length },
    { key: "couriers", label: "Couriers", count: groups.couriers.length },
    { key: "shops", label: "Shop owners & agents", count: groups.shops.length },
    { key: "left", label: "Left", count: rows.filter((p) => (hrOf.get(p.id)?.end_date ?? "9999") <= today).length },
  ];
  const tab = pickTab(TABS, sp.tab);
  const list = (tab === "left" ? rows.filter((p) => (hrOf.get(p.id)?.end_date ?? "9999") <= today) : groups[tab as keyof typeof groups] ?? [])
    .filter((p) => !q || p.full_name.toLowerCase().includes(q) || (mids.get(p.id) ?? "") === q);
  return (
    <>
      <PageHeader title="HR" description="Personal details, ID numbers and documents of every staff member, courier and shop owner / agent. Only HR and the Super Admin see this section. 30 days before an ID or document expires, the HR queue gets a ticket." />
      <SubTabs base="/admin/hr" tabs={TABS} active={tab} keep={{ q: q || undefined }} />
      <form method="get" className="mb-4 flex flex-wrap items-end gap-2">
        <input type="hidden" name="tab" value={tab} />
        <label className="text-sm">Search<input name="q" defaultValue={q} placeholder="Name or User ID" maxLength={60} className={`${fieldClass} mt-1 block w-64`} /></label>
        <Button type="submit" variant="outline">Show</Button>
      </form>
      <Table scroll head={["Person", "Job / shop", "Start", "End", "ID (Fayda / passport)", "Documents"]} empty="Nobody here.">
        {list.map((p) => {
          const h = hrOf.get(p.id);
          const c = docCount.get(p.id);
          const k = kindOf(p);
          const s = shopOf.get(p.id);
          const href = ["courier", "partner"].includes(k) ? `/admin/app-users/${p.id}?tab=hr` : `/admin/staff/${p.id}`;
          return (
            <tr key={p.id} data-row data-testid="hr-person">
              <Td>
                <Link href={href} className="font-medium text-primary hover:underline">{p.full_name}</Link>
                {!p.is_active && <Badge variant="secondary" className="ml-2">deactivated</Badge>}
                <span className="block text-xs text-muted-foreground">{KIND[k] ?? (p.role as { name?: string } | null)?.name ?? ""}</span>
                <UserIdLink id={mids.get(p.id)} />
              </Td>
              <Td className="text-xs">{h?.job_title ?? "—"}{s && <span className="block">{(s.shop as { name?: string } | null)?.name}{s.is_owner ? " (owner)" : ""}</span>}</Td>
              <Td className="text-xs whitespace-nowrap">{h?.start_date ?? "—"}</Td>
              <Td className="text-xs whitespace-nowrap">{h?.end_date ? <><Badge variant={h.end_date <= today ? "secondary" : "warning"}>{h.end_date}</Badge>{h.end_reason && <span className="block text-muted-foreground">{h.end_reason}</span>}</> : "—"}</Td>
              <Td className="text-xs">
                {missing(p.id) ? <Badge variant="destructive" data-testid="hr-missing-id">missing</Badge> : (
                  <>{h?.fayda_number && <span className="block">Fayda · <ExpiryBadge date={h.fayda_expiry ?? null} /></span>}
                    {h?.passport_number && <span className="block">Passport · <ExpiryBadge date={h.passport_expiry ?? null} /></span>}</>
                )}
              </Td>
              <Td className={`text-xs tabular-nums ${c?.soon ? "font-semibold text-destructive" : ""}`}>{c?.n ?? 0}{c?.soon ? ` (${c.soon} expiring)` : ""}</Td>
            </tr>
          );
        })}
      </Table>
    </>
  );
}
