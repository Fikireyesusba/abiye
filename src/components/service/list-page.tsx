import Link from "next/link";
import { PageHeader, SubTabs, pickTab } from "@/components/admin/ui";
import { RecordList } from "@/components/service/record-list";
import { buttonVariants } from "@/components/ui/button";
import { requirePermission } from "@/lib/auth/guards";
import { SERVICE_ANY_OF } from "@/lib/auth/permissions";
import { TYPE_HINT, TYPE_PLURAL, type RecordType, type ServiceRow } from "@/lib/service/service";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const SCOPES = [{ key: "all", label: "All" }, { key: "mine", label: "Assigned to me" }, { key: "unassigned", label: "Unassigned" }, { key: "opened_by_me", label: "Opened by me" }] as const;
const STATES = [{ key: "active", label: "Open" }, { key: "resolved", label: "Resolved & closed" }, { key: "all", label: "Everything" }] as const;

/** Incidents / Requests / Changes list (0177): both staff and customer records, filters, resolution target. */
export async function ServiceListPage({ type, sp }: { type: RecordType; sp: Record<string, string | string[] | undefined> }) {
  const ctx = await requirePermission(...SERVICE_ANY_OF);
  const scope = pickTab(SCOPES, sp.scope);
  const state = pickTab(STATES, sp.state);
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("service_list", { p_type: type, p_state: state, p_scope: scope, p_limit: 500 });
  const rows = (data ?? []) as ServiceRow[];
  const base = `/service/${type === "incident" ? "incidents" : type === "change" ? "changes" : "requests"}`;
  return (
    <>
      <PageHeader title={TYPE_PLURAL[type]} description={TYPE_HINT[type]}
        actions={ctx.permissions.has("internal_tickets.create") ? <Link href={`/service/new?type=${type}`} className={buttonVariants({ size: "sm" })} data-testid="service-new">New {type}</Link> : undefined} />
      <SubTabs base={base} tabs={STATES} active={state} param="state" keep={{ scope }} />
      <SubTabs base={base} tabs={SCOPES} active={scope} param="scope" keep={{ state }} level={2} />
      {error ? <p className="text-sm text-destructive">Could not load the list.</p> : <RecordList rows={rows} empty={`No ${TYPE_PLURAL[type].toLowerCase()} here.`} />}
    </>
  );
}
