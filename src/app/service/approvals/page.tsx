import type { Metadata } from "next";
import { PageHeader } from "@/components/admin/ui";
import { RecordList } from "@/components/service/record-list";
import { requirePermission } from "@/lib/auth/guards";
import type { ServiceRow } from "@/lib/service/service";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Change approvals" };

/** Change approvers (changes.approve): changes at the Authorize step. Nobody approves their own change. */
export default async function ChangeApprovals() {
  await requirePermission("changes.approve");
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.rpc("service_list", { p_type: "change", p_state: "active", p_scope: "all", p_limit: 500 });
  const rows = ((data ?? []) as ServiceRow[]).filter((r) => r.phase === "authorize");
  return (
    <>
      <PageHeader title="Change approvals" description="Normal and emergency changes waiting for approval. Open one, check the plans and risk, then approve or send it back." />
      <RecordList rows={rows} empty="No changes are waiting for approval." />
    </>
  );
}
