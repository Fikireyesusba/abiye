import type { Metadata } from "next";
import { EmployeeForm } from "@/components/hr/employee-form";
import { PageHeader, Panel } from "@/components/admin/ui";
import { requirePermission } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Onboard employee" };

/** Onboarding: HR enters the new employee; an onboarding ticket goes to Engineering (template by the Super Admin). */
export default async function NewEmployeePage() {
  await requirePermission("hr.manage");
  const supabase = await createSupabaseServerClient();
  const [{ data: teams }, { data: people }] = await Promise.all([
    supabase.from("staff_teams").select("id, name").order("sort_order"),
    supabase.from("employees").select("id, full_name").neq("status", "terminated").order("full_name"),
  ]);
  return (
    <>
      <PageHeader title="Onboard employee" description="Engineering gets an onboarding ticket with these details to prepare the account, devices and tools." />
      <Panel>
        <EmployeeForm teams={teams ?? []} managers={(people ?? []).map((p) => ({ id: p.id, name: p.full_name }))} />
      </Panel>
    </>
  );
}
