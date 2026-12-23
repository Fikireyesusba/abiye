import type { Metadata } from "next";
import { ActionForm } from "@/components/admin/action-form";
import { PageHeader, SubTabs, Table, Td, pickTab } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { requirePermission } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/datetime";
import { removePortal, setPortalPassword, unlockPortal } from "@/lib/admin/portal-access-actions";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Portal sign-ins" };

type Row = {
  profile_id: string; full_name: string; email: string; role_name: string; is_employee: boolean; may_hr: boolean; may_service: boolean;
  hr_set_at: string | null; hr_locked_at: string | null; hr_ticket: string | null; hr_last: string | null;
  service_set_at: string | null; service_locked_at: string | null; service_ticket: string | null; service_last: string | null;
};

function Cell({ r, portal, may }: { r: Row; portal: "hr" | "service"; may: boolean }) {
  const set = portal === "hr" ? r.hr_set_at : r.service_set_at;
  const locked = portal === "hr" ? r.hr_locked_at : r.service_locked_at;
  const ticket = portal === "hr" ? r.hr_ticket : r.service_ticket;
  const last = portal === "hr" ? r.hr_last : r.service_last;
  const hidden = { profile: r.profile_id, portal };
  return (
    <div className="flex min-w-60 flex-col gap-1.5" data-testid={`portal-${portal}`}>
      {locked ? <Badge variant="destructive" data-testid="portal-locked-badge">Locked {formatDateTime(locked)}{ticket ? ` · ${ticket}` : ""}</Badge>
        : set ? <Badge variant="success">Active</Badge> : <Badge variant="secondary">{may ? "No password" : "No access"}</Badge>}
      {set && <span className="text-xs text-muted-foreground">Set {formatDateTime(set)}{last ? ` · last sign-in ${formatDateTime(last)}` : ""}</span>}
      <div className="flex flex-wrap gap-1.5">
        {locked && <ActionForm action={unlockPortal} hidden={hidden} submitLabel="Unlock" size="sm" />}
        {(may || set) && <ActionForm action={setPortalPassword} hidden={hidden} submitLabel={set ? "Reset password" : "Create password"} size="sm" variant="outline" keepSuccess
          confirm={set ? "Make a new password? The old one stops working and the person is signed out of this portal." : undefined} />}
        {set && <ActionForm action={removePortal} hidden={hidden} submitLabel="Remove" size="sm" variant="secondary" confirm="Remove this portal sign-in?" />}
      </div>
    </div>
  );
}

/**
 * Super Admin / Engineering (portal_access.manage): HR portal and Service portal passwords. People cannot set their own;
 * 3 wrong passwords in 10 minutes lock a sign-in and send a ticket to the technical team.
 */
export default async function PortalAccess({ searchParams }: PageProps<"/admin/portal-access">) {
  await requirePermission("portal_access.manage");
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.rpc("portal_access_list");
  const rows = (data ?? []) as Row[];
  const lockedCount = rows.filter((r) => r.hr_locked_at || r.service_locked_at).length;
  const TABS = [
    { key: "all", label: "Everyone", count: rows.length },
    { key: "locked", label: "Locked", count: lockedCount, alert: true },
    { key: "hr", label: "HR portal", count: rows.filter((r) => r.hr_set_at).length },
    { key: "service", label: "Service portal", count: rows.filter((r) => r.service_set_at).length },
  ];
  const tab = pickTab(TABS, (await searchParams).tab);
  const list = rows.filter((r) => tab === "locked" ? r.hr_locked_at || r.service_locked_at : tab === "hr" ? r.hr_set_at : tab === "service" ? r.service_set_at : true);
  return (
    <>
      <PageHeader title="Portal sign-ins" description="HR portal and Service portal passwords: same email, a different password per portal. Only you set them; 3 wrong passwords in 10 minutes lock a sign-in." />
      <SubTabs base="/admin/portal-access" tabs={TABS} active={tab} />
      <Table dates={false} head={["Person", "HR portal", "Service portal"]} empty="Nobody here.">
        {list.map((r) => (
          <tr key={r.profile_id} data-row data-testid="portal-row" data-email={r.email}>
            <Td><span className="font-medium">{r.full_name}</span><span className="block text-xs text-muted-foreground">{r.email} · {r.role_name}{r.is_employee ? " · employee" : ""}</span></Td>
            <Td><Cell r={r} portal="hr" may={r.may_hr} /></Td>
            <Td><Cell r={r} portal="service" may={r.may_service} /></Td>
          </tr>
        ))}
      </Table>
    </>
  );
}
